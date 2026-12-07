-- Approve to post (Studio): planned posts that ask first, posts you make by
-- hand, and notifications on your phone or computer.
--
-- Runs after *_publishing.sql and *_post_results.sql.
--
-- What it adds:
-- - scheduled_posts.mode: how a post goes out when its time comes.
--     auto  on its own (as before)
--     ask   the person is told, with a preview, and it goes out once they
--           press Post it
--     hand  the person is told, with the photos and words ready to post
--           themselves (TikTok, the blog, or an account that isn't
--           connected)
-- - A new status, 'waiting': the post's time came and it's waiting for
--   the person (ask or hand).
-- - TikTok and the blog as places a post can go, by hand only.
-- - push_subscriptions: the devices that asked for notifications (the
--   browser's push address and its keys; nothing else about the device).
-- - claim_ready_posts(): the server's every-minute run moves due ask and
--   hand posts to 'waiting', once each, and gets who to tell and where.
--
-- Safe to run more than once.

-- Where posts can go, and how.
alter table public.scheduled_posts drop constraint if exists scheduled_posts_platform_check;
alter table public.scheduled_posts add constraint scheduled_posts_platform_check
  check (platform in ('instagram', 'facebook', 'x', 'threads', 'linkedin', 'bluesky', 'tiktok', 'blog'));

alter table public.scheduled_posts drop constraint if exists scheduled_posts_status_check;
alter table public.scheduled_posts add constraint scheduled_posts_status_check
  check (status in ('scheduled', 'waiting', 'publishing', 'published', 'failed', 'canceled'));

alter table public.scheduled_posts add column if not exists mode text not null default 'auto';
alter table public.scheduled_posts drop constraint if exists scheduled_posts_mode_check;
alter table public.scheduled_posts add constraint scheduled_posts_mode_check
  check (mode in ('auto', 'ask', 'hand') and (mode = 'hand' or platform not in ('tiktok', 'blog')));

-- When the person was told it's ready.
alter table public.scheduled_posts add column if not exists ready_at timestamptz;

create index if not exists scheduled_posts_waiting on public.scheduled_posts (user_id) where status = 'waiting';

-- Devices that get notifications.
create table if not exists public.push_subscriptions (
  endpoint text primary key check (endpoint like 'https://%' and length(endpoint) <= 1000),
  user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null check (length(p256dh) between 1 and 200),
  auth text not null check (length(auth) between 1 and 100),
  created_at timestamptz not null default now()
);

create index if not exists push_subscriptions_owner on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
revoke all on table public.push_subscriptions from public, anon, authenticated;
grant select on table public.push_subscriptions to authenticated;

drop policy if exists "Users see their own devices" on public.push_subscriptions;
create policy "Users see their own devices"
  on public.push_subscriptions for select to authenticated
  using ((select auth.uid()) = user_id);

-- The signed-in person's device asks for notifications. A device moves to
-- whoever signs in on it last. At most 20 devices each.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'sign_in_required' using errcode = '28000';
  end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth)
    values (p_endpoint, uid, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = uid, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  delete from public.push_subscriptions
    where user_id = uid and endpoint in (
      select endpoint from public.push_subscriptions where user_id = uid order by created_at desc offset 20
    );
end;
$$;

create or replace function public.remove_push_subscription(p_endpoint text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'sign_in_required' using errcode = '28000';
  end if;
  delete from public.push_subscriptions where user_id = uid and endpoint = p_endpoint;
end;
$$;

-- Server only: a device's push address stopped working (the browser said so).
create or replace function public.forget_push_subscription(p_key text, p_endpoint text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.check_public_key(p_key);
  delete from public.push_subscriptions where endpoint = p_endpoint;
end;
$$;

-- Scheduling now takes each post's mode (auto when left out).
create or replace function public.schedule_posts(p_posts jsonb)
returns setof uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := public.require_studio();
  item jsonb;
  made uuid;
  at timestamptz;
begin
  if jsonb_typeof(p_posts) <> 'array' or jsonb_array_length(p_posts) = 0 or jsonb_array_length(p_posts) > 50 then
    raise exception 'cc_schedule_count' using errcode = 'P0001';
  end if;
  if (select count(*) from public.scheduled_posts where user_id = uid and status in ('scheduled', 'waiting', 'publishing'))
       + jsonb_array_length(p_posts) > 300 then
    raise exception 'cc_schedule_limit' using errcode = 'P0001';
  end if;
  for item in select * from jsonb_array_elements(p_posts) loop
    at := (item ->> 'publish_at')::timestamptz;
    if at is null or at > now() + interval '61 days' or at < now() - interval '1 hour' then
      raise exception 'cc_schedule_time' using errcode = 'P0001';
    end if;
    insert into public.scheduled_posts (user_id, platform, mode, project_id, project_name, ref, body, media, cover_photo_id, publish_at, features)
      values (
        uid,
        item ->> 'platform',
        coalesce(item ->> 'mode', 'auto'),
        item ->> 'project_id',
        coalesce(item ->> 'project_name', ''),
        coalesce(item ->> 'ref', 'social'),
        coalesce(item ->> 'body', ''),
        coalesce(item -> 'media', '[]'::jsonb),
        item ->> 'cover_photo_id',
        at,
        coalesce(item -> 'features', '{}'::jsonb)
      )
      returning id into made;
    return next made;
  end loop;
end;
$$;

-- Canceling and moving also reach posts that are waiting for the person.
create or replace function public.cancel_scheduled_post(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'sign_in_required' using errcode = '28000';
  end if;
  update public.scheduled_posts set status = 'canceled', updated_at = now()
    where id = p_id and user_id = uid and status in ('scheduled', 'waiting', 'failed');
end;
$$;

create or replace function public.cancel_project_posts(p_project text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'sign_in_required' using errcode = '28000';
  end if;
  update public.scheduled_posts set status = 'canceled', updated_at = now()
    where user_id = uid and project_id = p_project and status in ('scheduled', 'waiting', 'failed');
end;
$$;

create or replace function public.move_scheduled_post(p_id uuid, p_at timestamptz, p_body text default null, p_media jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := public.require_studio();
begin
  if p_at is null or p_at > now() + interval '61 days' or p_at < now() - interval '1 hour' then
    raise exception 'cc_schedule_time' using errcode = 'P0001';
  end if;
  update public.scheduled_posts
    set publish_at = p_at, status = 'scheduled', attempts = 0, error = null, claimed_at = null, ready_at = null,
        body = coalesce(p_body, body),
        media = case when jsonb_typeof(p_media) = 'array' then p_media else media end,
        updated_at = now()
    where id = p_id and user_id = uid and status in ('scheduled', 'waiting', 'failed', 'canceled');
end;
$$;

-- New words for a post that hasn't gone out, keeping its time and state.
create or replace function public.edit_scheduled_post(p_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := public.require_studio();
begin
  update public.scheduled_posts set body = coalesce(p_body, body), updated_at = now()
    where id = p_id and user_id = uid and status in ('scheduled', 'waiting', 'failed');
end;
$$;

-- The person presses Post it on a post that asks first (or on any post
-- that can go out on its own, to send it now): it becomes due straight
-- away and the next run sends it. p_media renews the photo links.
create or replace function public.approve_scheduled_post(p_id uuid, p_body text default null, p_media jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := public.require_studio();
begin
  update public.scheduled_posts
    set mode = 'auto', status = 'scheduled', publish_at = now(), attempts = 0, error = null, claimed_at = null,
        body = coalesce(p_body, body),
        media = case when jsonb_typeof(p_media) = 'array' then p_media else media end,
        updated_at = now()
    where id = p_id and user_id = uid and mode in ('ask', 'auto') and status in ('scheduled', 'waiting', 'failed');
end;
$$;

-- The person posted a by-hand post themselves. Works on any plan.
create or replace function public.mark_posted_by_hand(p_id uuid, p_url text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'sign_in_required' using errcode = '28000';
  end if;
  update public.scheduled_posts
    set status = 'published', published_at = now(), error = null,
        url = case when p_url like 'https://%' then left(p_url, 1000) else null end,
        updated_at = now()
    where id = p_id and user_id = uid and mode = 'hand' and status in ('scheduled', 'waiting', 'failed');
end;
$$;

-- Server only: the posts that go out on their own. Ask and hand posts are
-- never claimed here; claim_ready_posts() tells the person instead.
create or replace function public.claim_due_posts(p_key text, p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  out jsonb := '[]'::jsonb;
  p public.scheduled_posts;
  a public.social_accounts;
  s public.subscriptions;
  studio boolean;
begin
  perform public.check_public_key(p_key);
  update public.scheduled_posts
    set status = 'failed', updated_at = now(),
        error = 'This may or may not have gone out. Check the platform, then try again here if it isn''t there.'
    where status = 'publishing' and claimed_at < now() - interval '10 minutes';
  for p in
    update public.scheduled_posts sp
      set status = 'publishing', claimed_at = now(), attempts = sp.attempts + 1, updated_at = now()
      where sp.id in (
        select id from public.scheduled_posts
        where status = 'scheduled' and mode = 'auto' and publish_at <= now()
        order by publish_at
        limit greatest(1, least(coalesce(p_limit, 5), 20))
        for update skip locked
      )
      returning sp.*
  loop
    select * into a from public.social_accounts where user_id = p.user_id and platform = p.platform;
    select * into s from public.subscriptions where user_id = p.user_id;
    studio := s.user_id is not null and (public.plan_from(s)).plan = 'studio';
    out := out || jsonb_build_array(jsonb_build_object(
      'post', to_jsonb(p),
      'account', case when a.user_id is null then null else to_jsonb(a) end,
      'studio', studio
    ));
  end loop;
  return out;
end;
$$;

-- Server only: due ask and hand posts become 'waiting', once each, and
-- come back with who to tell: their email and their devices.
create or replace function public.claim_ready_posts(p_key text, p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  out jsonb := '[]'::jsonb;
  p public.scheduled_posts;
  s public.subscriptions;
begin
  perform public.check_public_key(p_key);
  for p in
    update public.scheduled_posts sp
      set status = 'waiting', ready_at = now(), updated_at = now()
      where sp.id in (
        select id from public.scheduled_posts
        where status = 'scheduled' and mode in ('ask', 'hand') and publish_at <= now()
        order by publish_at
        limit greatest(1, least(coalesce(p_limit, 20), 50))
        for update skip locked
      )
      returning sp.*
  loop
    select * into s from public.subscriptions where user_id = p.user_id;
    out := out || jsonb_build_array(jsonb_build_object(
      'post', to_jsonb(p),
      'studio', s.user_id is not null and (public.plan_from(s)).plan = 'studio',
      'email', (select email from auth.users where id = p.user_id),
      'devices', coalesce((
        select jsonb_agg(jsonb_build_object('endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth))
        from public.push_subscriptions d where d.user_id = p.user_id
      ), '[]'::jsonb)
    ));
  end loop;
  return out;
end;
$$;

revoke all on function public.save_push_subscription(text, text, text) from public;
revoke all on function public.remove_push_subscription(text) from public;
revoke all on function public.forget_push_subscription(text, text) from public;
revoke all on function public.edit_scheduled_post(uuid, text) from public;
revoke all on function public.approve_scheduled_post(uuid, text, jsonb) from public;
revoke all on function public.mark_posted_by_hand(uuid, text) from public;
revoke all on function public.claim_ready_posts(text, integer) from public;

grant execute on function public.save_push_subscription(text, text, text) to authenticated;
grant execute on function public.remove_push_subscription(text) to authenticated;
grant execute on function public.edit_scheduled_post(uuid, text) to authenticated;
grant execute on function public.approve_scheduled_post(uuid, text, jsonb) to authenticated;
grant execute on function public.mark_posted_by_hand(uuid, text) to authenticated;
grant execute on function public.forget_push_subscription(text, text) to anon, authenticated;
grant execute on function public.claim_ready_posts(text, integer) to anon, authenticated;

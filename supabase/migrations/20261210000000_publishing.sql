-- Publish for you (Studio): connected social accounts, and a calendar of
-- posts that go out on their own at the time picked.
--
-- Runs after *_plans.sql, *_testers.sql and *_public_site.sql (it uses
-- own_subscription(), plan_from() and check_public_key()).
--
-- How it stays safe:
-- - A connected account's sign-in (the platform's tokens) is sealed by the
--   server with CC_SOCIAL_KEY before it gets here (AES-256-GCM, see
--   src/lib/social/seal.ts). This table only ever holds the sealed text.
-- - A signed-in person reads their own accounts and posts through
--   row-level security, and changes them only through the functions
--   below, which check the plan here, so the API can't skip it.
-- - Posts go out from the server, with nobody signed in: a scheduled job
--   (see docs/publishing.md) calls /api/publish/run, which claims what's
--   due through claim_due_posts() with the server's key (CC_DEMO_KEY, as
--   for the landing page's demo). Someone who has left Studio by then has
--   their posts marked as not sent, with the reason.
-- - A post is claimed once. If the server stops halfway through, it is not
--   sent again on its own (that could post twice): after 10 minutes it is
--   marked "check the platform" and the person decides.
--
-- Rows are deleted with the account (on delete cascade).
--
-- Safe to run more than once.

create table if not exists public.social_accounts (
  user_id uuid not null references auth.users (id) on delete cascade,
  platform text not null check (platform in ('instagram', 'facebook', 'x', 'threads', 'linkedin', 'bluesky')),
  account_id text not null check (length(account_id) between 1 and 200),
  name text not null default '' check (length(name) <= 200),
  handle text check (length(handle) <= 200),
  extra jsonb not null default '{}'::jsonb check (pg_column_size(extra) <= 2048),
  tokens text not null check (tokens like 'v1.%' and length(tokens) <= 16384),
  expires_at timestamptz,
  status text not null default 'ok' check (status in ('ok', 'reconnect')),
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, platform)
);

alter table public.social_accounts enable row level security;
revoke all on table public.social_accounts from public, anon, authenticated;
grant select on table public.social_accounts to authenticated;

drop policy if exists "Users see their own social accounts" on public.social_accounts;
create policy "Users see their own social accounts"
  on public.social_accounts for select to authenticated
  using ((select auth.uid()) = user_id);

create table if not exists public.scheduled_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  platform text not null check (platform in ('instagram', 'facebook', 'x', 'threads', 'linkedin', 'bluesky')),
  project_id text not null check (length(project_id) between 1 and 64),
  project_name text not null default '' check (length(project_name) <= 200),
  ref text not null default 'social' check (length(ref) <= 80),
  body text not null default '' check (length(body) <= 70000),
  -- The photos: [{ "url": "<expiring link>", "alt": "..." }], at most 10.
  media jsonb not null default '[]'::jsonb check (jsonb_typeof(media) = 'array' and pg_column_size(media) <= 65536),
  cover_photo_id text check (length(cover_photo_id) <= 200),
  publish_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'publishing', 'published', 'failed', 'canceled')),
  attempts integer not null default 0,
  claimed_at timestamptz,
  error text check (length(error) <= 500),
  external_id text check (length(external_id) <= 500),
  url text check (length(url) <= 1000),
  published_at timestamptz,
  -- What the post was like (length, photos, time of day...), for learning what works.
  features jsonb not null default '{}'::jsonb check (pg_column_size(features) <= 4096),
  -- How it did, read back from the platform later.
  results jsonb check (pg_column_size(results) <= 4096),
  results_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists scheduled_posts_due on public.scheduled_posts (publish_at) where status in ('scheduled', 'publishing');
create index if not exists scheduled_posts_owner on public.scheduled_posts (user_id, publish_at desc);

alter table public.scheduled_posts enable row level security;
revoke all on table public.scheduled_posts from public, anon, authenticated;
grant select on table public.scheduled_posts to authenticated;

drop policy if exists "Users see their own scheduled posts" on public.scheduled_posts;
create policy "Users see their own scheduled posts"
  on public.scheduled_posts for select to authenticated
  using ((select auth.uid()) = user_id);

-- Refuses unless the signed-in person is on Studio. Returns their id.
create or replace function public.require_studio()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions := public.own_subscription();
begin
  if (public.plan_from(s)).plan <> 'studio' then
    raise exception 'cc_needs_studio' using errcode = 'P0001';
  end if;
  return s.user_id;
end;
$$;

-- The signed-in person connects (or reconnects) an account.
create or replace function public.save_social_account(
  p_platform text,
  p_account_id text,
  p_name text,
  p_handle text,
  p_extra jsonb,
  p_tokens text,
  p_expires_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := public.require_studio();
begin
  insert into public.social_accounts (user_id, platform, account_id, name, handle, extra, tokens, expires_at, status, connected_at, updated_at)
    values (uid, p_platform, p_account_id, coalesce(p_name, ''), p_handle, coalesce(p_extra, '{}'::jsonb), p_tokens, p_expires_at, 'ok', now(), now())
  on conflict (user_id, platform) do update set
    account_id = excluded.account_id, name = excluded.name, handle = excluded.handle, extra = excluded.extra,
    tokens = excluded.tokens, expires_at = excluded.expires_at, status = 'ok', connected_at = now(), updated_at = now();
end;
$$;

-- The signed-in person disconnects an account. Works on any plan.
create or replace function public.remove_social_account(p_platform text)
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
  delete from public.social_accounts where user_id = uid and platform = p_platform;
end;
$$;

-- New tokens after a renewal, or 'reconnect' when the platform refused, while signed in.
create or replace function public.save_social_tokens(p_platform text, p_tokens text, p_expires_at timestamptz, p_status text)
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
  update public.social_accounts
    set tokens = coalesce(p_tokens, tokens), expires_at = case when p_tokens is null then expires_at else p_expires_at end,
        status = coalesce(p_status, status), updated_at = now()
    where user_id = uid and platform = p_platform;
end;
$$;

-- The signed-in person schedules posts: a JSON array of
--   { platform, project_id, project_name, ref, body, media, cover_photo_id, publish_at, features }
-- Refuses with
--   cc_needs_studio        the plan doesn't include publishing
--   cc_schedule_limit      more than 300 posts would be waiting
--   cc_schedule_time       a time more than 61 days ahead, or over an hour ago
-- Returns the new posts' ids, in order.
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
  if (select count(*) from public.scheduled_posts where user_id = uid and status in ('scheduled', 'publishing'))
       + jsonb_array_length(p_posts) > 300 then
    raise exception 'cc_schedule_limit' using errcode = 'P0001';
  end if;
  for item in select * from jsonb_array_elements(p_posts) loop
    at := (item ->> 'publish_at')::timestamptz;
    if at is null or at > now() + interval '61 days' or at < now() - interval '1 hour' then
      raise exception 'cc_schedule_time' using errcode = 'P0001';
    end if;
    insert into public.scheduled_posts (user_id, platform, project_id, project_name, ref, body, media, cover_photo_id, publish_at, features)
      values (
        uid,
        item ->> 'platform',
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

-- The signed-in person takes a post off the calendar, if it hasn't gone out.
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
    where id = p_id and user_id = uid and status in ('scheduled', 'failed');
end;
$$;

-- When a shoot is deleted its photos go too, so its waiting posts are canceled.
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
    where user_id = uid and project_id = p_project and status in ('scheduled', 'failed');
end;
$$;

-- The signed-in person moves a post to a new time, or tries a failed one again.
-- p_media replaces the photo links, renewed for the new time.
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
    set publish_at = p_at, status = 'scheduled', attempts = 0, error = null, claimed_at = null,
        body = coalesce(p_body, body),
        media = case when jsonb_typeof(p_media) = 'array' then p_media else media end,
        updated_at = now()
    where id = p_id and user_id = uid and status in ('scheduled', 'failed', 'canceled');
end;
$$;

-- Server only: claims up to p_limit posts that are due, marking them as
-- being posted, and returns each with its account (sealed) and whether the
-- person is still on Studio. Also gives up on posts whose server stopped
-- halfway, so they're never sent twice by themselves.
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
        where status = 'scheduled' and publish_at <= now()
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

-- Server only: how a claimed post went.
--   published  it's out: p_external_id and p_url say where
--   retry      try again at p_retry_at (the platform was busy)
--   failed     it didn't go out: p_error says why, in plain words
create or replace function public.finish_scheduled_post(
  p_key text,
  p_id uuid,
  p_outcome text,
  p_external_id text,
  p_url text,
  p_error text,
  p_retry_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.check_public_key(p_key);
  update public.scheduled_posts set
    status = case p_outcome when 'published' then 'published' when 'retry' then 'scheduled' else 'failed' end,
    external_id = case when p_outcome = 'published' then left(p_external_id, 500) else external_id end,
    url = case when p_outcome = 'published' then left(p_url, 1000) else url end,
    published_at = case when p_outcome = 'published' then now() else published_at end,
    publish_at = case when p_outcome = 'retry' then coalesce(p_retry_at, now() + interval '5 minutes') else publish_at end,
    error = case when p_outcome = 'published' then null else left(p_error, 500) end,
    claimed_at = null,
    updated_at = now()
  where id = p_id and status = 'publishing';
end;
$$;

-- Server only: new tokens after a renewal, or 'reconnect' when a platform refused.
create or replace function public.server_save_social_tokens(
  p_key text,
  p_user uuid,
  p_platform text,
  p_tokens text,
  p_expires_at timestamptz,
  p_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.check_public_key(p_key);
  update public.social_accounts
    set tokens = coalesce(p_tokens, tokens), expires_at = case when p_tokens is null then expires_at else p_expires_at end,
        status = coalesce(p_status, status), updated_at = now()
    where user_id = p_user and platform = p_platform;
end;
$$;

revoke all on function public.require_studio() from public, anon, authenticated;
revoke all on function public.save_social_account(text, text, text, text, jsonb, text, timestamptz) from public;
revoke all on function public.remove_social_account(text) from public;
revoke all on function public.save_social_tokens(text, text, timestamptz, text) from public;
revoke all on function public.schedule_posts(jsonb) from public;
revoke all on function public.cancel_scheduled_post(uuid) from public;
revoke all on function public.cancel_project_posts(text) from public;
revoke all on function public.move_scheduled_post(uuid, timestamptz, text, jsonb) from public;
revoke all on function public.claim_due_posts(text, integer) from public;
revoke all on function public.finish_scheduled_post(text, uuid, text, text, text, text, timestamptz) from public;
revoke all on function public.server_save_social_tokens(text, uuid, text, text, timestamptz, text) from public;

grant execute on function public.save_social_account(text, text, text, text, jsonb, text, timestamptz) to authenticated;
grant execute on function public.remove_social_account(text) to authenticated;
grant execute on function public.save_social_tokens(text, text, timestamptz, text) to authenticated;
grant execute on function public.schedule_posts(jsonb) to authenticated;
grant execute on function public.cancel_scheduled_post(uuid) to authenticated;
grant execute on function public.cancel_project_posts(text) to authenticated;
grant execute on function public.move_scheduled_post(uuid, timestamptz, text, jsonb) to authenticated;
grant execute on function public.claim_due_posts(text, integer) to anon, authenticated;
grant execute on function public.finish_scheduled_post(text, uuid, text, text, text, text, timestamptz) to anon, authenticated;
grant execute on function public.server_save_social_tokens(text, uuid, text, text, timestamptz, text) to anon, authenticated;

-- Client review links (Studio): a photographer shares a shoot's posts with
-- a client, who opens the link without an account and approves each post
-- or asks for a change. The photographer sees the answers on the shoot.
--
-- How it stays safe:
-- - The link carries a random token. Only its sha256 is kept here, so the
--   table alone can't be turned back into working links.
-- - What the client sees is a snapshot (snapshot jsonb) taken when the link
--   is made: the words of each post and expiring photo links. Later edits
--   to the shoot don't leak through an old link; sharing again makes a new
--   one and switches the old one off.
-- - A signed-in photographer makes and switches off their links only
--   through the functions below, which check the plan here, in the
--   database, so the API can't be called directly to skip it. They read
--   their own links and answers through row-level security.
-- - Clients are signed out. The server opens a link and records an answer
--   for them through open_review_link() and answer_review_link(), which
--   need the server's key (CC_DEMO_KEY, see *_public_site.sql), like the
--   landing page's demo. A link takes at most 60 answers, so a shared link
--   can't be used to fill the table.
--
-- Rows are deleted with the account (on delete cascade).
--
-- Safe to run more than once.

create table if not exists public.review_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  project_id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  snapshot jsonb not null check (pg_column_size(snapshot) <= 262144),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  check (expires_at > created_at and expires_at <= created_at + interval '31 days')
);

create index if not exists review_links_owner on public.review_links (user_id, project_id, created_at desc);

alter table public.review_links enable row level security;
revoke all on table public.review_links from public, anon, authenticated;
grant select on table public.review_links to authenticated;

drop policy if exists "Users see their own review links" on public.review_links;
create policy "Users see their own review links"
  on public.review_links for select to authenticated
  using ((select auth.uid()) = user_id);

create table if not exists public.review_answers (
  id bigint generated always as identity primary key,
  link_id uuid not null references public.review_links (id) on delete cascade,
  -- The link's owner, copied here so row-level security is a plain comparison.
  user_id uuid not null references auth.users (id) on delete cascade,
  post text not null check (post in ('post', 'blog', 'tiktok')),
  verdict text not null check (verdict in ('approve', 'changes')),
  comment text not null default '' check (length(comment) <= 1000),
  -- The name the client typed, if any.
  name text not null default '' check (length(name) <= 60),
  at timestamptz not null default now()
);

create index if not exists review_answers_link on public.review_answers (link_id, at);

alter table public.review_answers enable row level security;
revoke all on table public.review_answers from public, anon, authenticated;
grant select on table public.review_answers to authenticated;

drop policy if exists "Users see answers to their own review links" on public.review_answers;
create policy "Users see answers to their own review links"
  on public.review_answers for select to authenticated
  using ((select auth.uid()) = user_id);

-- The signed-in photographer makes a link for one shoot. Refuses with
--   cc_needs_studio        the plan doesn't include review links
--   cc_review_link_limit   50 links made in the last 24 hours
-- Any earlier link to the same shoot stops working. Returns the link's id.
create or replace function public.create_review_link(
  p_project uuid,
  p_token_hash text,
  p_snapshot jsonb,
  p_days integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions := public.own_subscription();
  made uuid;
begin
  if (public.plan_from(s)).plan <> 'studio' then
    raise exception 'cc_needs_studio' using errcode = 'P0001';
  end if;
  if (select count(*) from public.review_links
      where user_id = s.user_id and created_at > now() - interval '24 hours') >= 50 then
    raise exception 'cc_review_link_limit' using errcode = 'P0001';
  end if;
  update public.review_links set revoked_at = now()
    where user_id = s.user_id and project_id = p_project and revoked_at is null;
  insert into public.review_links (user_id, project_id, token_hash, snapshot, expires_at)
    values (s.user_id, p_project, p_token_hash, p_snapshot, now() + make_interval(days => greatest(1, least(p_days, 30))))
    returning id into made;
  return made;
end;
$$;

-- The signed-in photographer switches off every link to one shoot (when
-- they stop sharing it, or delete the shoot). Works on any plan, so
-- someone who left Studio can still take a link back.
create or replace function public.revoke_review_links(p_project uuid)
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
  update public.review_links set revoked_at = now()
    where user_id = uid and project_id = p_project and revoked_at is null;
end;
$$;

-- The link a token opens, if it still works: not switched off, not expired.
create or replace function public.live_review_link(p_token text)
returns public.review_links
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.review_links
  where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
    and revoked_at is null and expires_at > now();
$$;
revoke all on function public.live_review_link(text) from public, anon, authenticated;

-- Server only: what the client sees, or null when the link doesn't work.
-- Each post's latest answer comes with it, so a client who comes back sees
-- what they said.
create or replace function public.open_review_link(p_key text, p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.review_links;
begin
  perform public.check_public_key(p_key);
  link := public.live_review_link(p_token);
  if link.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'snapshot', link.snapshot,
    'expiresAt', link.expires_at,
    'answers', coalesce((
      select jsonb_agg(jsonb_build_object('post', post, 'verdict', verdict, 'comment', comment, 'name', name, 'at', at) order by at)
      from (
        select distinct on (post) post, verdict, comment, name, at
        from public.review_answers where link_id = link.id
        order by post, at desc
      ) latest
    ), '[]'::jsonb)
  );
end;
$$;

-- Server only: records a client's answer to one post. Refuses with
--   cc_review_link_gone    the link doesn't work any more
--   cc_review_answer_limit the link already has 60 answers
create or replace function public.answer_review_link(
  p_key text,
  p_token text,
  p_post text,
  p_verdict text,
  p_comment text,
  p_name text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.review_links;
begin
  perform public.check_public_key(p_key);
  link := public.live_review_link(p_token);
  if link.id is null then
    raise exception 'cc_review_link_gone' using errcode = 'P0001';
  end if;
  -- One answer at a time per link, so the cap holds when two arrive together.
  perform pg_advisory_xact_lock(hashtextextended('review_answers:' || link.id::text, 0));
  if (select count(*) from public.review_answers where link_id = link.id) >= 60 then
    raise exception 'cc_review_answer_limit' using errcode = 'P0001';
  end if;
  insert into public.review_answers (link_id, user_id, post, verdict, comment, name)
    values (link.id, link.user_id, p_post, p_verdict, left(coalesce(p_comment, ''), 1000), left(coalesce(p_name, ''), 60));
end;
$$;

revoke all on function public.create_review_link(uuid, text, jsonb, integer) from public;
revoke all on function public.revoke_review_links(uuid) from public;
revoke all on function public.open_review_link(text, text) from public;
revoke all on function public.answer_review_link(text, text, text, text, text, text) from public;
grant execute on function public.create_review_link(uuid, text, jsonb, integer) to authenticated;
grant execute on function public.revoke_review_links(uuid) to authenticated;
-- Clients are signed out, so the server calls these as anon, proving itself with the key.
grant execute on function public.open_review_link(text, text) to anon, authenticated;
grant execute on function public.answer_review_link(text, text, text, text, text, text) to anon, authenticated;

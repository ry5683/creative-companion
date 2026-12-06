-- The public website: the no-sign-up demo and the early-access list.
--
-- Signed-out visitors have no account, so these work differently from the
-- app's own tables:
--
-- 1. The server, not the browser, calls the two functions below. It proves
--    it is the server with CC_DEMO_KEY (a Vercel setting); only a hash of it
--    is kept here. Without the right key both functions refuse, so nobody
--    can use up the demo's allowance by calling them from outside.
-- 2. A visitor is known only by a random-looking code the server makes from
--    the connection and the date (lib/publicLimits.ts). It changes every
--    day and cannot be turned back into an IP address. Rows are deleted
--    after two days.
-- 3. The demo never stores what a visitor pastes. public_hits holds only
--    the kind, the visitor code and the time.
--
-- The limits live in public_limits, which only the database owner can
-- change (SQL editor), e.g.:
--   update public.public_limits set demos_per_day_total = 500;
--
-- Set the key once, after choosing one (e.g. `openssl rand -hex 32`) and
-- putting the same value in Vercel as CC_DEMO_KEY:
--   update public.public_limits
--   set key_hash = encode(sha256(convert_to('<the key>', 'UTF8')), 'hex');
--
-- Safe to run more than once.

create table if not exists public.public_limits (
  id boolean primary key default true check (id),
  -- Demo runs one visitor may make in a day.
  demos_per_visitor_per_day integer not null check (demos_per_visitor_per_day >= 0),
  -- Demo runs across every visitor over any rolling 24 hours: the hard
  -- ceiling on what the demo can spend. At most about $0.002 each.
  demos_per_day_total integer not null check (demos_per_day_total >= 0),
  -- Early-access sign-ups one visitor may send in a day.
  waitlist_per_visitor_per_day integer not null check (waitlist_per_visitor_per_day >= 0),
  -- sha256 of CC_DEMO_KEY, hex. Null until set: everything refuses.
  key_hash text
);

insert into public.public_limits (demos_per_visitor_per_day, demos_per_day_total, waitlist_per_visitor_per_day)
values (3, 300, 5)
on conflict (id) do nothing;

alter table public.public_limits enable row level security;
revoke all on table public.public_limits from public, anon, authenticated;

create table if not exists public.public_hits (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('demo', 'waitlist')),
  visitor text not null check (visitor ~ '^[a-f0-9]{32}$'),
  at timestamptz not null default now()
);

create index if not exists public_hits_kind_at on public.public_hits (kind, at desc);
create index if not exists public_hits_visitor on public.public_hits (visitor, kind, at desc);

alter table public.public_hits enable row level security;
revoke all on table public.public_hits from public, anon, authenticated;

create table if not exists public.waitlist (
  email text primary key check (email = lower(email) and length(email) between 3 and 254 and email like '%_@_%'),
  joined_at timestamptz not null default now(),
  -- Set once the founder sends an invitation (npm run accounts -- add).
  invited_at timestamptz
);

alter table public.waitlist enable row level security;
revoke all on table public.waitlist from public, anon, authenticated;

-- Refuses unless p_key is the server's key.
create or replace function public.check_public_key(p_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  wanted text;
begin
  select key_hash into wanted from public.public_limits where id;
  if wanted is null or p_key is null
     or encode(sha256(convert_to(p_key, 'UTF8')), 'hex') <> wanted then
    raise exception 'cc_public_key' using errcode = 'P0001';
  end if;
end;
$$;

-- Counts one demo run before the AI is asked, or refuses with:
--   cc_public_key           not called by the server
--   cc_demo_visitor_limit   this visitor has used today's runs
--   cc_demo_daily_limit     the demo has used today's allowance
create or replace function public.start_demo_run(p_key text, p_visitor text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim public.public_limits;
begin
  perform public.check_public_key(p_key);
  select * into strict lim from public.public_limits where id;

  -- One run is checked and counted at a time, so a flood of parallel
  -- requests cannot slip past the totals.
  perform pg_advisory_xact_lock(hashtextextended('public_hits:demo', 0));

  delete from public.public_hits where at < now() - interval '2 days';

  if (select count(*) from public.public_hits
      where kind = 'demo' and visitor = p_visitor and at > now() - interval '24 hours') >= lim.demos_per_visitor_per_day then
    raise exception 'cc_demo_visitor_limit' using errcode = 'P0001';
  end if;
  if (select count(*) from public.public_hits
      where kind = 'demo' and at > now() - interval '24 hours') >= lim.demos_per_day_total then
    raise exception 'cc_demo_daily_limit' using errcode = 'P0001';
  end if;

  insert into public.public_hits (kind, visitor) values ('demo', p_visitor);
end;
$$;

-- Adds an email to the early-access list. Joining twice is not an error
-- and changes nothing. Refuses with cc_public_key or cc_waitlist_limit.
create or replace function public.join_waitlist(p_key text, p_visitor text, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim public.public_limits;
begin
  perform public.check_public_key(p_key);
  select * into strict lim from public.public_limits where id;
  perform pg_advisory_xact_lock(hashtextextended('public_hits:waitlist:' || p_visitor, 0));

  if (select count(*) from public.public_hits
      where kind = 'waitlist' and visitor = p_visitor and at > now() - interval '24 hours') >= lim.waitlist_per_visitor_per_day then
    raise exception 'cc_waitlist_limit' using errcode = 'P0001';
  end if;

  insert into public.public_hits (kind, visitor) values ('waitlist', p_visitor);
  insert into public.waitlist (email) values (lower(trim(p_email))) on conflict (email) do nothing;
end;
$$;

revoke all on function public.check_public_key(text) from public, anon, authenticated;
revoke all on function public.start_demo_run(text, text) from public;
revoke all on function public.join_waitlist(text, text, text) from public;
-- The server calls these with the publishable key (no session), so as anon.
-- The key check inside is what stops anyone else.
grant execute on function public.start_demo_run(text, text) to anon, authenticated;
grant execute on function public.join_waitlist(text, text, text) to anon, authenticated;

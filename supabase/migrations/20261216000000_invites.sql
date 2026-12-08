-- Letting people in without the SQL editor (docs/admin-board.md, "Invites").
--
-- Sign-up stays invite-only. What changes is how an invitation happens:
-- - Requests: anyone who tries to sign in without an account, asks for
--   access, or joins the early-access list lands in access_requests. The
--   founder taps Approve on the admin board; the app's server then makes the
--   account and emails the invitation.
-- - Invite codes: the founder makes a code (for a group, an event, a
--   friend). Whoever enters a working code with their email is let in
--   straight away, up to the code's number of uses and until it expires.
-- - Testers: a signed-in person can ask to be a tester. Only the founder's
--   approval makes them one.
--
-- The server reaches the signed-out parts (requests, codes) with its key
-- (CC_DEMO_KEY); the admin parts also need an admin's own session
-- (require_admin, *_admin_board.sql).
--
-- Run after 20261215000000_admin_board.sql. Safe to run more than once.

-- 1. Requests ------------------------------------------------------------------

create table if not exists public.access_requests (
  email text primary key check (email = lower(email) and length(email) between 3 and 254 and email like '%_@_%'),
  -- How they asked: a sign-in without an account, the "Ask for access" form,
  -- the landing page's early-access list, or an invite code.
  source text not null check (source in ('sign_in', 'form', 'waitlist', 'code', 'founder')),
  -- What they wrote when asking, if anything (who they are, how they heard).
  note text check (length(note) <= 500),
  -- The invite code they used, when they came in with one.
  code text,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  attempts integer not null default 1,
  status text not null default 'waiting' check (status in ('waiting', 'approved', 'declined')),
  decided_at timestamptz
);
create index if not exists access_requests_status on public.access_requests (status, last_at desc);
alter table public.access_requests enable row level security;
revoke all on table public.access_requests from public, anon, authenticated;

-- Everyone already on the early-access list becomes a request.
insert into public.access_requests (email, source, first_at, last_at, status, decided_at)
  select email, 'waitlist', joined_at, joined_at,
    case when invited_at is null then 'waiting' else 'approved' end, invited_at
  from public.waitlist
on conflict (email) do nothing;

-- Requests and code tries count against the same per-visitor limit table as the demo.
alter table public.public_hits drop constraint if exists public_hits_kind_check;
alter table public.public_hits add constraint public_hits_kind_check check (kind in ('demo', 'waitlist', 'access', 'code'));

-- Server only: records that someone asked to get in. Returns true the first
-- time this email asks (so the founder can be told once), false after that,
-- and false for an email that already has an account or a decision.
-- A visitor may ask 5 times a day (p_visitor, lib/publicLimits.ts).
create or replace function public.request_access(p_key text, p_visitor text, p_email text, p_source text, p_note text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  addr text := lower(trim(p_email));
  inserted boolean;
begin
  perform public.check_public_key(p_key);
  if p_visitor is not null then
    perform pg_advisory_xact_lock(hashtextextended('public_hits:access:' || p_visitor, 0));
    if (select count(*) from public.public_hits where kind = 'access' and visitor = p_visitor and at > now() - interval '24 hours') >= 5 then
      raise exception 'cc_access_limit' using errcode = 'P0001';
    end if;
    insert into public.public_hits (kind, visitor) values ('access', p_visitor);
  end if;
  if exists (select 1 from auth.users where lower(email) = addr) then
    return false;
  end if;
  insert into public.access_requests (email, source, note) values (addr, p_source, nullif(left(trim(coalesce(p_note, '')), 500), ''))
    on conflict (email) do update set
      last_at = now(),
      attempts = access_requests.attempts + 1,
      -- A later note replaces an empty one, never a written one.
      note = coalesce(access_requests.note, excluded.note)
    returning (xmax = 0) into inserted;
  return inserted and (select status from public.access_requests where email = addr) = 'waiting';
end;
$$;

-- The early-access list now also makes a request.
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
  if not exists (select 1 from auth.users where lower(email) = lower(trim(p_email))) then
    insert into public.access_requests (email, source) values (lower(trim(p_email)), 'waitlist')
      on conflict (email) do update set last_at = now(), attempts = access_requests.attempts + 1;
  end if;
end;
$$;

-- Admin: requests by status, newest first, with how many are waiting.
create or replace function public.admin_requests(p_key text, p_status text default 'waiting')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin(p_key);
  return jsonb_build_object(
    'waiting', (select count(*) from public.access_requests where status = 'waiting'),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'email', email, 'source', source, 'note', note, 'code', code, 'firstAt', first_at, 'lastAt', last_at,
        'attempts', attempts, 'status', status, 'decidedAt', decided_at,
        'hasAccount', exists (select 1 from auth.users u where lower(u.email) = r.email)
      ) order by last_at desc)
      from (select * from public.access_requests where status = p_status order by last_at desc limit 300) r
    ), '[]'::jsonb)
  );
end;
$$;

-- Admin: records the decision. Approving one that isn't asked for yet
-- (inviting someone directly) adds it. The server makes the account and
-- sends the email; this only remembers.
create or replace function public.admin_decide_request(p_key text, p_email text, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  addr text := lower(trim(p_email));
begin
  perform public.require_admin(p_key);
  insert into public.access_requests (email, source, status, decided_at)
    values (addr, 'founder', case when p_approve then 'approved' else 'declined' end, now())
    on conflict (email) do update set status = excluded.status, decided_at = now();
  update public.waitlist set invited_at = coalesce(invited_at, now()) where email = addr and p_approve;
end;
$$;

-- 2. Invite codes --------------------------------------------------------------

create table if not exists public.invite_codes (
  -- Kept as typed, in capitals. The founder sees and shares it.
  code text primary key check (code ~ '^[A-Z0-9-]{4,32}$'),
  label text check (length(label) <= 80),
  max_uses integer not null check (max_uses between 1 and 10000),
  uses integer not null default 0,
  expires_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.invite_codes enable row level security;
revoke all on table public.invite_codes from public, anon, authenticated;

-- Server only: someone enters a code with their email. True when the code
-- works (and one use is taken), false otherwise. A visitor gets 10 tries a
-- day, so codes can't be guessed by trying many.
create or replace function public.redeem_invite_code(p_key text, p_visitor text, p_code text, p_email text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.invite_codes;
  addr text := lower(trim(p_email));
begin
  perform public.check_public_key(p_key);
  perform pg_advisory_xact_lock(hashtextextended('public_hits:code:' || p_visitor, 0));
  if (select count(*) from public.public_hits where kind = 'code' and visitor = p_visitor and at > now() - interval '24 hours') >= 10 then
    raise exception 'cc_code_limit' using errcode = 'P0001';
  end if;
  insert into public.public_hits (kind, visitor) values ('code', p_visitor);

  select * into c from public.invite_codes where code = upper(trim(p_code)) for update;
  if c.code is null or not c.active or (c.expires_at is not null and c.expires_at < now()) then
    return false;
  end if;
  -- Someone already approved, or with an account, doesn't use up a place.
  if exists (select 1 from auth.users where lower(email) = addr)
     or exists (select 1 from public.access_requests where email = addr and status = 'approved') then
    return true;
  end if;
  if c.uses >= c.max_uses then
    return false;
  end if;
  update public.invite_codes set uses = uses + 1 where code = c.code;
  insert into public.access_requests (email, source, code, status, decided_at)
    values (addr, 'code', c.code, 'approved', now())
    on conflict (email) do update set status = 'approved', code = c.code, decided_at = now(), last_at = now();
  return true;
end;
$$;

create or replace function public.admin_codes(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin(p_key);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'code', code, 'label', label, 'maxUses', max_uses, 'uses', uses, 'expiresAt', expires_at, 'active', active, 'createdAt', created_at
    ) order by created_at desc)
    from public.invite_codes
  ), '[]'::jsonb);
end;
$$;

-- Admin: makes a code. False when that code is already taken.
create or replace function public.admin_save_code(p_key text, p_code text, p_label text, p_max_uses integer, p_expires_at timestamptz)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  made integer;
begin
  perform public.require_admin(p_key);
  insert into public.invite_codes (code, label, max_uses, expires_at)
    values (upper(trim(p_code)), nullif(trim(coalesce(p_label, '')), ''), p_max_uses, p_expires_at)
    on conflict (code) do nothing;
  get diagnostics made = row_count;
  return made = 1;
end;
$$;

create or replace function public.admin_code_active(p_key text, p_code text, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin(p_key);
  update public.invite_codes set active = p_active where code = upper(trim(p_code));
end;
$$;

-- 3. Testers -------------------------------------------------------------------

create table if not exists public.tester_requests (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text check (length(note) <= 500),
  requested_at timestamptz not null default now(),
  status text not null default 'waiting' check (status in ('waiting', 'approved', 'declined')),
  decided_at timestamptz
);
alter table public.tester_requests enable row level security;
revoke all on table public.tester_requests from public, anon, authenticated;

-- A signed-in person asks to be a tester. Asking again only updates the note
-- while it waits; a decision stands until the founder changes it.
create or replace function public.request_tester(p_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  now_status text;
begin
  if uid is null then
    raise exception 'sign_in_required' using errcode = '28000';
  end if;
  insert into public.tester_requests (user_id, note) values (uid, nullif(left(trim(coalesce(p_note, '')), 500), ''))
    on conflict (user_id) do update set note = coalesce(excluded.note, tester_requests.note)
      where tester_requests.status = 'waiting';
  select status into now_status from public.tester_requests where user_id = uid;
  return now_status;
end;
$$;

-- The signed-in person's own tester request: 'none', 'waiting', 'approved' or 'declined'.
create or replace function public.my_tester_request()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select status from public.tester_requests where user_id = (select auth.uid())), 'none');
$$;

create or replace function public.admin_tester_requests(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin(p_key);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'userId', t.user_id, 'email', u.email, 'note', t.note, 'requestedAt', t.requested_at, 'status', t.status, 'decidedAt', t.decided_at
    ) order by t.requested_at desc)
    from public.tester_requests t join auth.users u on u.id = t.user_id
    where t.status = 'waiting' or t.decided_at > now() - interval '30 days'
  ), '[]'::jsonb);
end;
$$;

-- Admin: make someone a tester, or stop. Answers their request if they made one.
-- Stopping clears only a tester grant, as make_tester does (*_testers.sql).
create or replace function public.admin_set_tester(p_key text, p_user uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin(p_key);
  if not exists (select 1 from auth.users where id = p_user) then
    raise exception 'cc_no_account' using errcode = 'P0001';
  end if;
  insert into public.subscriptions (user_id, granted_plan) values (p_user, case when p_on then 'tester' end)
    on conflict (user_id) do update
      set granted_plan = case
            when p_on then 'tester'
            when subscriptions.granted_plan = 'tester' then null
            else subscriptions.granted_plan
          end,
          updated_at = now();
  update public.tester_requests set status = case when p_on then 'approved' else 'declined' end, decided_at = now()
    where user_id = p_user and (status = 'waiting' or p_on);
end;
$$;

-- 4. Who may call what -----------------------------------------------------------

revoke all on function public.request_access(text, text, text, text, text) from public;
revoke all on function public.redeem_invite_code(text, text, text, text) from public;
revoke all on function public.join_waitlist(text, text, text) from public;
revoke all on function public.admin_requests(text, text) from public, anon;
revoke all on function public.admin_decide_request(text, text, boolean) from public, anon;
revoke all on function public.admin_codes(text) from public, anon;
revoke all on function public.admin_save_code(text, text, text, integer, timestamptz) from public, anon;
revoke all on function public.admin_code_active(text, text, boolean) from public, anon;
revoke all on function public.request_tester(text) from public, anon;
revoke all on function public.my_tester_request() from public, anon;
revoke all on function public.admin_tester_requests(text) from public, anon;
revoke all on function public.admin_set_tester(text, uuid, boolean) from public, anon;
-- Signed out, the server proves itself with the key.
grant execute on function public.request_access(text, text, text, text, text) to anon, authenticated;
grant execute on function public.redeem_invite_code(text, text, text, text) to anon, authenticated;
grant execute on function public.join_waitlist(text, text, text) to anon, authenticated;
-- Signed in.
grant execute on function public.request_tester(text) to authenticated;
grant execute on function public.my_tester_request() to authenticated;
grant execute on function public.admin_requests(text, text) to authenticated;
grant execute on function public.admin_decide_request(text, text, boolean) to authenticated;
grant execute on function public.admin_codes(text) to authenticated;
grant execute on function public.admin_save_code(text, text, text, integer, timestamptz) to authenticated;
grant execute on function public.admin_code_active(text, text, boolean) to authenticated;
grant execute on function public.admin_tester_requests(text) to authenticated;
grant execute on function public.admin_set_tester(text, uuid, boolean) to authenticated;

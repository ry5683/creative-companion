-- Connect codes: signing the Lightroom plugin or the Resolve script in from
-- the app (Settings > Export from > Connect), with no sign-in email.
--
-- A signed-in person asks for a code; the app shows it (for example
-- KMTR-QWHX). They type it into the plugin or the script, which trades it
-- once for its own login (/api/plugin/redeem). A code:
--   - works once, and only for 10 minutes;
--   - is kept only as its sha256, so a copy of this table can't sign anyone in;
--   - replaces the person's earlier unused code.
--
-- Run after 20261206000000_public_site.sql (it uses check_public_key).
-- Safe to run more than once.

create table if not exists public.connect_codes (
  code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by text check (used_by in ('lightroom', 'resolve'))
);

create index if not exists connect_codes_user on public.connect_codes (user_id);

alter table public.connect_codes enable row level security;

-- People can see their own codes (the app checks whether one has been
-- used). Nobody writes the table directly: only the functions below.
drop policy if exists "own connect codes" on public.connect_codes;
create policy "own connect codes" on public.connect_codes
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.connect_codes from public, anon, authenticated;
grant select on public.connect_codes to authenticated;

-- Signed in: keeps a new code for the person asking, valid for 10 minutes.
-- The server makes the code and sends only its hash.
create or replace function public.start_connect_code(p_hash text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  ends timestamptz := now() + interval '10 minutes';
begin
  if me is null then
    raise exception 'cc_sign_in_required' using errcode = 'P0001';
  end if;
  -- Tidy up: the person's unused codes, and anyone's from over a day ago.
  delete from public.connect_codes
    where (user_id = me and used_at is null) or created_at < now() - interval '1 day';
  insert into public.connect_codes (code_hash, user_id, expires_at) values (p_hash, me, ends);
  return ends;
end;
$$;

-- Server only (signed out, proving itself with CC_DEMO_KEY): uses up a code
-- and says whose it was. Returns no rows for a wrong, used or expired code.
create or replace function public.redeem_connect_code(p_key text, p_hash text, p_app text)
returns table (email text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner uuid;
begin
  perform public.check_public_key(p_key);
  update public.connect_codes
    set used_at = now(), used_by = p_app
    where code_hash = p_hash and used_at is null and expires_at > now()
    returning user_id into owner;
  if owner is null then
    return;
  end if;
  return query select u.email::text from auth.users u where u.id = owner;
end;
$$;

revoke all on function public.start_connect_code(text) from public, anon;
revoke all on function public.redeem_connect_code(text, text, text) from public, authenticated;
grant execute on function public.start_connect_code(text) to authenticated;
grant execute on function public.redeem_connect_code(text, text, text) to anon;

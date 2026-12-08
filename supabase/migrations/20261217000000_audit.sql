-- Security alerts (docs/admin-board.md, "Security").
--
-- Writes down every change to someone's account that they didn't make
-- themselves, whoever made it: the app's server, the founder on the admin
-- board, the Supabase dashboard or SQL editor, Supabase's sign-in service,
-- or anyone holding a server key. The database itself does the watching
-- (triggers), so a change made straight in the dashboard is caught too.
--
-- What's watched:
-- - public.subscriptions: a plan given for free (tester, gift), the trial's
--   end, the paid plan and its status, the row being removed
-- - public.admins: someone made or unmade an admin
-- - public.plan_limits and public.ai_limits: allowances changed
-- - auth.users: account made or removed, email or phone changed, banned,
--   a password set (the app has no passwords), sign-in roles changed
-- - auth.identities: a sign-in method (Apple, Google, email) added or removed
--
-- Only counts and settings are written, never anything anyone made. The
-- log can be read only by an admin, on the board (admin_audit).
--
-- Each change that needs a look is an alert: the founder is emailed and
-- gets a notification on their devices within a minute. The app's every-
-- minute job (/api/publish/run) sends them; with pg_net and the alert
-- address set (audit_settings, below) they go out within seconds instead.
-- Changes the founder made on the board, and the billing updates Stripe
-- sends, are written down without an alert.
--
-- Run after 20261216000000_invites.sql. Safe to run more than once.

create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  -- The account it happened to; null for app-wide settings (allowances).
  subject uuid,
  -- Kept as text, so the line still says who after the account is gone.
  subject_email text,
  -- What changed, as a short name (see audit_what in lib/admin/audit.ts).
  what text not null check (what ~ '^[a-z_]{1,40}$'),
  -- Before and after, for small settings only (plan names, dates, flags).
  detail jsonb not null default '{}'::jsonb check (pg_column_size(detail) <= 4000),
  -- Who did it: founder, server, dashboard, auth, secret_key, account, other.
  actor text not null,
  -- The signed-in account that did it, when there was one.
  actor_user uuid,
  actor_email text,
  -- The database role underneath (for the curious; "postgres" is the dashboard).
  actor_role text,
  alert boolean not null default false,
  alerted_at timestamptz,
  seen_at timestamptz
);
create index if not exists audit_log_at on public.audit_log (at desc);
create index if not exists audit_log_unsent on public.audit_log (id) where alert and alerted_at is null;
alter table public.audit_log enable row level security;
revoke all on table public.audit_log from public, anon, authenticated;

-- Where the database calls to send alerts at once (optional; needs pg_net).
-- Set by the founder in the SQL editor (docs/admin-board.md):
--   insert into public.audit_settings (id, alert_url, alert_secret)
--   values (true, 'https://creative-companion.app/api/admin/alerts', '<CC_CRON_SECRET>')
--   on conflict (id) do update set alert_url = excluded.alert_url, alert_secret = excluded.alert_secret;
create table if not exists public.audit_settings (
  id boolean primary key default true check (id),
  alert_url text check (alert_url like 'https://%'),
  alert_secret text
);
alter table public.audit_settings enable row level security;
revoke all on table public.audit_settings from public, anon, authenticated;

-- Who is making the change right now, read from the connection:
-- - Through the app's API, Supabase passes the caller's token: anon means
--   the app's server (with its key), authenticated a signed-in account,
--   service_role someone with the secret key.
-- - Supabase's sign-in service connects as supabase_auth_admin.
-- - The dashboard and SQL editor connect as postgres (or supabase_admin)
--   with no token.
create or replace function public.audit_actor(out kind text, out uid uuid, out role_name text)
language plpgsql
stable
set search_path = ''
as $$
declare
  claims jsonb;
begin
  begin
    claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  exception when others then
    claims := null;
  end;
  role_name := coalesce(claims->>'role', session_user::text);
  uid := case when claims->>'sub' ~ '^[0-9a-f-]{36}$' then (claims->>'sub')::uuid end;
  kind := case
    when session_user::text = 'supabase_auth_admin' then 'auth'
    when claims is null and session_user::text in ('postgres', 'supabase_admin') then 'dashboard'
    when claims->>'role' = 'service_role' then 'secret_key'
    when claims->>'role' = 'anon' then 'server'
    when claims->>'role' = 'authenticated' and uid is not null then
      case when exists (select 1 from public.admins a where a.user_id = uid) then 'founder' else 'account' end
    else 'other'
  end;
end;
$$;

-- Writes one line, unless the account's owner made the change themselves.
-- p_alert: whether this kind of change needs a look. Changes the founder
-- made on the board never alert (they know). p_email: the account's email
-- when it can no longer be looked up (the account was just removed).
create or replace function public.audit_write(p_subject uuid, p_what text, p_detail jsonb, p_alert boolean, p_email text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  who record := public.audit_actor();
begin
  if who.uid is not null and who.uid = p_subject then
    return;
  end if;
  insert into public.audit_log (subject, subject_email, what, detail, actor, actor_user, actor_email, actor_role, alert)
  values (
    p_subject,
    coalesce(p_email, (select u.email from auth.users u where u.id = p_subject)),
    p_what,
    coalesce(p_detail, '{}'::jsonb),
    who.kind,
    who.uid,
    (select u.email from auth.users u where u.id = who.uid),
    who.role_name,
    p_alert and who.kind <> 'founder'
  );
exception when others then
  -- Writing the log must never stop the change itself.
  raise warning 'audit_write failed: %', sqlerrm;
end;
$$;

-- A small helper: {"from": old, "to": new} for one field.
create or replace function public.audit_change(p_old jsonb, p_new jsonb, p_field text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('from', p_old -> p_field, 'to', p_new -> p_field);
$$;

-- 1. Plans --------------------------------------------------------------------------

create or replace function public.audit_subscriptions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  who text := (public.audit_actor()).kind;
  -- Stripe's updates come through the app's server (billing_apply): written down, no alert.
  billing boolean := who = 'server';
begin
  if tg_op = 'DELETE' then
    -- Gone along with the whole account: account_removed already says so.
    if exists (select 1 from auth.users u where u.id = old.user_id) then
      perform public.audit_write(old.user_id, 'plan_removed', jsonb_build_object('plan', o->'plan', 'grantedPlan', o->'granted_plan'), true);
    end if;
    return old;
  end if;
  if (o->'granted_plan') is distinct from (n->'granted_plan') and not (tg_op = 'INSERT' and n->'granted_plan' = 'null'::jsonb) then
    perform public.audit_write(new.user_id, 'granted_plan', public.audit_change(o, n, 'granted_plan'), true);
  end if;
  if tg_op = 'UPDATE' and (o->'trial_ends_at') is distinct from (n->'trial_ends_at') then
    perform public.audit_write(new.user_id, 'trial_end', public.audit_change(o, n, 'trial_ends_at'), true);
  end if;
  if tg_op = 'UPDATE' and ((o->'plan') is distinct from (n->'plan') or (o->'status') is distinct from (n->'status')) then
    perform public.audit_write(new.user_id, 'paid_plan',
      jsonb_build_object('from', jsonb_build_object('plan', o->'plan', 'status', o->'status'), 'to', jsonb_build_object('plan', n->'plan', 'status', n->'status')),
      not billing);
  end if;
  if tg_op = 'UPDATE' and (o->'stripe_customer_id') is distinct from (n->'stripe_customer_id') and o->'stripe_customer_id' <> 'null'::jsonb then
    perform public.audit_write(new.user_id, 'billing_customer', public.audit_change(o, n, 'stripe_customer_id'), true);
  end if;
  return new;
end;
$$;

drop trigger if exists audit_subscriptions on public.subscriptions;
create trigger audit_subscriptions after insert or update or delete on public.subscriptions
  for each row execute function public.audit_subscriptions();

-- 2. Admins -------------------------------------------------------------------------

create or replace function public.audit_admins()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.audit_write(new.user_id, 'admin_added', '{}'::jsonb, true);
    return new;
  end if;
  if exists (select 1 from auth.users u where u.id = old.user_id) then
    perform public.audit_write(old.user_id, 'admin_removed', '{}'::jsonb, true);
  end if;
  return old;
end;
$$;

drop trigger if exists audit_admins on public.admins;
create trigger audit_admins after insert or delete on public.admins
  for each row execute function public.audit_admins();

-- 3. Allowances (for everyone, so no one account) -------------------------------------

create or replace function public.audit_limits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  changed jsonb := '{}'::jsonb;
  k text;
begin
  for k in select jsonb_object_keys(coalesce(n, o)) loop
    if (o -> k) is distinct from (n -> k) then
      changed := changed || jsonb_build_object(k, jsonb_build_object('from', o -> k, 'to', n -> k));
    end if;
  end loop;
  if changed <> '{}'::jsonb then
    perform public.audit_write(null, 'allowance', jsonb_build_object('table', tg_table_name, 'plan', coalesce(n, o) -> 'plan', 'changes', changed), true);
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists audit_plan_limits on public.plan_limits;
create trigger audit_plan_limits after insert or update or delete on public.plan_limits
  for each row execute function public.audit_limits();
drop trigger if exists audit_ai_limits on public.ai_limits;
create trigger audit_ai_limits after update on public.ai_limits
  for each row execute function public.audit_limits();

-- 4. Accounts and sign-in methods ------------------------------------------------------

create or replace function public.audit_users()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  id uuid := coalesce((n->>'id')::uuid, (o->>'id')::uuid);
begin
  if tg_op = 'INSERT' then
    -- Expected: the founder approved them or they used a code. Written down, no alert.
    perform public.audit_write(id, 'account_made', jsonb_build_object('email', n->'email'), false);
    return new;
  end if;
  if tg_op = 'DELETE' then
    perform public.audit_write(id, 'account_removed', '{}'::jsonb, true, o->>'email');
    return old;
  end if;
  if (o->'email') is distinct from (n->'email') then
    perform public.audit_write(id, 'email', public.audit_change(o, n, 'email'), true);
  end if;
  if (o->'phone') is distinct from (n->'phone') then
    perform public.audit_write(id, 'phone', public.audit_change(o, n, 'phone'), true);
  end if;
  if (o->'banned_until') is distinct from (n->'banned_until') then
    perform public.audit_write(id, 'banned', public.audit_change(o, n, 'banned_until'), true);
  end if;
  if (o->'deleted_at') is distinct from (n->'deleted_at') then
    perform public.audit_write(id, 'account_removed', public.audit_change(o, n, 'deleted_at'), true);
  end if;
  -- Only whether a password exists, never the password's hash.
  if coalesce(o->>'encrypted_password', '') = '' and coalesce(n->>'encrypted_password', '') <> '' then
    perform public.audit_write(id, 'password_set', '{}'::jsonb, true);
  end if;
  -- Roles and claims an app reads (not the providers list, which changes on every linked sign-in).
  if ((o->'raw_app_meta_data') - 'provider' - 'providers') is distinct from ((n->'raw_app_meta_data') - 'provider' - 'providers') then
    perform public.audit_write(id, 'account_settings',
      jsonb_build_object('from', (o->'raw_app_meta_data') - 'provider' - 'providers', 'to', (n->'raw_app_meta_data') - 'provider' - 'providers'), true);
  end if;
  return new;
end;
$$;

drop trigger if exists audit_users on auth.users;
create trigger audit_users after insert or update or delete on auth.users
  for each row execute function public.audit_users();

create or replace function public.audit_identities()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  who text := (public.audit_actor()).kind;
begin
  if tg_op = 'INSERT' then
    -- Supabase's sign-in service adds one when someone signs in a new way
    -- (their first time with Google, say): written down, no alert. Added
    -- any other way, it needs a look.
    perform public.audit_write(new.user_id, 'sign_in_added', jsonb_build_object('provider', new.provider), who <> 'auth');
    return new;
  end if;
  if exists (select 1 from auth.users u where u.id = old.user_id) then
    perform public.audit_write(old.user_id, 'sign_in_removed', jsonb_build_object('provider', old.provider), true);
  end if;
  return old;
end;
$$;

drop trigger if exists audit_identities on auth.identities;
create trigger audit_identities after insert or delete on auth.identities
  for each row execute function public.audit_identities();

-- 5. Sending alerts --------------------------------------------------------------------

-- With pg_net and an alert address set, a new alert calls the app at once.
-- Without them nothing happens here, and the every-minute job sends it.
create or replace function public.audit_ping()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.audit_settings;
begin
  if not new.alert or to_regnamespace('net') is null then
    return new;
  end if;
  select * into s from public.audit_settings where id;
  if s.alert_url is null or s.alert_secret is null then
    return new;
  end if;
  execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := jsonb_build_object(''Content-Type'', ''application/json'', ''Authorization'', ''Bearer '' || $2))'
    using s.alert_url, s.alert_secret;
  return new;
exception when others then
  raise warning 'audit_ping failed: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists audit_ping on public.audit_log;
create trigger audit_ping after insert on public.audit_log
  for each row execute function public.audit_ping();

-- Server only: the alerts not sent yet (marked sent as they're handed out,
-- so each goes once), and the admins' devices and emails to send them to.
create or replace function public.claim_audit_alerts(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  picked jsonb;
begin
  perform public.check_public_key(p_key);
  with due as (
    select id from public.audit_log where alert and alerted_at is null order by id limit 50 for update skip locked
  ), sent as (
    update public.audit_log l set alerted_at = now() from due where l.id = due.id
    returning l.id, l.at, l.subject_email, l.what, l.detail, l.actor, l.actor_email, l.actor_role
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'at', at, 'subjectEmail', subject_email, 'what', what, 'detail', detail,
    'actor', actor, 'actorEmail', actor_email, 'actorRole', actor_role
  ) order by id), '[]'::jsonb) into picked from sent;
  if picked = '[]'::jsonb then
    return jsonb_build_object('alerts', picked, 'devices', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'alerts', picked,
    'devices', coalesce((
      select jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth))
      from public.push_subscriptions p join public.admins a on a.user_id = p.user_id
    ), '[]'::jsonb)
  );
end;
$$;

-- 6. Reading the log (admins only) -------------------------------------------------------

create or replace function public.admin_audit(p_key text, p_alerts_only boolean default false, p_limit integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin(p_key);
  return jsonb_build_object(
    'unseen', (select count(*) from public.audit_log where alert and seen_at is null),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'at', at, 'subject', subject, 'subjectEmail', subject_email, 'what', what, 'detail', detail,
        'actor', actor, 'actorEmail', actor_email, 'actorRole', actor_role, 'alert', alert,
        'alertedAt', alerted_at, 'seenAt', seen_at
      ) order by id desc)
      from (
        select * from public.audit_log
        where not p_alerts_only or alert
        order by id desc limit greatest(1, least(p_limit, 500))
      ) l
    ), '[]'::jsonb)
  );
end;
$$;

-- Admin: marks alerts as looked at (all of them, or up to one id).
create or replace function public.admin_audit_seen(p_key text, p_up_to bigint default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin(p_key);
  update public.audit_log set seen_at = now()
    where alert and seen_at is null and (p_up_to is null or id <= p_up_to);
end;
$$;

revoke all on function public.audit_actor() from public, anon, authenticated;
revoke all on function public.audit_write(uuid, text, jsonb, boolean, text) from public, anon, authenticated;
revoke all on function public.audit_change(jsonb, jsonb, text) from public, anon, authenticated;
revoke all on function public.audit_subscriptions() from public, anon, authenticated;
revoke all on function public.audit_admins() from public, anon, authenticated;
revoke all on function public.audit_limits() from public, anon, authenticated;
revoke all on function public.audit_users() from public, anon, authenticated;
revoke all on function public.audit_identities() from public, anon, authenticated;
revoke all on function public.audit_ping() from public, anon, authenticated;
revoke all on function public.claim_audit_alerts(text) from public;
revoke all on function public.admin_audit(text, boolean, integer) from public, anon;
revoke all on function public.admin_audit_seen(text, bigint) from public, anon;
grant execute on function public.claim_audit_alerts(text) to anon, authenticated;
grant execute on function public.admin_audit(text, boolean, integer) to authenticated;
grant execute on function public.admin_audit_seen(text, bigint) to authenticated;

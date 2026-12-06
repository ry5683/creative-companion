-- Plans: Free, Creator and Studio (docs/plans-and-billing.md).
--
-- What each plan allows lives in plan_limits, which only the database owner
-- can change (SQL editor), e.g.:
--   update public.plan_limits set shoots_per_month = 5 where plan = 'free';
--
-- Which plan someone is on lives in subscriptions, one row per account.
-- Nobody can write their own row. It changes only through:
--   - my_plan(), which makes the row the first time (starting the free
--     14-day Studio trial) and reads it;
--   - billing_link_customer() and billing_apply(), which only the server
--     can call: they need the server's key (CC_DEMO_KEY, see
--     *_public_site.sql). The server calls billing_apply() when Stripe
--     reports a change to a subscription.
--   - the database owner, to give someone a plan for free, e.g. a tester:
--       update public.subscriptions set granted_plan = 'studio' where user_id = '<id>';
--
-- Shoots are counted when they are made (shoot_starts), like AI calls in
-- *_ai_usage.sql: deleting a shoot does not give the shoot back, or a
-- person could make and delete shoots forever.
--
-- From this migration on, each person's daily AI allowance and how many
-- calls they may run at once come from their plan, not from ai_limits. The
-- site-wide daily ceiling (ai_limits.calls_per_day_total) still applies.
--
-- Safe to run more than once.

create table if not exists public.plan_limits (
  plan text primary key check (plan in ('free', 'creator', 'studio')),
  -- Shoots one person may make over any rolling 30 days.
  shoots_per_month integer not null check (shoots_per_month >= 0),
  -- AI calls one person may make over any rolling 24 hours.
  ai_calls_per_day integer not null check (ai_calls_per_day >= 0),
  -- AI calls one person may have running at once ("the faster lane").
  running_ai_calls integer not null check (running_ai_calls >= 1),
  -- Client voices, on top of the photographer's own.
  client_voices integer not null check (client_voices >= 0)
);

insert into public.plan_limits (plan, shoots_per_month, ai_calls_per_day, running_ai_calls, client_voices) values
  ('free', 3, 25, 1, 0),
  ('creator', 30, 80, 1, 0),
  ('studio', 300, 200, 2, 25)
on conflict (plan) do nothing;

alter table public.plan_limits enable row level security;
revoke all on table public.plan_limits from public, anon, authenticated;

comment on column public.ai_limits.calls_per_user_per_day is
  'No longer used: each plan''s allowance is in plan_limits.ai_calls_per_day.';
comment on column public.ai_limits.running_per_user is
  'No longer used: each plan''s allowance is in plan_limits.running_ai_calls.';

create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- The plan they pay for, as Stripe last reported it.
  plan text not null default 'free' check (plan in ('free', 'creator', 'studio')),
  -- Stripe's subscription status ('active', 'past_due', 'canceled', ...), or 'none'.
  status text not null default 'none' check (status ~ '^[a-z_]{1,30}$'),
  billing_interval text check (billing_interval in ('month', 'year')),
  -- When the paid period ends (and renews, unless cancel_at_period_end).
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  stripe_customer_id text unique check (stripe_customer_id ~ '^cus_[A-Za-z0-9]{1,250}$'),
  stripe_subscription_id text check (stripe_subscription_id ~ '^sub_[A-Za-z0-9]{1,250}$'),
  -- Every new account tries Studio for 14 days, with no card.
  trial_ends_at timestamptz not null default now() + interval '14 days',
  -- A plan the founder gave for free (testers, friends). Null for most people.
  granted_plan text check (granted_plan in ('creator', 'studio')),
  updated_at timestamptz not null default now()
);

alter table public.subscriptions enable row level security;
revoke all on table public.subscriptions from public, anon, authenticated;
grant select on table public.subscriptions to authenticated;

drop policy if exists "Users see their own subscription" on public.subscriptions;
create policy "Users see their own subscription"
  on public.subscriptions for select to authenticated
  using ((select auth.uid()) = user_id);

create table if not exists public.shoot_starts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  at timestamptz not null default now()
);

create index if not exists shoot_starts_user_at on public.shoot_starts (user_id, at desc);

alter table public.shoot_starts enable row level security;
revoke all on table public.shoot_starts from public, anon, authenticated;

-- Plans in order, so "at least Creator" is a comparison.
create or replace function public.plan_rank(p_plan text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_plan when 'studio' then 3 when 'creator' then 2 else 1 end;
$$;

-- The plan a row gives right now, and why:
--   paid   a Stripe subscription that is active, or past due while Stripe
--          retries the card (a few days of grace, so nobody loses work
--          over an expired card)
--   gift   granted_plan
--   trial  the first 14 days
--   free   otherwise
-- When several apply, the highest plan wins.
create or replace function public.plan_from(s public.subscriptions, out plan text, out source text)
language plpgsql
stable
set search_path = ''
as $$
begin
  plan := 'free';
  source := 'free';
  if s.status in ('active', 'trialing', 'past_due') and s.plan <> 'free' then
    plan := s.plan;
    source := 'paid';
  end if;
  if s.granted_plan is not null and public.plan_rank(s.granted_plan) > public.plan_rank(plan) then
    plan := s.granted_plan;
    source := 'gift';
  end if;
  if s.trial_ends_at > now() and public.plan_rank('studio') > public.plan_rank(plan) then
    plan := 'studio';
    source := 'trial';
  end if;
end;
$$;

-- The signed-in person's subscription row, made on first use.
create or replace function public.own_subscription()
returns public.subscriptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  s public.subscriptions;
begin
  if uid is null then
    raise exception 'sign_in_required' using errcode = '28000';
  end if;
  insert into public.subscriptions (user_id) values (uid) on conflict (user_id) do nothing;
  select * into strict s from public.subscriptions where user_id = uid;
  return s;
end;
$$;

-- The signed-in person's plan, what it allows, and how much of it they
-- have used: everything the Plan section of Settings shows.
create or replace function public.my_plan()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions := public.own_subscription();
  p record := public.plan_from(s);
  lim public.plan_limits;
  oldest timestamptz;
begin
  select * into strict lim from public.plan_limits where plan_limits.plan = p.plan;
  -- When the oldest shoot in the window passes 30 days, one frees up.
  select min(at) into oldest from public.shoot_starts
    where user_id = s.user_id and at > now() - interval '30 days';
  return jsonb_build_object(
    'plan', p.plan,
    'source', p.source,
    'paidPlan', s.plan,
    'status', s.status,
    'interval', s.billing_interval,
    'periodEnd', s.current_period_end,
    'cancelAtPeriodEnd', s.cancel_at_period_end,
    'trialEndsAt', s.trial_ends_at,
    'hasBilling', s.stripe_customer_id is not null,
    'shootsUsed', (select count(*) from public.shoot_starts
                   where user_id = s.user_id and at > now() - interval '30 days'),
    'shootsLimit', lim.shoots_per_month,
    'nextShootFreesAt', oldest + interval '30 days',
    'aiUsedToday', (select count(*) from public.ai_calls
                    where user_id = s.user_id and started_at > now() - interval '24 hours'),
    'aiLimit', lim.ai_calls_per_day,
    'clientVoices', lim.client_voices
  );
end;
$$;

-- Counts one new shoot, or refuses with cc_shoot_limit when the person has
-- made their plan's shoots in the last 30 days.
create or replace function public.start_shoot()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions := public.own_subscription();
  lim public.plan_limits;
begin
  select * into strict lim from public.plan_limits where plan = (public.plan_from(s)).plan;
  -- One person's check and insert happen one request at a time.
  perform pg_advisory_xact_lock(hashtextextended('shoot_starts:' || s.user_id::text, 0));
  if (select count(*) from public.shoot_starts
      where user_id = s.user_id and at > now() - interval '30 days') >= lim.shoots_per_month then
    raise exception 'cc_shoot_limit' using errcode = 'P0001';
  end if;
  insert into public.shoot_starts (user_id) values (s.user_id);
end;
$$;

-- The AI ledger from *_ai_usage.sql, now with each plan's allowance.
create or replace function public.start_ai_call(p_kind text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  site public.ai_limits;
  lim public.plan_limits;
  new_id uuid;
begin
  if uid is null then
    raise exception 'sign_in_required' using errcode = '28000';
  end if;
  select * into strict site from public.ai_limits where id;
  select * into strict lim from public.plan_limits
    where plan = (public.plan_from(public.own_subscription())).plan;

  perform pg_advisory_xact_lock(hashtextextended('ai_calls:' || uid::text, 0));

  if (select count(*) from public.ai_calls
      where user_id = uid and finished_at is null and started_at > now() - site.stale_after) >= lim.running_ai_calls then
    raise exception 'cc_busy' using errcode = 'P0001';
  end if;
  if (select count(*) from public.ai_calls
      where user_id = uid and started_at > now() - interval '24 hours') >= lim.ai_calls_per_day then
    raise exception 'cc_daily_limit' using errcode = 'P0001';
  end if;
  if (select count(*) from public.ai_calls
      where started_at > now() - interval '24 hours') >= site.calls_per_day_total then
    raise exception 'cc_site_limit' using errcode = 'P0001';
  end if;

  insert into public.ai_calls (user_id, kind) values (uid, p_kind) returning id into new_id;
  return new_id;
end;
$$;

-- Server only: remembers the signed-in person's Stripe customer, made at
-- their first checkout. A customer already linked is never moved to
-- someone else, and a person's customer is never replaced.
create or replace function public.billing_link_customer(p_key text, p_customer text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
begin
  perform public.check_public_key(p_key);
  s := public.own_subscription();
  if s.stripe_customer_id is not null and s.stripe_customer_id <> p_customer then
    raise exception 'cc_customer_taken' using errcode = 'P0001';
  end if;
  update public.subscriptions set stripe_customer_id = p_customer, updated_at = now()
    where user_id = s.user_id;
end;
$$;

-- Server only: records what Stripe says about a customer's subscription.
-- The server always sends the latest state it read from Stripe, so the
-- order Stripe's messages arrive in doesn't matter. Returns false when no
-- account has this customer (a customer made outside the app).
create or replace function public.billing_apply(
  p_key text,
  p_customer text,
  p_subscription text,
  p_plan text,
  p_status text,
  p_interval text,
  p_period_end timestamptz,
  p_cancel_at_period_end boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.check_public_key(p_key);
  update public.subscriptions set
    plan = coalesce(p_plan, 'free'),
    status = coalesce(p_status, 'none'),
    stripe_subscription_id = p_subscription,
    billing_interval = p_interval,
    current_period_end = p_period_end,
    cancel_at_period_end = coalesce(p_cancel_at_period_end, false),
    updated_at = now()
  where stripe_customer_id = p_customer;
  return found;
end;
$$;

revoke all on function public.plan_rank(text) from public, anon, authenticated;
revoke all on function public.plan_from(public.subscriptions) from public, anon, authenticated;
revoke all on function public.own_subscription() from public, anon, authenticated;
revoke all on function public.my_plan() from public, anon;
revoke all on function public.start_shoot() from public, anon;
revoke all on function public.billing_link_customer(text, text) from public, anon;
revoke all on function public.billing_apply(text, text, text, text, text, text, timestamptz, boolean) from public, authenticated;
grant execute on function public.my_plan() to authenticated;
grant execute on function public.start_shoot() to authenticated;
grant execute on function public.billing_link_customer(text, text) to authenticated;
-- Stripe's messages arrive signed out, so the server calls this as anon,
-- proving itself with the key.
grant execute on function public.billing_apply(text, text, text, text, text, text, timestamptz, boolean) to anon;

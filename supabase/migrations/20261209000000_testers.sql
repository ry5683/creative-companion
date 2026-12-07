-- Tester accounts (docs/plans-and-billing.md, "Tester accounts").
--
-- A tester gets everything in Studio, with a much bigger allowance, so they
-- can test the whole app without running into a limit. Nothing to pay, and
-- the plan page says "Tester".
--
-- Make someone a tester, or stop, in the SQL editor (they must have signed
-- in once, or been added with `npm run accounts -- add <email>`):
--   select public.make_tester('person@studio.com');
--   select public.make_tester('person@studio.com', false);
-- Or from your computer: npm run accounts -- tester <email> (untester to stop).
--
-- The tester allowance is a row in plan_limits, changed like any other:
--   update public.plan_limits set ai_calls_per_day = 1000 where plan = 'tester';
-- The site-wide daily ceiling (ai_limits.calls_per_day_total) still applies
-- to everyone together, testers included.
--
-- Run after 20261207000000_plans.sql and 20261208000000_review_links.sql.
-- Safe to run more than once.

-- 1. The tester allowance.
alter table public.plan_limits drop constraint if exists plan_limits_plan_check;
alter table public.plan_limits add constraint plan_limits_plan_check
  check (plan in ('free', 'creator', 'studio', 'tester'));

insert into public.plan_limits (plan, shoots_per_month, ai_calls_per_day, running_ai_calls, client_voices) values
  ('tester', 1000, 600, 3, 50)
on conflict (plan) do nothing;

-- 2. "tester" can be given like a plan.
alter table public.subscriptions drop constraint if exists subscriptions_granted_plan_check;
alter table public.subscriptions add constraint subscriptions_granted_plan_check
  check (granted_plan in ('creator', 'studio', 'tester'));

-- 3. A tester is on Studio (every feature), with source 'tester'. Testing
-- wins over everything else, so a tester who also pays still sees "Tester".
create or replace function public.plan_from(s public.subscriptions, out plan text, out source text)
language plpgsql
stable
set search_path = ''
as $$
begin
  plan := 'free';
  source := 'free';
  if s.granted_plan = 'tester' then
    plan := 'studio';
    source := 'tester';
    return;
  end if;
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

-- The allowance a row gets: the tester row for testers, else their plan's.
create or replace function public.limits_for(s public.subscriptions)
returns public.plan_limits
language plpgsql
stable
set search_path = ''
as $$
declare
  lim public.plan_limits;
begin
  select * into strict lim from public.plan_limits
    where plan = case when s.granted_plan = 'tester' then 'tester' else (public.plan_from(s)).plan end;
  return lim;
end;
$$;

-- 4. The three functions that read an allowance now use limits_for().
-- Apart from that line they are as in *_plans.sql.
create or replace function public.my_plan()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions := public.own_subscription();
  p record := public.plan_from(s);
  lim public.plan_limits := public.limits_for(s);
  oldest timestamptz;
begin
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

create or replace function public.start_shoot()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions := public.own_subscription();
  lim public.plan_limits := public.limits_for(s);
begin
  perform pg_advisory_xact_lock(hashtextextended('shoot_starts:' || s.user_id::text, 0));
  if (select count(*) from public.shoot_starts
      where user_id = s.user_id and at > now() - interval '30 days') >= lim.shoots_per_month then
    raise exception 'cc_shoot_limit' using errcode = 'P0001';
  end if;
  insert into public.shoot_starts (user_id) values (s.user_id);
end;
$$;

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
  lim := public.limits_for(public.own_subscription());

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

-- 5. Owner only (SQL editor): make an account a tester, or stop.
-- Making someone a tester replaces any Creator or Studio gift they had.
-- Stopping clears the grant (on a non-tester it changes nothing), so they
-- fall back to what they pay for, their trial, or Free.
create or replace function public.make_tester(p_email text, p_on boolean default true)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  addr text := lower(trim(p_email));
  uid uuid;
begin
  select id into uid from auth.users where lower(email) = addr;
  if uid is null then
    raise exception 'No account for %. Add it first (npm run accounts -- add %), or have them sign in once.', addr, addr;
  end if;
  insert into public.subscriptions (user_id, granted_plan)
    values (uid, case when p_on then 'tester' end)
    on conflict (user_id) do update
      set granted_plan = case
            when p_on then 'tester'
            when subscriptions.granted_plan = 'tester' then null
            else subscriptions.granted_plan  -- not a tester: leave it as it is
          end,
          updated_at = now();
  return case when p_on then addr || ' is now a tester.' else addr || ' is no longer a tester.' end;
end;
$$;

revoke all on function public.limits_for(public.subscriptions) from public, anon, authenticated;
revoke all on function public.make_tester(text, boolean) from public, anon, authenticated;
-- These are redefined above; keep their grants as *_plans.sql set them.
revoke all on function public.plan_from(public.subscriptions) from public, anon, authenticated;
revoke all on function public.my_plan() from public, anon;
revoke all on function public.start_shoot() from public, anon;
grant execute on function public.my_plan() to authenticated;
grant execute on function public.start_shoot() to authenticated;

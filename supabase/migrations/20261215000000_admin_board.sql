-- The founder's admin board (docs/admin-board.md): who signed up, what plan
-- they're on, how much AI they used, how the app is used, and the feedback
-- inbox.
--
-- Who can read it: only an account listed in public.admins, and only through
-- the app's server (every function here also needs the server's key,
-- CC_DEMO_KEY, see *_public_site.sql). So a leaked server key alone shows
-- nothing, and neither does a signed-in account that isn't an admin.
--
-- Make your own account the admin once, in the SQL editor (sign in to the
-- app first, so the account exists):
--   select public.make_admin('you@example.com');
--
-- Privacy: nothing here returns anything anyone made. No shoots, photos,
-- drafts or post text: only counts, dates and plan details. Feedback is the
-- exception, because people write it to the founder on purpose.
--
-- Run after 20261209000000_testers.sql. Safe to run more than once.

-- 1. Admins ------------------------------------------------------------------

create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on table public.admins from public, anon, authenticated;

-- Owner only (SQL editor): make an account an admin, or stop.
create or replace function public.make_admin(p_email text, p_on boolean default true)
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
    raise exception 'No account for %. Sign in to the app with it once first.', addr;
  end if;
  if p_on then
    insert into public.admins (user_id) values (uid) on conflict do nothing;
    return addr || ' can open the admin board.';
  end if;
  delete from public.admins where user_id = uid;
  return addr || ' can no longer open the admin board.';
end;
$$;

-- True when the signed-in person is an admin.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()));
$$;

-- Every admin function starts with this: the server's key, and an admin's own session.
create or replace function public.require_admin(p_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.check_public_key(p_key);
  if not public.is_admin() then
    raise exception 'cc_not_admin' using errcode = '42501';
  end if;
end;
$$;

-- 2. Feedback ----------------------------------------------------------------

create table if not exists public.feedback (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete set null,
  -- So the founder can reply. Cleared when the account is deleted (*_security_fixes.sql).
  email text,
  -- The page it was sent from, without anything after "?" (lib/feedback.ts).
  page text not null check (length(page) <= 200),
  message text not null check (length(message) between 1 and 4000),
  created_at timestamptz not null default now(),
  -- Set when the founder marks it done.
  done_at timestamptz
);
create index if not exists feedback_created on public.feedback (created_at desc);
alter table public.feedback enable row level security;
revoke all on table public.feedback from public, anon, authenticated;

-- A signed-in person's note to the founder. At most 10 an hour.
create or replace function public.send_feedback(p_page text, p_message text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  new_id bigint;
begin
  if uid is null then
    raise exception 'sign_in_required' using errcode = '28000';
  end if;
  if (select count(*) from public.feedback where user_id = uid and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'cc_feedback_limit' using errcode = 'P0001';
  end if;
  insert into public.feedback (user_id, email, page, message)
    values (uid, (select email from auth.users where id = uid), left(coalesce(p_page, '(unknown page)'), 200), left(p_message, 4000))
    returning id into new_id;
  return new_id;
end;
$$;

-- The inbox: newest first. p_done = false for open notes, true for done ones.
create or replace function public.admin_feedback(p_key text, p_done boolean default false, p_limit integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin(p_key);
  return jsonb_build_object(
    'open', (select count(*) from public.feedback where done_at is null),
    'done', (select count(*) from public.feedback where done_at is not null),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'userId', f.user_id, 'email', coalesce(u.email, f.email), 'page', f.page,
        'message', f.message, 'createdAt', f.created_at, 'doneAt', f.done_at
      ) order by f.created_at desc)
      from (
        select * from public.feedback
        where (done_at is not null) = p_done
        order by created_at desc
        limit greatest(1, least(p_limit, 500))
      ) f
      left join auth.users u on u.id = f.user_id
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.admin_feedback_done(p_key text, p_id bigint, p_done boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin(p_key);
  update public.feedback set done_at = case when p_done then coalesce(done_at, now()) end where id = p_id;
end;
$$;

-- 3. People ------------------------------------------------------------------

-- One row per account: when they joined and were last seen, their plan and
-- why (paid, trial, free, tester, gift), and how much they used. Counts only.
create or replace function public.admin_people(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin(p_key);
  return coalesce((
    select jsonb_agg(row order by (row->>'createdAt') desc)
    from (
      select jsonb_build_object(
        'id', u.id,
        'email', u.email,
        'createdAt', u.created_at,
        'lastSignInAt', u.last_sign_in_at,
        'lastActiveDay', (select max(day) from public.app_events e where e.user_id = u.id and e.kind = 'active'),
        'signInMethods', coalesce((select jsonb_agg(distinct i.provider) from auth.identities i where i.user_id = u.id), '[]'::jsonb),
        'plan', (public.plan_from(s)).plan,
        'source', case when s.user_id is null then 'none' else (public.plan_from(s)).source end,
        'paidPlan', s.plan,
        'status', s.status,
        'interval', s.billing_interval,
        'periodEnd', s.current_period_end,
        'cancelAtPeriodEnd', s.cancel_at_period_end,
        'trialEndsAt', s.trial_ends_at,
        'grantedPlan', s.granted_plan,
        'stripeCustomerId', s.stripe_customer_id,
        'admin', exists (select 1 from public.admins a where a.user_id = u.id),
        'shoots30', (select count(*) from public.shoot_starts t where t.user_id = u.id and t.at > now() - interval '30 days'),
        'shootsTotal', (select count(*) from public.shoot_starts t where t.user_id = u.id),
        'approvals30', (select count(*) from public.app_events e where e.user_id = u.id and e.kind = 'approve' and e.at > now() - interval '30 days'),
        'feedback', (select count(*) from public.feedback f where f.user_id = u.id),
        'aiTotal', (select count(*) from public.ai_calls c where c.user_id = u.id),
        'aiToday', (select count(*) from public.ai_calls c where c.user_id = u.id and c.started_at > now() - interval '24 hours'),
        -- The last 30 days by kind, with tokens, so the server can price them (lib/admin/costs.ts).
        'ai30', coalesce((
          select jsonb_agg(jsonb_build_object('kind', kind, 'calls', calls, 'failed', failed, 'input', input, 'output', output))
          from (
            select kind, count(*)::integer as calls, (count(*) filter (where outcome = 'failed'))::integer as failed,
              coalesce(sum(input_tokens), 0)::bigint as input, coalesce(sum(output_tokens), 0)::bigint as output
            from public.ai_calls c where c.user_id = u.id and c.started_at > now() - interval '30 days'
            group by kind
          ) k
        ), '[]'::jsonb)
      ) as row
      from auth.users u
      left join public.subscriptions s on s.user_id = u.id
    ) rows
  ), '[]'::jsonb);
end;
$$;

-- 4. Usage -------------------------------------------------------------------

-- How the app is used over the last p_days days, as counts: AI requests by
-- day and kind (with tokens), shoots, sign-ups, the app's events, and the
-- path from invited to coming back (all time).
create or replace function public.admin_usage(p_key text, p_days integer default 28)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  since timestamptz := date_trunc('day', now()) - make_interval(days => greatest(1, least(p_days, 365)) - 1);
begin
  perform public.require_admin(p_key);
  return jsonb_build_object(
    'since', since::date,
    'ai', coalesce((
      select jsonb_agg(jsonb_build_object('day', day, 'kind', kind, 'calls', calls, 'failed', failed, 'people', people, 'input', input, 'output', output) order by day, kind)
      from (
        select started_at::date as day, kind, count(*)::integer as calls, (count(*) filter (where outcome = 'failed'))::integer as failed,
          count(distinct user_id)::integer as people,
          coalesce(sum(input_tokens), 0)::bigint as input, coalesce(sum(output_tokens), 0)::bigint as output
        from public.ai_calls where started_at >= since group by 1, 2
      ) a
    ), '[]'::jsonb),
    -- How many different people used each kind over the whole period.
    'aiPeople', coalesce((
      select jsonb_object_agg(kind, n) from (
        select kind, count(distinct user_id)::integer as n from public.ai_calls where started_at >= since group by kind
      ) k
    ), '{}'::jsonb),
    'shootPeople', (select count(distinct user_id) from public.shoot_starts where at >= since),
    'shoots', coalesce((
      select jsonb_agg(jsonb_build_object('day', day, 'shoots', n, 'people', people) order by day)
      from (select at::date as day, count(*)::integer as n, count(distinct user_id)::integer as people
            from public.shoot_starts where at >= since group by 1) s
    ), '[]'::jsonb),
    'signups', coalesce((
      select jsonb_agg(jsonb_build_object('day', day, 'accounts', n) order by day)
      from (select created_at::date as day, count(*)::integer as n from auth.users where created_at >= since group by 1) s
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('kind', kind, 'events', events, 'people', people) order by kind)
      from (select kind, count(*)::integer as events, count(distinct user_id)::integer as people
            from public.app_events where at >= since group by kind) e
    ), '[]'::jsonb),
    'activeDays', coalesce((
      select jsonb_agg(jsonb_build_object('day', day, 'people', n) order by day)
      from (select day, count(*)::integer as n from public.app_events where kind = 'active' and day >= since::date group by day) d
    ), '[]'::jsonb),
    'funnel', jsonb_build_object(
      'accounts', (select count(*) from auth.users),
      'signedIn', (select count(*) from auth.users where last_sign_in_at is not null),
      'madeShoot', (select count(distinct user_id) from public.shoot_starts),
      'approved', (select count(distinct user_id) from public.app_events where kind = 'approve'),
      -- Active in at least two different weeks.
      'cameBack', (select count(*) from (
        select user_id from public.app_events where kind = 'active'
        group by user_id having count(distinct date_trunc('week', day)) >= 2) r)
    ),
    'active', jsonb_build_object(
      'today', (select count(distinct user_id) from public.app_events where kind = 'active' and day = current_date),
      'week', (select count(distinct user_id) from public.app_events where kind = 'active' and day > current_date - 7),
      'month', (select count(distinct user_id) from public.app_events where kind = 'active' and day > current_date - 30)
    ),
    'siteLimit', (select calls_per_day_total from public.ai_limits where id),
    'siteUsedToday', (select count(*) from public.ai_calls where started_at > now() - interval '24 hours')
  );
end;
$$;

-- 5. Who may call what -------------------------------------------------------

revoke all on function public.make_admin(text, boolean) from public, anon, authenticated;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.require_admin(text) from public, anon, authenticated;
revoke all on function public.send_feedback(text, text) from public, anon;
revoke all on function public.admin_feedback(text, boolean, integer) from public, anon;
revoke all on function public.admin_feedback_done(text, bigint, boolean) from public, anon;
revoke all on function public.admin_people(text) from public, anon;
revoke all on function public.admin_usage(text, integer) from public, anon;
-- Called with the person's own session (signed in), never signed out.
grant execute on function public.is_admin() to authenticated;
grant execute on function public.send_feedback(text, text) to authenticated;
grant execute on function public.admin_feedback(text, boolean, integer) to authenticated;
grant execute on function public.admin_feedback_done(text, bigint, boolean) to authenticated;
grant execute on function public.admin_people(text) to authenticated;
grant execute on function public.admin_usage(text, integer) to authenticated;

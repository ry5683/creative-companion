-- The founder's funnel and retention numbers (Phase 4 of
-- docs/plans/personalization.md), measured without cookies or trackers.
--
-- What is kept, and what never is:
-- - Visitors to the public site: for each day, how many different visitors
--   saw the landing page, ran the demo and asked for early access. A visitor
--   is the same daily code as the demo's limits (lib/publicLimits.ts). Those
--   codes are thrown away after two days; only the daily counts stay.
-- - Signed-in people: an event name, the day and time, the account it
--   belongs to and at most one number (a rating, a version, a count of
--   seconds). Never any writing, photo, email address or IP address. They
--   are deleted with the account.
-- - Requests with Do Not Track or Global Privacy Control are not counted at
--   all (lib/analytics.ts).
--
-- Every function here refuses anyone without the server's key (the same
-- CC_DEMO_KEY as 20261206000000_public_site.sql), except
-- record_app_event, which signed-in people call with their own session and
-- which only ever records for that session's own account.
--
-- Safe to run more than once.

-- Public site: today's and yesterday's visitors, one row per kind and visitor.
create table if not exists public.site_visits (
  day date not null default current_date,
  kind text not null check (kind in ('view', 'demo', 'early')),
  visitor text not null check (visitor ~ '^[a-f0-9]{32}$'),
  primary key (day, kind, visitor)
);
alter table public.site_visits enable row level security;
revoke all on table public.site_visits from public, anon, authenticated;

-- Public site: the counts that stay.
create table if not exists public.site_daily (
  day date not null,
  kind text not null check (kind in ('view', 'demo', 'early')),
  visitors integer not null check (visitors >= 0),
  primary key (day, kind)
);
alter table public.site_daily enable row level security;
revoke all on table public.site_daily from public, anon, authenticated;

create or replace function public.record_site_visit(p_key text, p_visitor text, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.check_public_key(p_key);
  insert into public.site_visits (kind, visitor) values (p_kind, p_visitor) on conflict do nothing;
  -- Days before yesterday are complete: keep their counts, forget the visitors.
  if exists (select 1 from public.site_visits where day < current_date - 1) then
    perform pg_advisory_xact_lock(hashtextextended('site_visits:rollup', 0));
    insert into public.site_daily (day, kind, visitors)
      select day, kind, count(*) from public.site_visits where day < current_date - 1 group by day, kind
      on conflict (day, kind) do update set visitors = public.site_daily.visitors + excluded.visitors;
    delete from public.site_visits where day < current_date - 1;
  end if;
end;
$$;

-- Signed-in people's events.
create table if not exists public.app_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('active', 'qs_open', 'qs_sample', 'qs_finish', 'qs_skip', 'approve', 'approve_unedited', 'revise')),
  day date not null default current_date,
  at timestamptz not null default now(),
  value integer check (value between 0 and 100000)
);
-- "Active" counts once a day per person.
create unique index if not exists app_events_active_once on public.app_events (user_id, day) where kind = 'active';
create index if not exists app_events_kind_day on public.app_events (kind, day);
alter table public.app_events enable row level security;
revoke all on table public.app_events from public, anon, authenticated;

create or replace function public.record_app_event(p_kind text, p_value integer default null)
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
  -- A page stuck in a loop can't fill the table: past 500 events in a day, more are dropped.
  if (select count(*) from public.app_events where user_id = uid and day = current_date) >= 500 then
    return;
  end if;
  insert into public.app_events (user_id, kind, value) values (uid, p_kind, p_value) on conflict do nothing;
end;
$$;

-- Everything the founder's page shows, for the last p_days days, as one
-- JSON object of counts. No row in it names or identifies anyone.
create or replace function public.funnel_report(p_key text, p_days integer default 28)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  since date := current_date - greatest(1, least(p_days, 365)) + 1;
begin
  perform public.check_public_key(p_key);
  return jsonb_build_object(
    'since', since,
    'site', coalesce((
      select jsonb_agg(jsonb_build_object('day', day, 'kind', kind, 'visitors', visitors) order by day, kind)
      from (
        select day, kind, visitors from public.site_daily where day >= since
        union all
        select day, kind, count(*)::integer from public.site_visits where day >= since group by day, kind
      ) s
    ), '[]'::jsonb),
    'app', coalesce((
      select jsonb_agg(jsonb_build_object('day', day, 'kind', kind, 'people', people, 'events', events, 'total', total, 'ones', ones) order by day, kind)
      from (
        select day, kind, count(distinct user_id)::integer as people, count(*)::integer as events, coalesce(sum(value), 0)::bigint as total,
          -- For approvals: how many were of the first version.
          (count(*) filter (where value = 1))::integer as ones
        from public.app_events where day >= since group by day, kind
      ) a
    ), '[]'::jsonb),
    -- Seconds from opening the quick start to the first sample, per person: the median needs every value.
    'firstSampleSeconds', coalesce((
      select jsonb_agg(value order by value) from public.app_events
      where kind = 'qs_sample' and day >= since and value is not null
    ), '[]'::jsonb),
    -- Ratings 1 to 5, as counts.
    'ratings', coalesce((
      select jsonb_object_agg(value, n) from (
        select value, count(*)::integer as n from public.app_events
        where kind = 'qs_finish' and day >= since and value between 1 and 5 group by value
      ) r
    ), '{}'::jsonb),
    -- Weekly returning people: active this week and also the week before.
    'weeks', coalesce((
      select jsonb_agg(jsonb_build_object('week', week, 'active', active, 'returning', came_back) order by week)
      from (
        select w.week,
          count(distinct w.user_id)::integer as active,
          count(distinct w.user_id) filter (where exists (
            select 1 from public.app_events p
            where p.user_id = w.user_id and p.kind = 'active'
              and date_trunc('week', p.day)::date = w.week - 7
          ))::integer as came_back
        from (
          select user_id, date_trunc('week', day)::date as week from public.app_events
          where kind = 'active' and day >= since
        ) w
        group by w.week
      ) x
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.record_site_visit(text, text, text) from public;
revoke all on function public.record_app_event(text, integer) from public, anon;
revoke all on function public.funnel_report(text, integer) from public;
grant execute on function public.record_site_visit(text, text, text) to anon, authenticated;
grant execute on function public.record_app_event(text, integer) to authenticated;
grant execute on function public.funnel_report(text, integer) to anon, authenticated;

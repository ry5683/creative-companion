-- AI usage limits for the hosted version (B4).
--
-- Every paid AI call (drafting, revising, questions, brand voice,
-- transcription) is recorded in ai_calls before it starts. Users can read
-- their own rows but never write them: the only way in is start_ai_call(),
-- which checks the limits under a per-user lock, so parallel requests cannot
-- slip past them, and finish_ai_call(), which only closes a call.
--
-- Calls that fail still count. A refund would have to be callable by the
-- user, who could then refund their own successful calls.
--
-- The limits live in ai_limits, which only the database owner can change
-- (SQL editor), e.g.:
--   update public.ai_limits set calls_per_user_per_day = 60;

create table public.ai_limits (
  id boolean primary key default true check (id),
  -- Per user, over any rolling 24 hours.
  calls_per_user_per_day integer not null check (calls_per_user_per_day >= 0),
  -- Across all users, over any rolling 24 hours: a ceiling on total spend.
  calls_per_day_total integer not null check (calls_per_day_total >= 0),
  -- Calls one user may have running at once.
  running_per_user integer not null check (running_per_user >= 1),
  -- A call still unfinished after this long (a crashed server) stops
  -- blocking the next one. It still counts toward the daily limits.
  stale_after interval not null
);

insert into public.ai_limits (calls_per_user_per_day, calls_per_day_total, running_per_user, stale_after)
values (40, 400, 1, interval '5 minutes');

alter table public.ai_limits enable row level security;
revoke all on table public.ai_limits from public, anon, authenticated;

create table public.ai_calls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind ~ '^[a-z]{1,20}$'),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  outcome text check (outcome in ('ok', 'failed')),
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0)
);

create index ai_calls_user_started on public.ai_calls (user_id, started_at desc);
create index ai_calls_started on public.ai_calls (started_at);

alter table public.ai_calls enable row level security;
revoke all on table public.ai_calls from public, anon, authenticated;
grant select on table public.ai_calls to authenticated;

create policy "Users see their own AI calls"
  on public.ai_calls for select to authenticated
  using ((select auth.uid()) = user_id);

-- Starts a call for the signed-in user, or refuses with one of:
--   cc_busy         another call of theirs is still running
--   cc_daily_limit  they have used their allowance for the last 24 hours
--   cc_site_limit   the whole site has
create function public.start_ai_call(p_kind text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  lim public.ai_limits;
  new_id uuid;
begin
  if uid is null then
    raise exception 'sign_in_required' using errcode = '28000';
  end if;
  select * into strict lim from public.ai_limits where id;

  -- One user's checks and insert happen one request at a time.
  perform pg_advisory_xact_lock(hashtextextended('ai_calls:' || uid::text, 0));

  if (select count(*) from public.ai_calls
      where user_id = uid and finished_at is null and started_at > now() - lim.stale_after) >= lim.running_per_user then
    raise exception 'cc_busy' using errcode = 'P0001';
  end if;
  if (select count(*) from public.ai_calls
      where user_id = uid and started_at > now() - interval '24 hours') >= lim.calls_per_user_per_day then
    raise exception 'cc_daily_limit' using errcode = 'P0001';
  end if;
  if (select count(*) from public.ai_calls
      where started_at > now() - interval '24 hours') >= lim.calls_per_day_total then
    raise exception 'cc_site_limit' using errcode = 'P0001';
  end if;

  insert into public.ai_calls (user_id, kind) values (uid, p_kind) returning id into new_id;
  return new_id;
end;
$$;

-- Closes one of the signed-in user's own running calls. It cannot reopen,
-- delete or refund anything.
create function public.finish_ai_call(p_id uuid, p_outcome text, p_input_tokens integer default null, p_output_tokens integer default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.ai_calls
  set finished_at = now(),
      outcome = case when p_outcome = 'ok' then 'ok' else 'failed' end,
      input_tokens = greatest(p_input_tokens, 0),
      output_tokens = greatest(p_output_tokens, 0)
  where id = p_id and user_id = (select auth.uid()) and finished_at is null;
end;
$$;

revoke all on function public.start_ai_call(text) from public, anon;
revoke all on function public.finish_ai_call(uuid, text, integer, integer) from public, anon;
grant execute on function public.start_ai_call(text) to authenticated;
grant execute on function public.finish_ai_call(uuid, text, integer, integer) to authenticated;

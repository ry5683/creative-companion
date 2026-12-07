-- Learning from results (Studio): how each published post did, read back
-- from the platform a day after it went out and again after a week.
-- Needs 20261210000000_publishing.sql (scheduled_posts, social_accounts)
-- and the server key check from 20261206000000_public_site.sql.

create index if not exists scheduled_posts_results_due
  on public.scheduled_posts (published_at)
  where status = 'published' and external_id is not null;

-- Server only: claims up to p_limit published posts whose results are due,
-- for people still on Studio, with their account (sealed). Marks them read
-- now (results_at), so a platform that doesn't answer is simply tried again
-- at the next reading (a week after posting), never in a loop.
--   first reading: a day after posting
--   last reading:  a week after posting
create or replace function public.claim_results_due(p_key text, p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  out jsonb := '[]'::jsonb;
  p public.scheduled_posts;
  a public.social_accounts;
begin
  perform public.check_public_key(p_key);
  for p in
    update public.scheduled_posts sp
      set results_at = now()
      where sp.id in (
        select sp2.id from public.scheduled_posts sp2
        join public.subscriptions s on s.user_id = sp2.user_id
        where sp2.status = 'published'
          and sp2.external_id is not null
          and sp2.published_at > now() - interval '30 days'
          and (
            (sp2.results_at is null and sp2.published_at <= now() - interval '1 day')
            or (sp2.results_at < sp2.published_at + interval '7 days' and sp2.published_at <= now() - interval '7 days')
          )
          and (public.plan_from(s)).plan = 'studio'
        order by sp2.published_at
        limit greatest(1, least(coalesce(p_limit, 10), 25))
        for update of sp2 skip locked
      )
      returning sp.*
  loop
    select * into a from public.social_accounts where user_id = p.user_id and platform = p.platform;
    out := out || jsonb_build_array(jsonb_build_object(
      'post', to_jsonb(p),
      'account', case when a.user_id is null then null else to_jsonb(a) end,
      'studio', true
    ));
  end loop;
  return out;
end;
$$;

-- Server only: saves what a platform said about one post.
create or replace function public.save_post_results(p_key text, p_id uuid, p_results jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.check_public_key(p_key);
  if jsonb_typeof(p_results) <> 'object' or pg_column_size(p_results) > 4096 then
    raise exception 'cc_bad_results' using errcode = 'P0001';
  end if;
  update public.scheduled_posts set results = p_results, results_at = now(), updated_at = now()
    where id = p_id and status = 'published';
end;
$$;

revoke all on function public.claim_results_due(text, integer) from public;
revoke all on function public.save_post_results(text, uuid, jsonb) from public;
grant execute on function public.claim_results_due(text, integer) to anon, authenticated;
grant execute on function public.save_post_results(text, uuid, jsonb) to anon, authenticated;

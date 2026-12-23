-- Two security fixes: forget a deleted person's email, and close functions
-- signed-out visitors have no use for.
--
-- 1. Deleted people ----------------------------------------------------------
--
-- Every table that holds a person's work is emptied by its link to
-- auth.users (on delete cascade). Three tables kept the email itself, so it
-- outlived the account: feedback notes (public.feedback), the early-access
-- list (public.waitlist) and requests to join (public.access_requests).
-- This trigger clears those too. The feedback itself stays, with no name on
-- it: the admin board then shows "Account deleted".
--
-- The security log (public.audit_log, *_audit.sql) still says which account
-- was removed, so the founder can spot a deletion nobody asked for.
--
-- Run it once in the Supabase SQL editor. Safe to run again.
-- Checked by tests/supabase-rls.test.ts, "forgets a deleted person's email".

create or replace function public.forget_deleted_person()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Each on its own, and never stopping the deletion: by now the app has
  -- already removed the person's photos (src/lib/accountDeletion.ts), so a
  -- failure here (such as a table whose migration wasn't run) must not leave
  -- half an account. It shows as a warning in Supabase's Postgres logs.
  begin
    update public.feedback set email = null where user_id = old.id;
  exception when others then
    raise warning 'forget_deleted_person, feedback: %', sqlerrm;
  end;
  begin
    delete from public.waitlist where email = lower(old.email);
  exception when others then
    raise warning 'forget_deleted_person, waitlist: %', sqlerrm;
  end;
  begin
    delete from public.access_requests where email = lower(old.email);
  exception when others then
    raise warning 'forget_deleted_person, access_requests: %', sqlerrm;
  end;
  return old;
end;
$$;

revoke all on function public.forget_deleted_person() from public, anon, authenticated;

-- Before the delete, while feedback.user_id still says whose notes they are.
drop trigger if exists forget_deleted_person on auth.users;
create trigger forget_deleted_person before delete on auth.users
  for each row execute function public.forget_deleted_person();

-- Notes from accounts deleted before this existed: no account, but still an email.
update public.feedback set email = null where user_id is null and email is not null;

-- 2. Signed-out visitors -------------------------------------------------------
--
-- Supabase lets everyone call a new function unless it is closed to "anon" by
-- name. These were closed only to "public", so a visitor could call them.
-- They check for a signed-in person themselves, so nothing leaked; now they
-- can't be reached at all. Checked by tests/supabase-rls.test.ts, "gives a
-- signed-out caller no table".
do $$
declare fn regprocedure;
begin
  for fn in
    select oid::regprocedure from pg_proc
    where pronamespace = 'public'::regnamespace and proname in (
      'approve_scheduled_post', 'cancel_project_posts', 'cancel_scheduled_post', 'create_review_link',
      'edit_scheduled_post', 'mark_posted_by_hand', 'move_scheduled_post', 'remove_push_subscription',
      'remove_social_account', 'revoke_review_links', 'save_push_subscription', 'save_social_account',
      'save_social_tokens', 'schedule_posts')
  loop
    execute format('revoke all on function %s from public, anon', fn);
  end loop;
end;
$$;

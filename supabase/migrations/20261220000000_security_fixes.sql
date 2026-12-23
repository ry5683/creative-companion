-- When someone's account is deleted, forget their email address everywhere.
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
  update public.feedback set email = null where user_id = old.id;
  delete from public.waitlist where email = lower(old.email);
  delete from public.access_requests where email = lower(old.email);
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

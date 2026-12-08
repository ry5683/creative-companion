-- Pinterest and Google Business Profile as places to post (lib/platforms.ts).
-- Connected accounts and the calendar may now hold them too.
--
-- Safe to run more than once.

alter table public.social_accounts drop constraint if exists social_accounts_platform_check;
alter table public.social_accounts add constraint social_accounts_platform_check
  check (platform in ('instagram', 'facebook', 'x', 'threads', 'linkedin', 'bluesky', 'pinterest', 'google'));

alter table public.scheduled_posts drop constraint if exists scheduled_posts_platform_check;
alter table public.scheduled_posts add constraint scheduled_posts_platform_check
  check (platform in ('instagram', 'facebook', 'x', 'threads', 'linkedin', 'bluesky', 'pinterest', 'google', 'tiktok', 'blog'));

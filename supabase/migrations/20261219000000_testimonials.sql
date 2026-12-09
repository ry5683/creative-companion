-- Kind words from clients (lib/testimonials.ts). After approving every
-- post on a review link, the client can leave a few words about working
-- with the photographer. They are kept with the link's answers: post
-- 'words', with verdict 'share' (the client said they may be quoted in
-- posts and on the website) or 'private' (for the photographer only).
-- The words go in `comment`, which already holds up to 1000 characters,
-- and count toward the link's 60 answers.
--
-- Safe to run more than once.

alter table public.review_answers drop constraint if exists review_answers_post_check;
alter table public.review_answers add constraint review_answers_post_check
  check (post in ('post', 'blog', 'tiktok', 'words'));

alter table public.review_answers drop constraint if exists review_answers_verdict_check;
alter table public.review_answers add constraint review_answers_verdict_check
  check (verdict in ('approve', 'changes', 'share', 'private'));

-- Tells the app this migration has been run, so it can show kind words
-- (lib/readinessServer.ts). It only answers "true": nothing is read.
create or replace function public.cc_ready_testimonials()
returns boolean
language sql
immutable
set search_path = ''
as $$ select true $$;

grant execute on function public.cc_ready_testimonials() to anon, authenticated;

-- Hosted storage for Creative Companion (B2).
--
-- One table of JSON documents and one private bucket of photos. Every row
-- and every file belongs to exactly one user, and row-level security lets a
-- signed-in user reach only their own. Nothing is reachable without signing
-- in: the anon role has no grants and no policies.
--
-- The app talks to both with the signed-in user's own token (never the
-- secret key), so these policies are what keep users apart, not app code
-- alone.
--
-- Document keys mirror the local data folder (see src/lib/storage.ts):
--   projects/<id>.json, creators.json, creators/<id>/voice.json,
--   creators/<id>/learning.json, studio.json, settings.json
-- Photo paths are <user id>/uploads/<project id>/<file>.

-- Documents ---------------------------------------------------------------

create table public.documents (
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, key),
  -- Same rule as assertKey() in the app: path segments of safe characters,
  -- never "." or "..".
  constraint documents_key_format check (
    length(key) <= 300
    and key ~ '^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$'
    and key !~ '(^|/)\.\.?(/|$)'
  ),
  -- A project with long notes and transcripts is tens of kilobytes. The cap
  -- stops anyone using a direct API call to store bulk data.
  constraint documents_value_size check (pg_column_size(value) <= 1048576)
);

comment on table public.documents is
  'One JSON document per key per user: projects, creators, brand voice, learning, settings.';

alter table public.documents enable row level security;

revoke all on table public.documents from public, anon, authenticated;
grant select, insert, update, delete on table public.documents to authenticated;

create policy "Users read their own documents"
  on public.documents for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users add their own documents"
  on public.documents for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users change their own documents"
  on public.documents for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users delete their own documents"
  on public.documents for delete to authenticated
  using ((select auth.uid()) = user_id);

create function public.documents_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger documents_touch_updated_at
  before update on public.documents
  for each row execute function public.documents_touch_updated_at();

-- Photos ------------------------------------------------------------------

-- Private: no public URLs. 5 MB matches MAX_PHOTO_BYTES; the browser
-- re-encodes uploads as JPEG, and PNG/WebP are accepted as before.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

create policy "Users read their own photos"
  on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Users add their own photos"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Users change their own photos"
  on storage.objects for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Users delete their own photos"
  on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

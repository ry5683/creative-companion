-- Originals and account settings.
--
-- 1. The photos bucket keeps full-quality originals beside the small working
--    copies: iPhone HEIC/HEIF, DNG RAW and phone video as well as JPEG, PNG
--    and WebP. Originals go from the browser straight to storage (a signed
--    upload link made with the user's own token), so Vercel's 4.5 MB request
--    cap no longer applies. The bucket sets no size of its own: the project's
--    upload limit (Storage -> Settings) decides, so moving to a bigger plan
--    needs no new SQL.
-- 2. Settings, your profile photo and website captures move from the browser
--    into the account. Settings are a JSON document in public.documents
--    (prefs.json, site-capture.json); capture images live in the photos
--    bucket at <user id>/uploads/site/. Both already belong to their user
--    under the existing row-level security, so neither needs a new policy.
-- 3. The post kits bucket (20261127000000_post_kits.sql) is created here too
--    if it was never applied, so this file brings any project up to date.
--
-- Safe to run more than once.

update storage.buckets
set file_size_limit = null,
    allowed_mime_types = array[
      'image/jpeg', 'image/png', 'image/webp',
      'image/heic', 'image/heif',
      'image/x-adobe-dng', 'image/dng',
      'video/quicktime', 'video/mp4'
    ]
where id = 'photos';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kits', 'kits', false, 65536, array['application/json'])
on conflict (id) do nothing;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'Users read their own kits') then
    create policy "Users read their own kits"
      on storage.objects for select to authenticated
      using (bucket_id = 'kits' and (storage.foldername(name))[1] = (select auth.uid())::text);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'Users add their own kits') then
    create policy "Users add their own kits"
      on storage.objects for insert to authenticated
      with check (bucket_id = 'kits' and (storage.foldername(name))[1] = (select auth.uid())::text);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'Users change their own kits') then
    create policy "Users change their own kits"
      on storage.objects for update to authenticated
      using (bucket_id = 'kits' and (storage.foldername(name))[1] = (select auth.uid())::text)
      with check (bucket_id = 'kits' and (storage.foldername(name))[1] = (select auth.uid())::text);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'Users delete their own kits') then
    create policy "Users delete their own kits"
      on storage.objects for delete to authenticated
      using (bucket_id = 'kits' and (storage.foldername(name))[1] = (select auth.uid())::text);
  end if;
end
$$;

-- What it should look like afterwards:
--   select id, file_size_limit, allowed_mime_types from storage.buckets;
-- photos: no size of its own and the nine types above; kits: 65536, JSON.

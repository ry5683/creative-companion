-- Post kits: the phone hand-off for a social post.
--
-- A kit is a small JSON file (the shoot name, the caption, the chosen
-- platforms and expiring links to the post's photos), one per shoot, at
-- <user id>/<project id>.json. The signed-in computer writes it with the
-- user's own access token and makes a signed link to it that stops
-- working after 48 hours; the QR code carries that link, so a phone can
-- open the kit without signing in. Nothing here is public: without a
-- signed link, only the owner can read their kits.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kits', 'kits', false, 65536, array['application/json']);

create policy "Users read their own kits"
  on storage.objects for select to authenticated
  using (bucket_id = 'kits' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Users add their own kits"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'kits' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Users change their own kits"
  on storage.objects for update to authenticated
  using (bucket_id = 'kits' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'kits' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Users delete their own kits"
  on storage.objects for delete to authenticated
  using (bucket_id = 'kits' and (storage.foldername(name))[1] = (select auth.uid())::text);

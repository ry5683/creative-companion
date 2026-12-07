-- Every video type the app keeps as an original.
--
-- Video uploads (Dec 7) accept far more than iPhone MOV and MP4: M4V, WebM,
-- MKV, AVI, MTS, MXF, 3GP, WMV, FLV, MPEG, OGV and DV. The photos bucket only
-- allowed MOV and MP4 (20261205000000_originals_and_account.sql), so any
-- other video's original was refused by storage on the hosted app. This list
-- matches ORIGINAL_TYPES in src/lib/uploads.ts: change both together.
--
-- Safe to run more than once.

update storage.buckets
set allowed_mime_types = array[
      'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/x-adobe-dng', 'image/dng', 'video/quicktime', 'video/mp4', 'video/x-m4v', 'video/webm', 'video/x-matroska', 'video/x-msvideo', 'video/avi', 'video/mp2t', 'application/mxf', 'video/mxf', 'video/3gpp', 'video/3gpp2', 'video/x-ms-wmv', 'video/x-flv', 'video/mpeg', 'video/ogg', 'video/x-dv', 'video/hevc'
    ]
where id = 'photos';

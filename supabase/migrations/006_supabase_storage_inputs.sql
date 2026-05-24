insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'creative-inputs',
  'creative-inputs',
  false,
  5368709120,
  array['video/mp4', 'video/quicktime', 'video/x-msvideo', 'video/x-matroska']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

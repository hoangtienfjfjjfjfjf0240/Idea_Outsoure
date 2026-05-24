alter table videos
  add column if not exists manual_status text default 'pending',
  add column if not exists review_comment text,
  add column if not exists drive_view_link text,
  add column if not exists drive_preview_link text,
  add column if not exists thumbnail_url text;

create index if not exists videos_manual_status_idx on videos(manual_status);

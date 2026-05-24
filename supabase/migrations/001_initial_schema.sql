create extension if not exists pgcrypto;

create table if not exists drive_folders (
  id uuid primary key default gen_random_uuid(),
  drive_folder_id text not null,
  name text,
  path text,
  status text default 'imported',
  created_at timestamptz default now()
);

create unique index if not exists drive_folders_drive_folder_id_key
  on drive_folders (drive_folder_id);

create table if not exists videos (
  id uuid primary key default gen_random_uuid(),
  folder_id uuid references drive_folders(id) on delete cascade,
  drive_file_id text not null,
  name text not null,
  mime_type text,
  size_bytes bigint,
  duration_sec numeric,
  width int,
  height int,
  fps numeric,
  codec text,
  has_audio boolean,
  scan_status text default 'not_scanned',
  approval_status text default 'pending',
  last_scan_job_id uuid,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create unique index if not exists videos_folder_drive_file_key
  on videos (folder_id, drive_file_id);

create table if not exists checklist_rules (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  rule_type text not null,
  config_json jsonb not null default '{}',
  enabled boolean default true,
  created_at timestamptz default now()
);

create unique index if not exists checklist_rules_name_key
  on checklist_rules (name);

create table if not exists scan_results (
  id uuid primary key default gen_random_uuid(),
  video_id uuid references videos(id) on delete cascade,
  job_id uuid,
  rule_name text not null,
  passed boolean not null,
  value text,
  reason text,
  created_at timestamptz default now()
);

create table if not exists jobs (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('scan', 'resize')),
  status text default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'cancelled')),
  progress int default 0,
  total_items int default 0,
  processed_items int default 0,
  current_video_id uuid,
  error_message text,
  params_json jsonb not null default '{}',
  created_at timestamptz default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create table if not exists job_items (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references jobs(id) on delete cascade,
  video_id uuid references videos(id) on delete cascade,
  status text default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'cancelled')),
  progress int default 0,
  error_message text,
  created_at timestamptz default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create table if not exists resize_outputs (
  id uuid primary key default gen_random_uuid(),
  video_id uuid references videos(id) on delete cascade,
  job_id uuid references jobs(id) on delete cascade,
  preset text not null,
  width int not null,
  height int not null,
  output_drive_file_id text,
  output_name text,
  created_at timestamptz default now()
);

create index if not exists videos_folder_id_idx on videos(folder_id);
create index if not exists videos_scan_approval_idx on videos(scan_status, approval_status);
create index if not exists scan_results_video_id_idx on scan_results(video_id);
create index if not exists job_items_job_id_idx on job_items(job_id);
create index if not exists resize_outputs_job_id_idx on resize_outputs(job_id);
create index if not exists jobs_status_type_idx on jobs(status, type, created_at);

create or replace function touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists videos_touch_updated_at on videos;
create trigger videos_touch_updated_at
before update on videos
for each row execute function touch_updated_at();

create or replace function claim_next_job(worker_types text[])
returns setof jobs
language plpgsql
security definer
as $$
begin
  return query
  with next_job as (
    select id
    from jobs
    where status = 'queued'
      and type = any(worker_types)
    order by created_at
    for update skip locked
    limit 1
  )
  update jobs j
  set status = 'running',
      started_at = coalesce(j.started_at, now()),
      error_message = null
  from next_job
  where j.id = next_job.id
  returning j.*;
end;
$$;

insert into checklist_rules (name, rule_type, config_json, enabled)
values
  ('Video file can be read', 'readable', '{}', true),
  ('Duration range', 'duration_range', '{"min": 1, "max": 300}', true),
  ('Minimum resolution', 'min_resolution', '{"min_width": 720, "min_height": 720}', true),
  ('Allowed aspect ratio', 'aspect_ratio', '{"allowed": ["9:16", "16:9", "1:1", "4:5"]}', true),
  ('FPS range', 'fps_range', '{"min": 23, "max": 60}', true),
  ('Has audio', 'has_audio', '{"required": true}', true),
  ('Allowed codec', 'codec_allowed', '{"allowed": ["h264", "hevc", "mpeg4"]}', true),
  ('Maximum file size', 'file_size_max', '{"max_bytes": 536870912}', true),
  ('Filename pattern', 'filename_pattern', '{"pattern": ""}', false)
on conflict (name) do nothing;

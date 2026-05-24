create table if not exists app_projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null,
  drive_input_folder_id text,
  drive_output_folder_id text,
  status text default 'active',
  created_at timestamptz default now()
);

create unique index if not exists app_projects_slug_key
  on app_projects (slug);

alter table drive_folders
  add column if not exists project_id uuid references app_projects(id) on delete set null,
  add column if not exists source_type text default 'drive',
  add column if not exists local_path text,
  add column if not exists period_date date default current_date,
  add column if not exists period_week text;

alter table videos
  add column if not exists source_type text default 'drive',
  add column if not exists local_path text;

alter table resize_outputs
  add column if not exists output_url text,
  add column if not exists destination text default 'drive';

create index if not exists drive_folders_project_period_idx
  on drive_folders(project_id, period_date, period_week);

insert into app_projects (name, slug)
values
  ('ChatIAA', 'chatiaa'),
  ('Clean IOS', 'clean-ios'),
  ('QR Code', 'qr-code'),
  ('Android iNotebook', 'android-inotebook'),
  ('AI Chat IOS', 'ai-chat-ios'),
  ('iDrama', 'idrama'),
  ('iOS Remote Roku', 'ios-remote-roku'),
  ('iOS SleepTracker', 'ios-sleeptracker'),
  ('iOS Heart Rate', 'ios-heart-rate'),
  ('Health Yoga Master iOS', 'health-yoga-master-ios'),
  ('Android Chat AI IAP', 'android-chat-ai-iap')
on conflict (slug) do nothing;

insert into checklist_rules (name, rule_type, config_json, enabled)
values (
  'Gemini content checklist',
  'gemini_video_check',
  '{
    "prompt": "Review this ad video for app-store advertising quality. Return JSON only with keys passed, reason, value. Pass if the video is safe, visually coherent, not black/frozen, and has no obvious policy-risk content.",
    "model": "gemini-2.5-flash",
    "max_wait_seconds": 300
  }',
  false
)
on conflict (name) do nothing;

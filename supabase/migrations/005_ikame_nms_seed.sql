alter table app_projects
  add column if not exists display_order int default 100,
  add column if not exists subtitle text,
  add column if not exists theme_color text default '#6f5cff',
  add column if not exists nms_path text,
  add column if not exists unc_path text,
  add column if not exists baseline_total int default 0,
  add column if not exists baseline_done int default 0,
  add column if not exists baseline_failed int default 0,
  add column if not exists baseline_created_date date;

alter table resize_outputs
  add column if not exists nms_object_key text,
  add column if not exists nms_response jsonb;

insert into app_projects (
  name,
  slug,
  subtitle,
  theme_color,
  display_order,
  nms_path,
  unc_path,
  baseline_total,
  baseline_done,
  baseline_failed,
  baseline_created_date
)
values
  ('Heart Rate 2', 'heart-rate-2', 'Hao gen', '#6f5cff', 10, 'Heart Rate 2', '\\192.168.10.100\iKame\iKame Applications\Marketing - App\Media - App\Ads Asset\iOS\iOS - HeartRate\Video', 7, 6, 1, '2026-05-14'),
  ('AI-Chat', 'ai-chat', null, '#2e90fa', 20, 'AI-Chat', '\\192.168.10.100\iKame\iKame Applications\Marketing - App\Media - App\Ads Asset\Android\Android - AI Chat\Video', 19, 18, 1, '2026-05-14'),
  ('Authen 1', 'authen-1', null, '#14a46c', 30, 'Authen 1', null, 5, 5, 0, '2026-05-07'),
  ('Heart Rate', 'heart-rate', null, '#f59e0b', 40, 'Heart Rate', '\\192.168.10.100\iKame\iKame Applications\Marketing - App\Media - App\Ads Asset\iOS\iOS - HeartRate\Video', 114, 99, 15, '2026-05-07'),
  ('QR Code', 'qr-code', null, '#6f5cff', 50, 'QR Code', '\\192.168.10.100\iKame\iKame Applications\Marketing - App\Media - App\Ads Asset\iOS\iOS - QRCode\Video', 36, 34, 2, '2026-05-07'),
  ('Calories', 'calories', null, '#2e90fa', 60, 'Calories', null, 2, 2, 0, '2026-05-06'),
  ('Tuan Nguyen Vu Trong', 'tuan-nguyen-vu-trong', null, '#14a46c', 70, 'Tuan Nguyen Vu Trong', null, 7, 7, 0, '2026-05-04'),
  ('Calorie', 'calorie', null, '#f59e0b', 80, 'Calorie', null, 5, 5, 0, '2026-04-29'),
  ('Clean', 'clean', null, '#6f5cff', 90, 'Clean', '\\192.168.10.100\iKame\iKame Applications\Marketing - App\Media - App\Ads Asset\iOS\iOS - Clean iOS\Video', 77, 77, 0, '2026-04-29')
on conflict (slug) do update set
  name = excluded.name,
  subtitle = excluded.subtitle,
  theme_color = excluded.theme_color,
  display_order = excluded.display_order,
  nms_path = excluded.nms_path,
  unc_path = coalesce(app_projects.unc_path, excluded.unc_path),
  baseline_total = excluded.baseline_total,
  baseline_done = excluded.baseline_done,
  baseline_failed = excluded.baseline_failed,
  baseline_created_date = excluded.baseline_created_date;

insert into checklist_rules (name, rule_type, config_json, enabled)
values
  ('Minimum 1080p base / 720p spy', 'min_resolution', '{"min_width": 720, "min_height": 720, "preferred_width": 1080, "preferred_height": 1080}', true),
  ('MP4 H.264 codec', 'codec_allowed', '{"allowed": ["h264"]}', true),
  ('FPS must be 30', 'fps_range', '{"min": 29.5, "max": 30.5}', true),
  ('Creative bitrate target 6-8 Mbps', 'bitrate_range', '{"min_bps": 6000000, "max_bps": 8000000, "warn_only": true}', true),
  ('Visual stability check', 'visual_quality_check', '{"black_frame_threshold": 0.98, "scene_flash_warn": true}', true),
  ('Gemini content checklist', 'gemini_video_check',
   '{
      "prompt": "Bạn là reviewer video creative cho app ads. Kiểm tra video theo checklist: hình ảnh tối thiểu 1080p base/720p spy, MP4 H.264, 30fps, bitrate mục tiêu 6-8 Mbps, không out nét, không giật, không chớp đen, màu đồng nhất với brand/app, UI và icon đúng app, dùng template đồng bộ, text/sub rõ ràng, tương phản cao, đọc dễ trên mobile. Trả JSON duy nhất: {\"passed\": boolean, \"reason\": string, \"value\": string}. Nếu fail, reason phải viết bằng tiếng Việt, ngắn gọn, có timestamp nếu thấy được.",
      "model": "gemini-2.5-flash",
      "max_wait_seconds": 300
    }',
    true)
on conflict (name) do update set
  rule_type = excluded.rule_type,
  config_json = excluded.config_json,
  enabled = excluded.enabled;

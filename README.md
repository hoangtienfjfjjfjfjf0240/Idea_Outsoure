# Drive Video Checklist Resizer

Next.js + Supabase metadata app for project-based video upload, preview/review, checklist scanning, FFmpeg resize, and NMS upload workflow.

Video files live in Google Drive. The web API creates Drive upload sessions and stores metadata only. Browser uploads video bytes directly to Google Drive, not to Supabase Storage or the database. The FFmpeg worker still runs outside Vercel for scan/resize jobs.

## Current Flow

1. Create an app/project on the dashboard.
2. Open the project.
3. Upload one or more video files. Each file is uploaded directly to Google Drive under project/date folders.
4. Uploaded videos appear in the project page.
5. Open a video preview, add review comments, and tick `Win`, `Fail`, or `Needs fix`.
6. Run checklist scan from the folder page.
7. Approve passed videos.
8. Create resize jobs. Only videos with `scan_status = 'passed'` and `approval_status = 'approved'` are included.
9. Worker resizes approved videos and uploads outputs to NMS by default, with Google Drive as a fallback destination.

## Architecture

- `src/app`: Next.js App Router UI and API routes for Vercel.
- `supabase/migrations`: Postgres schema, project tables, Drive upload/review columns, checklist seed rules, and safe job claim RPC.
- `worker`: Dockerized Python worker with native FFmpeg and optional Gemini video checklist.
- Google Drive: input videos.
- NMS API: resized outputs.
- Supabase Postgres: projects, folders, video metadata, review comments/status, jobs, scan results, and output Drive links.

## Upload Design

The upload flow uses Google Drive resumable upload sessions:

- `/api/drive/upload-session` creates/fetches the project/date Drive folder and returns a Google upload URL.
- The browser uploads the file directly to that Google upload URL.
- `/api/drive/complete-upload` stores only the returned Drive metadata in Supabase.

This avoids storing video files in Vercel, Supabase Storage, or Postgres.

## Gemini Checklist

Set `GEMINI_API_KEY` in the worker environment and enable the `Gemini content checklist` rule in Checklist Settings.

Default model: `gemini-2.5-flash`, which supports video input in the Gemini API. The worker uploads the video being scanned to Gemini's Files API for analysis. Supabase stores only the rule result.

## Setup

Run all migrations in order:

```bash
supabase db push
```

Or paste the SQL files in `supabase/migrations` into the Supabase SQL editor in order.

Create `.env.local` from `.env.example`:

```text
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
GOOGLE_REFRESH_TOKEN
GOOGLE_DRIVE_INPUT_ROOT_FOLDER_ID
GOOGLE_DRIVE_OUTPUT_FOLDER_ID
GEMINI_API_KEY
GEMINI_MODEL
AI_BASE_URL
AI_API_KEY
NMS_UPLOAD_PATH
RESIZE_OUTPUT_DESTINATION
WORKER_SECRET
```

`GOOGLE_DRIVE_INPUT_ROOT_FOLDER_ID` is where project/date upload folders are created. If it is missing, the app falls back to `GOOGLE_DRIVE_OUTPUT_FOLDER_ID`.

Run web:

```bash
npm install
npm run dev
```

Run worker:

```bash
cd worker
docker build -t drive-video-worker .
docker run --env-file .env drive-video-worker
```

## Resize Presets

- `_11`: `1080x1080`
- `_23`: `1080x1620`
- `_32`: `1620x1080`
- `_34`: `1080x1440`
- `_43`: `1440x1080`
- `_45`: `1080x1350`
- `_169`: `1920x1080`
- `_916`: `1080x1920`

Resize outputs are uploaded to NMS by default.

## NMS Upload

Set these in the web and worker environment:

```text
AI_BASE_URL
AI_API_KEY
NMS_UPLOAD_PATH=/nms/upload
RESIZE_OUTPUT_DESTINATION=nms
```

If the NMS endpoint is not `/nms/upload`, set `NMS_UPLOAD_URL` or change `NMS_UPLOAD_PATH`.

## Security Notes

- No user authentication is included in the MVP.
- Do not expose `SUPABASE_SERVICE_ROLE_KEY`, Google OAuth credentials, Gemini keys, service-account JSON, or Asana PATs to the browser.
- Do not commit real credentials from local config files.
- Vercel must not run FFmpeg; keep resize in the worker.
- Supabase is metadata only.

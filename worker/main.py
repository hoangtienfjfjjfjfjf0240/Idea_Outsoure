import os
import shutil
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv
from supabase import create_client

from checklist import evaluate_rules
from drive_io import download_file, drive_service, upload_file
from ffmpeg_tools import PRESETS, probe_video, resize_video
from nms_io import upload_file_to_nms
from supabase_io import download_storage_file


load_dotenv()

SUPABASE_URL = os.environ["SUPABASE_URL"]
SUPABASE_SERVICE_ROLE_KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
POLL_SECONDS = int(os.getenv("WORKER_POLL_SECONDS", "5"))
JOB_TYPES = [item.strip() for item in os.getenv("WORKER_JOB_TYPES", "scan,resize").split(",") if item.strip()]
DEFAULT_OUTPUT_FOLDER_ID = os.getenv("GOOGLE_DRIVE_OUTPUT_FOLDER_ID", "")
SUPABASE_INPUT_BUCKET = os.getenv("SUPABASE_INPUT_BUCKET", "creative-inputs")

supabase = create_client(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
drive = None


def get_drive():
    global drive
    if drive is None:
        drive = drive_service()
    return drive


def now_iso():
    return datetime.now(timezone.utc).isoformat()


def update_job(job_id: str, **fields):
    supabase.table("jobs").update(fields).eq("id", job_id).execute()


def update_item(item_id: str, **fields):
    supabase.table("job_items").update(fields).eq("id", item_id).execute()


def refresh_job_progress(job_id: str):
    items = supabase.table("job_items").select("status").eq("job_id", job_id).execute().data or []
    total = len(items)
    processed = len([item for item in items if item["status"] in ("done", "failed", "cancelled")])
    failed = len([item for item in items if item["status"] == "failed"])
    progress = int((processed / total) * 100) if total else 100
    status = "done" if processed == total and failed == 0 else "failed" if processed == total else "running"
    fields = {"processed_items": processed, "total_items": total, "progress": progress}
    if processed == total:
        fields["status"] = status
        fields["finished_at"] = now_iso()
        if failed:
            fields["error_message"] = f"{failed} item(s) failed"
    update_job(job_id, **fields)


def load_job_items(job_id: str):
    return (
        supabase.table("job_items")
        .select("*, videos(*)")
        .eq("job_id", job_id)
        .eq("status", "queued")
        .order("created_at")
        .execute()
        .data
        or []
    )


def load_rules():
    return (
        supabase.table("checklist_rules")
        .select("*")
        .eq("enabled", True)
        .order("created_at")
        .execute()
        .data
        or []
    )


def set_video_scan(video_id: str, job_id: str, metadata: dict, passed: bool):
    supabase.table("videos").update({
        **metadata,
        "scan_status": "passed" if passed else "failed",
        "last_scan_job_id": job_id,
    }).eq("id", video_id).execute()


def process_scan_item(job: dict, item: dict, temp_dir: Path, rules: list[dict]):
    video = item["videos"]
    input_path = temp_dir / f"{video['id']}_{video['name']}"
    update_item(item["id"], status="running", started_at=now_iso(), progress=5)
    update_job(job["id"], current_video_id=video["id"])

    if video.get("source_type") == "local":
        input_path = Path(video["local_path"])
    elif video.get("source_type") == "supabase":
        download_storage_file(supabase, SUPABASE_INPUT_BUCKET, video["drive_file_id"], input_path)
    else:
        download_file(get_drive(), video["drive_file_id"], input_path)
    update_item(item["id"], progress=35)
    metadata = probe_video(input_path)
    update_item(item["id"], progress=70)
    results = evaluate_rules(metadata, rules, video["name"], input_path)
    passed = all(result["passed"] for result in results)

    supabase.table("scan_results").delete().eq("video_id", video["id"]).execute()
    supabase.table("scan_results").insert([
        {**result, "video_id": video["id"], "job_id": job["id"]} for result in results
    ]).execute()
    set_video_scan(video["id"], job["id"], metadata, passed)
    update_item(item["id"], status="done", progress=100, finished_at=now_iso())


def output_name(input_name: str, preset: str, mode: str):
    stem = Path(input_name).stem
    suffix = preset if preset.startswith("_") else f"_{preset.replace(':', 'x')}"
    return f"{stem}{suffix}_{mode}.mp4"


def process_resize_item(job: dict, item: dict, temp_dir: Path):
    video = item["videos"]
    params = job.get("params_json") or {}
    presets = params.get("presets") or []
    mode = params.get("mode") or "blur"
    color = params.get("backgroundColor") or "#FEFBE7"
    output_folder_id = params.get("outputFolderId") or DEFAULT_OUTPUT_FOLDER_ID
    destination = params.get("destination") or os.getenv("RESIZE_OUTPUT_DESTINATION", "nms")
    project_slug = params.get("projectSlug")
    period = params.get("period")

    if video["scan_status"] != "passed" or video["approval_status"] != "approved":
        raise RuntimeError("Video is not approved with passed scan status")

    input_path = temp_dir / f"{video['id']}_{video['name']}"
    update_item(item["id"], status="running", started_at=now_iso(), progress=5)
    update_job(job["id"], current_video_id=video["id"])
    if video.get("source_type") == "local":
        input_path = Path(video["local_path"])
    elif video.get("source_type") == "supabase":
        download_storage_file(supabase, SUPABASE_INPUT_BUCKET, video["drive_file_id"], input_path)
    else:
        download_file(get_drive(), video["drive_file_id"], input_path)

    for index, preset in enumerate(presets):
        if preset not in PRESETS:
            raise RuntimeError(f"Unknown resize preset {preset}")
        width, height = PRESETS[preset]
        name = output_name(video["name"], preset, mode)
        output_path = temp_dir / name
        resize_video(input_path, output_path, preset, mode, color)
        output_row = {
            "video_id": video["id"],
            "job_id": job["id"],
            "preset": preset,
            "width": width,
            "height": height,
            "output_name": name,
            "destination": destination,
        }
        if destination == "drive":
            if not output_folder_id:
                raise RuntimeError("GOOGLE_DRIVE_OUTPUT_FOLDER_ID is required for Drive output")
            uploaded = upload_file(get_drive(), output_path, name, output_folder_id)
            output_row.update({
                "output_drive_file_id": uploaded["id"],
                "output_name": uploaded.get("name", name),
                "output_url": f"https://drive.google.com/file/d/{uploaded['id']}/view",
                "destination": "drive",
            })
        else:
            uploaded = upload_file_to_nms(output_path, name, project_slug, period)
            output_row.update({
                "output_url": uploaded["url"],
                "nms_object_key": uploaded["object_key"],
                "nms_response": uploaded["response"],
                "destination": "nms",
            })
        supabase.table("resize_outputs").insert(output_row).execute()
        output_path.unlink(missing_ok=True)
        progress = 10 + int(((index + 1) / max(len(presets), 1)) * 85)
        update_item(item["id"], progress=progress)

    update_item(item["id"], status="done", progress=100, finished_at=now_iso())


def process_job(job: dict):
    rules = load_rules() if job["type"] == "scan" else []
    items = load_job_items(job["id"])
    if not items:
        update_job(job["id"], status="done", progress=100, processed_items=0, finished_at=now_iso())
        return

    for item in items:
        temp_dir = Path(tempfile.mkdtemp(prefix="drive-video-worker-"))
        try:
            if job["type"] == "scan":
                process_scan_item(job, item, temp_dir, rules)
            elif job["type"] == "resize":
                process_resize_item(job, item, temp_dir)
            else:
                raise RuntimeError(f"Unsupported job type {job['type']}")
        except Exception as exc:
            update_item(item["id"], status="failed", progress=100, error_message=str(exc), finished_at=now_iso())
        finally:
            shutil.rmtree(temp_dir, ignore_errors=True)
            refresh_job_progress(job["id"])


def claim_job():
    response = supabase.rpc("claim_next_job", {"worker_types": JOB_TYPES}).execute()
    jobs = response.data or []
    return jobs[0] if jobs else None


def main():
    print(f"Worker polling for job types: {', '.join(JOB_TYPES)}", flush=True)
    while True:
        job = claim_job()
        if not job:
            time.sleep(POLL_SECONDS)
            continue
        print(f"Processing {job['type']} job {job['id']}", flush=True)
        try:
            process_job(job)
        except Exception as exc:
            update_job(job["id"], status="failed", progress=100, error_message=str(exc), finished_at=now_iso())


if __name__ == "__main__":
    main()

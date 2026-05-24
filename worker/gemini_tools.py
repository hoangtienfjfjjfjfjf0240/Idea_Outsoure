import json
import os
import time
from pathlib import Path

import requests


UPLOAD_URL = "https://generativelanguage.googleapis.com/upload/v1beta/files"
API_URL = "https://generativelanguage.googleapis.com/v1beta"


def _api_key():
    key = os.getenv("GEMINI_API_KEY")
    if not key:
        raise RuntimeError("GEMINI_API_KEY is not configured")
    return key


def upload_video(path: Path):
    key = _api_key()
    size = path.stat().st_size
    start = requests.post(
        f"{UPLOAD_URL}?key={key}",
        headers={
            "X-Goog-Upload-Protocol": "resumable",
            "X-Goog-Upload-Command": "start",
            "X-Goog-Upload-Header-Content-Length": str(size),
            "X-Goog-Upload-Header-Content-Type": "video/mp4",
            "Content-Type": "application/json",
        },
        json={"file": {"display_name": path.name}},
        timeout=60,
    )
    start.raise_for_status()
    upload_url = start.headers["X-Goog-Upload-URL"]

    with path.open("rb") as fh:
        upload = requests.post(
            upload_url,
            headers={
                "Content-Length": str(size),
                "X-Goog-Upload-Offset": "0",
                "X-Goog-Upload-Command": "upload, finalize",
            },
            data=fh,
            timeout=600,
        )
    upload.raise_for_status()
    return upload.json()["file"]


def wait_until_active(file_name: str, max_wait_seconds: int):
    key = _api_key()
    deadline = time.time() + max_wait_seconds
    while time.time() < deadline:
      response = requests.get(f"{API_URL}/{file_name}?key={key}", timeout=60)
      response.raise_for_status()
      file = response.json()
      state = file.get("state")
      if state == "ACTIVE":
          return file
      if state == "FAILED":
          raise RuntimeError("Gemini file processing failed")
      time.sleep(5)
    raise RuntimeError("Timed out waiting for Gemini file processing")


def check_video(path: Path, prompt: str, model: str, max_wait_seconds: int = 300):
    key = _api_key()
    uploaded = upload_video(path)
    active = wait_until_active(uploaded["name"], max_wait_seconds)
    payload = {
        "contents": [{
            "parts": [
                {"file_data": {"mime_type": active.get("mimeType", "video/mp4"), "file_uri": active["uri"]}},
                {"text": prompt},
            ]
        }],
        "generationConfig": {"response_mime_type": "application/json"},
    }
    response = requests.post(
        f"{API_URL}/models/{model}:generateContent?key={key}",
        json=payload,
        timeout=600,
    )
    response.raise_for_status()
    text = response.json()["candidates"][0]["content"]["parts"][0].get("text", "{}")
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        parsed = {"passed": False, "reason": "Gemini did not return valid JSON", "value": text[:500]}
    return {
        "passed": bool(parsed.get("passed")),
        "reason": parsed.get("reason") or "",
        "value": parsed.get("value") or text[:500],
    }

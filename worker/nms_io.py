import os
from pathlib import Path
from typing import Any

import requests


def _upload_url():
    explicit = os.getenv("NMS_UPLOAD_URL")
    if explicit:
        return explicit.rstrip("/")
    base_url = os.getenv("AI_BASE_URL", "").rstrip("/")
    if not base_url:
        raise RuntimeError("AI_BASE_URL or NMS_UPLOAD_URL is required for NMS upload")
    path = os.getenv("NMS_UPLOAD_PATH", "/nms/upload")
    return f"{base_url}{path if path.startswith('/') else '/' + path}"


def _extract_url(payload: dict[str, Any]):
    for key in ("url", "link", "publicUrl", "public_url", "downloadUrl", "download_url"):
        value = payload.get(key)
        if isinstance(value, str) and value:
            return value
    data = payload.get("data")
    if isinstance(data, dict):
        return _extract_url(data)
    return None


def _extract_key(payload: dict[str, Any], fallback: str):
    for key in ("key", "objectKey", "object_key", "path", "name", "id"):
        value = payload.get(key)
        if isinstance(value, str) and value:
            return value
    data = payload.get("data")
    if isinstance(data, dict):
        return _extract_key(data, fallback)
    return fallback


def upload_file_to_nms(source: Path, output_name: str, project_slug: str | None, period: str | None):
    api_key = os.getenv("AI_API_KEY") or os.getenv("NMS_API_KEY")
    if not api_key:
        raise RuntimeError("AI_API_KEY or NMS_API_KEY is required for NMS upload")

    url = _upload_url()
    file_field = os.getenv("NMS_FILE_FIELD", "file")
    folder = "/".join(item for item in [project_slug, period] if item)
    headers = {
        "Authorization": f"Bearer {api_key}",
        "X-API-Key": api_key,
    }
    data = {
        "name": output_name,
        "filename": output_name,
        "project": project_slug or "",
        "projectSlug": project_slug or "",
        "folder": folder,
        "path": folder,
        "period": period or "",
        "contentType": "video/mp4",
    }

    with source.open("rb") as fh:
        response = requests.post(
            url,
            headers=headers,
            data=data,
            files={file_field: (output_name, fh, "video/mp4")},
            timeout=int(os.getenv("NMS_UPLOAD_TIMEOUT", "900")),
        )
    response.raise_for_status()

    try:
        payload = response.json()
    except ValueError:
        payload = {"url": response.text.strip()}

    output_url = _extract_url(payload) or response.headers.get("Location") or response.text.strip()
    return {
        "url": output_url,
        "object_key": _extract_key(payload, output_name),
        "response": payload,
    }

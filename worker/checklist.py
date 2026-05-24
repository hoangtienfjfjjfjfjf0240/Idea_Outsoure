import re
import os
from pathlib import Path

from ffmpeg_tools import detect_visual_issues, is_aspect_allowed
from gemini_tools import check_video


def evaluate_rules(metadata: dict, rules: list[dict], filename: str, video_path: Path | None = None):
    results = []
    for rule in rules:
        if not rule.get("enabled", True):
            continue
        config = rule.get("config_json") or {}
        rule_type = rule["rule_type"]
        passed = True
        value = ""
        reason = None

        if rule_type == "readable":
            passed = True
            value = "readable"
        elif rule_type == "duration_range":
            duration = metadata.get("duration_sec")
            value = str(duration)
            minimum = config.get("min")
            maximum = config.get("max")
            passed = duration is not None and (minimum is None or duration >= minimum) and (maximum is None or duration <= maximum)
            if not passed:
                reason = f"Duration {duration} outside {minimum}-{maximum}"
        elif rule_type == "min_resolution":
            width = metadata.get("width")
            height = metadata.get("height")
            value = f"{width}x{height}"
            min_width = config.get("min_width", 0)
            min_height = config.get("min_height", 0)
            passed = width is not None and height is not None and width >= min_width and height >= min_height
            if not passed:
                reason = f"Resolution {value} below {min_width}x{min_height}"
        elif rule_type == "aspect_ratio":
            allowed = config.get("allowed") or []
            value = f"{metadata.get('width')}x{metadata.get('height')}"
            passed = is_aspect_allowed(metadata.get("width"), metadata.get("height"), allowed)
            if not passed:
                reason = f"Aspect ratio not in {', '.join(allowed)}"
        elif rule_type == "fps_range":
            fps = metadata.get("fps")
            value = str(fps)
            minimum = config.get("min")
            maximum = config.get("max")
            passed = fps is not None and (minimum is None or fps >= minimum) and (maximum is None or fps <= maximum)
            if not passed:
                reason = f"FPS {fps} outside {minimum}-{maximum}"
        elif rule_type == "has_audio":
            required = config.get("required", True)
            has_audio = bool(metadata.get("has_audio"))
            value = str(has_audio)
            passed = has_audio is True if required else True
            if not passed:
                reason = "Audio stream is required"
        elif rule_type == "codec_allowed":
            allowed = config.get("allowed") or []
            codec = metadata.get("codec")
            value = str(codec)
            passed = codec in allowed
            if not passed:
                reason = f"Codec {codec} not in {', '.join(allowed)}"
        elif rule_type == "file_size_max":
            size = metadata.get("size_bytes")
            maximum = config.get("max_bytes")
            value = str(size)
            passed = size is not None and (maximum is None or size <= maximum)
            if not passed:
                reason = f"File size {size} exceeds {maximum}"
        elif rule_type == "bitrate_range":
            bit_rate = metadata.get("bit_rate")
            minimum = config.get("min_bps")
            maximum = config.get("max_bps")
            warn_only = bool(config.get("warn_only", False))
            value = str(bit_rate)
            in_range = bit_rate is not None and (minimum is None or bit_rate >= minimum) and (maximum is None or bit_rate <= maximum)
            passed = True if warn_only else in_range
            if not in_range:
                reason = f"Bitrate {bit_rate} outside {minimum}-{maximum}"
        elif rule_type == "visual_quality_check":
            if not video_path:
                passed = False
                value = ""
                reason = "No video path available for visual quality check"
            else:
                visual = detect_visual_issues(video_path)
                passed = visual["passed"]
                value = f"black={len(visual['black_events'])}, freeze={len(visual['freeze_events'])}"
                if not passed:
                    details = visual["black_events"] + visual["freeze_events"]
                    reason = "; ".join(details[:3])
        elif rule_type == "filename_pattern":
            pattern = config.get("pattern") or ""
            value = filename
            passed = True if not pattern else re.search(pattern, filename) is not None
            if not passed:
                reason = f"Filename does not match {pattern}"
        elif rule_type == "gemini_video_check":
            prompt = config.get("prompt") or "Review this video and return JSON with passed, reason, value."
            model = config.get("model") or os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
            max_wait_seconds = int(config.get("max_wait_seconds") or 300)
            if not video_path:
                passed = False
                value = ""
                reason = "No video path available for Gemini check"
            else:
                gemini = check_video(video_path, prompt, model, max_wait_seconds)
                passed = gemini["passed"]
                value = gemini["value"]
                reason = None if passed else gemini["reason"]

        results.append({
            "rule_name": rule["name"],
            "passed": passed,
            "value": value,
            "reason": reason,
        })
    return results

import json
import math
import os
import subprocess
from fractions import Fraction
from pathlib import Path


PRESETS = {
    "_11": (1080, 1080),
    "_23": (1080, 1620),
    "_32": (1620, 1080),
    "_34": (1080, 1440),
    "_43": (1440, 1080),
    "_45": (1080, 1350),
    "_169": (1920, 1080),
    "_916": (1080, 1920),
    "9:16": (1080, 1920),
    "16:9": (1920, 1080),
    "1:1": (1080, 1080),
    "4:5": (1080, 1350),
}


def run_command(args: list[str]):
    completed = subprocess.run(args, capture_output=True, text=True, check=False)
    if completed.returncode != 0:
        raise RuntimeError(completed.stderr.strip() or completed.stdout.strip() or f"Command failed: {' '.join(args)}")
    return completed.stdout


def parse_fps(value: str | None):
    if not value or value == "0/0":
        return None
    try:
        fraction = Fraction(value)
        return float(fraction)
    except (ValueError, ZeroDivisionError):
        return None


def probe_video(path: Path):
    raw = run_command([
        "ffprobe",
        "-v",
        "error",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        str(path),
    ])
    data = json.loads(raw)
    streams = data.get("streams", [])
    video_stream = next((stream for stream in streams if stream.get("codec_type") == "video"), None)
    audio_stream = next((stream for stream in streams if stream.get("codec_type") == "audio"), None)
    if not video_stream:
        raise RuntimeError("No video stream found")

    fmt = data.get("format", {})
    return {
        "duration_sec": float(fmt["duration"]) if fmt.get("duration") else None,
        "size_bytes": int(fmt["size"]) if fmt.get("size") else path.stat().st_size,
        "bit_rate": int(fmt["bit_rate"]) if fmt.get("bit_rate") else None,
        "width": video_stream.get("width"),
        "height": video_stream.get("height"),
        "fps": parse_fps(video_stream.get("avg_frame_rate")),
        "codec": video_stream.get("codec_name"),
        "has_audio": audio_stream is not None,
    }


def detect_visual_issues(path: Path):
    """Fast FFmpeg signal checks for obvious black/frozen segments."""
    args = [
        "ffmpeg",
        "-hide_banner",
        "-i",
        str(path),
        "-vf",
        "blackdetect=d=0.18:pix_th=0.08,freezedetect=n=-60dB:d=1.2",
        "-an",
        "-f",
        "null",
        "-",
    ]
    completed = subprocess.run(args, capture_output=True, text=True, check=False)
    output = f"{completed.stdout}\n{completed.stderr}"
    black_events = [line.strip() for line in output.splitlines() if "black_start:" in line]
    freeze_events = [line.strip() for line in output.splitlines() if "freeze_start:" in line]
    return {
        "black_events": black_events[:10],
        "freeze_events": freeze_events[:10],
        "passed": not black_events and not freeze_events,
    }


def closest_aspect(width: int | None, height: int | None):
    if not width or not height:
        return None
    ratio = width / height
    known = {
        "9:16": 9 / 16,
        "16:9": 16 / 9,
        "1:1": 1,
        "4:5": 4 / 5,
    }
    return min(known, key=lambda key: abs(known[key] - ratio))


def is_aspect_allowed(width: int | None, height: int | None, allowed: list[str]):
    if not width or not height:
        return False
    ratio = width / height
    for item in allowed:
        preset = PRESETS.get(item)
        if not preset:
            continue
        allowed_ratio = preset[0] / preset[1]
        if math.isclose(ratio, allowed_ratio, rel_tol=0.02, abs_tol=0.02):
            return True
    return False


def resize_video(input_path: Path, output_path: Path, preset: str, mode: str, color: str):
    width, height = PRESETS[preset]
    size = f"{width}:{height}"
    encoder = os.getenv("FFMPEG_VIDEO_ENCODER", "libx264")
    preset_name = os.getenv("FFMPEG_PRESET", "veryfast")
    video_bitrate = os.getenv("FFMPEG_VIDEO_BITRATE", "7M")
    maxrate = os.getenv("FFMPEG_MAXRATE", "8M")
    bufsize = os.getenv("FFMPEG_BUFSIZE", "16M")
    fps = os.getenv("FFMPEG_FPS", "30")
    common = [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(input_path),
    ]
    encode = [
        "-map",
        "0:a?",
        "-c:v",
        encoder,
        "-preset",
        preset_name,
        "-r",
        fps,
        "-b:v",
        video_bitrate,
        "-maxrate",
        maxrate,
        "-bufsize",
        bufsize,
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-ar",
        "44100",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        str(output_path),
    ]

    if mode == "blur":
        filter_complex = (
            f"[0:v]split=2[fg][bg];"
            f"[bg]scale={size}:force_original_aspect_ratio=increase,crop={size},gblur=sigma=30[b];"
            f"[fg]scale={size}:force_original_aspect_ratio=decrease[f];"
            "[b][f]overlay=(W-w)/2:(H-h)/2,format=yuv420p[v]"
        )
        args = ["ffmpeg", *common, "-filter_complex", filter_complex, "-map", "[v]", *encode]
    elif mode == "color":
        vf = f"scale={size}:force_original_aspect_ratio=decrease,pad={size}:(ow-iw)/2:(oh-ih)/2:color={color},setsar=1,format=yuv420p"
        args = ["ffmpeg", *common, "-vf", vf, "-map", "0:v:0", *encode]
    elif mode in ("crop", "scale_fill"):
        vf = f"scale={size}:force_original_aspect_ratio=increase,crop={size},setsar=1,format=yuv420p"
        args = ["ffmpeg", *common, "-vf", vf, "-map", "0:v:0", *encode]
    else:
        vf = f"scale={size}:force_original_aspect_ratio=decrease,setsar=1,format=yuv420p"
        args = ["ffmpeg", *common, "-vf", vf, "-map", "0:v:0", *encode]

    run_command(args)

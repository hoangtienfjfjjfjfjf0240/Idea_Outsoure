import { execFile } from "child_process";
import fs from "fs";
import { promisify } from "util";
import type { ChecklistRule } from "@/lib/checklist";

const execFileAsync = promisify(execFile);
const ffprobeCandidates = [
  process.env.FFPROBE_PATH,
  "C:\\ffmpeg\\bin\\ffprobe.exe",
  "C:\\ProgramData\\chocolatey\\bin\\ffprobe.exe",
  "ffprobe"
].filter(Boolean) as string[];

const ffmpegCandidates = [
  process.env.FFMPEG_PATH,
  "C:\\ffmpeg\\bin\\ffmpeg.exe",
  "C:\\ProgramData\\chocolatey\\bin\\ffmpeg.exe",
  "ffmpeg"
].filter(Boolean) as string[];

const activeVisualRuleTypes = new Set(["visual_stutter", "visual_black_flash"]);

export type ScanResult = {
  rule_name: string;
  passed: boolean;
  value: string | null;
  reason: string | null;
  created_at: string;
};

export type VideoScanPatch = {
  duration_sec: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  codec: string | null;
  has_audio: boolean | null;
  bitrate_bps: number | null;
  audio_channels: number | null;
  scan_status: "passed" | "failed";
  scan_results: ScanResult[];
};

type ProbeStream = {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  duration?: string;
  bit_rate?: string;
  channels?: number;
};

type ProbeJson = {
  streams?: ProbeStream[];
  format?: {
    duration?: string;
    bit_rate?: string;
    format_name?: string;
  };
};

function ffprobePath() {
  for (const candidate of ffprobeCandidates) {
    if (candidate.toLowerCase() === "ffprobe") return candidate;
    if (fs.existsSync(candidate)) return candidate;
  }
  return "ffprobe";
}

function ffmpegPath() {
  for (const candidate of ffmpegCandidates) {
    if (candidate.toLowerCase() === "ffmpeg") return candidate;
    if (fs.existsSync(candidate)) return candidate;
  }
  return "ffmpeg";
}

function numberOrNull(value: unknown) {
  const next = Number(value);
  return Number.isFinite(next) ? next : null;
}

function parseRate(value?: string) {
  if (!value || value === "0/0") return null;
  const [left, right] = value.split("/").map(Number);
  if (!Number.isFinite(left)) return null;
  if (!right) return left;
  return left / right;
}

function configNumber(rule: ChecklistRule, key: string, fallback: number) {
  const value = Number(rule.config_json?.[key]);
  return Number.isFinite(value) ? value : fallback;
}

function result(rule: ChecklistRule, passed: boolean, value: string | null, reason: string | null): ScanResult {
  return {
    rule_name: rule.name,
    passed,
    value,
    reason: passed ? null : reason,
    created_at: new Date().toISOString()
  };
}

async function runFfmpegFilter(filePath: string, filter: string) {
  const { stderr } = await execFileAsync(ffmpegPath(), [
    "-hide_banner",
    "-nostats",
    "-loglevel", "info",
    "-i", filePath,
    "-vf", filter,
    "-an",
    "-f", "null",
    "-"
  ], { maxBuffer: 1024 * 1024 * 16, windowsHide: true });
  return String(stderr ?? "");
}

function parseFreezeDetect(output: string) {
  const starts = [...output.matchAll(/freeze_start:\s*([0-9.]+)/g)].map((match) => Number(match[1]));
  const durations = [...output.matchAll(/freeze_duration:\s*([0-9.]+)/g)].map((match) => Number(match[1]));
  return starts.map((start, index) => ({
    start,
    duration: durations[index] ?? null
  }));
}

function parseBlackDetect(output: string) {
  return [...output.matchAll(/black_start:\s*([0-9.]+)\s+black_end:\s*([0-9.]+)\s+black_duration:\s*([0-9.]+)/g)]
    .map((match) => ({
      start: Number(match[1]),
      end: Number(match[2]),
      duration: Number(match[3])
    }));
}

export async function scanVideoFile(filePath: string, rules: ChecklistRule[]): Promise<VideoScanPatch> {
  const { stdout } = await execFileAsync(ffprobePath(), [
    "-v", "error",
    "-print_format", "json",
    "-show_format",
    "-show_streams",
    filePath
  ], { maxBuffer: 1024 * 1024 * 4, windowsHide: true });

  const probe = JSON.parse(stdout) as ProbeJson;
  const video = probe.streams?.find((stream) => stream.codec_type === "video");
  const audio = probe.streams?.find((stream) => stream.codec_type === "audio");
  const width = numberOrNull(video?.width);
  const height = numberOrNull(video?.height);
  const fps = parseRate(video?.avg_frame_rate) ?? parseRate(video?.r_frame_rate);
  const duration = numberOrNull(video?.duration) ?? numberOrNull(probe.format?.duration);
  const bitrate = numberOrNull(probe.format?.bit_rate) ?? numberOrNull(video?.bit_rate);
  const codec = video?.codec_name ?? null;
  const hasAudio = Boolean(audio);
  const audioChannels = audio?.channels ?? null;

  const scanResults: ScanResult[] = [];
  const visualRules = rules.filter((rule) => rule.enabled && activeVisualRuleTypes.has(rule.rule_type));

  for (const rule of visualRules) {
    if (rule.rule_type === "visual_stutter") {
      const freezeSeconds = configNumber(rule, "freeze_seconds", 0.35);
      const noiseDb = configNumber(rule, "noise_db", -60);
      const output = await runFfmpegFilter(filePath, `freezedetect=n=${noiseDb}dB:d=${freezeSeconds}`);
      const freezes = parseFreezeDetect(output);
      const value = freezes.length
        ? freezes.slice(0, 3).map((item) => `${item.start.toFixed(2)}s${item.duration ? `/${item.duration.toFixed(2)}s` : ""}`).join(", ")
        : "Khong phat hien";
      scanResults.push(result(rule, freezes.length === 0, value, `Phat hien ${freezes.length} doan dung/giat hinh >= ${freezeSeconds}s.`));
    }

    if (rule.rule_type === "visual_black_flash") {
      const minBlackSeconds = configNumber(rule, "min_black_seconds", 0.06);
      const pictureThreshold = configNumber(rule, "picture_threshold", 0.1);
      const pixelThreshold = configNumber(rule, "pixel_threshold", 0.1);
      const output = await runFfmpegFilter(filePath, `blackdetect=d=${minBlackSeconds}:pic_th=${pictureThreshold}:pix_th=${pixelThreshold}`);
      const flashes = parseBlackDetect(output);
      const value = flashes.length
        ? flashes.slice(0, 3).map((item) => `${item.start.toFixed(2)}-${item.end.toFixed(2)}s`).join(", ")
        : "Khong phat hien";
      scanResults.push(result(rule, flashes.length === 0, value, `Phat hien ${flashes.length} doan/chop den >= ${minBlackSeconds}s.`));
    }
  }

  const blockingFailures = scanResults.filter((item) => !item.passed);
  return {
    duration_sec: duration,
    width,
    height,
    fps,
    codec,
    has_audio: hasAudio,
    bitrate_bps: bitrate,
    audio_channels: audioChannels,
    scan_status: blockingFailures.length ? "failed" : "passed",
    scan_results: scanResults
  };
}

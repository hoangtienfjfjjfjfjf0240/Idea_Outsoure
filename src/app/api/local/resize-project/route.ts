import { execFile } from "child_process";
import fsSync from "fs";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { promisify } from "util";
import { google } from "googleapis";
import { NextResponse } from "next/server";
import { isoDate, isoWeek } from "@/lib/period";
import { localAddResizeOutput, localGetFolderDetail, localGetProject, localListApprovedVideos, localListApprovedVideosInFolder } from "@/lib/localStore";
import { jsonError, readJson } from "@/lib/responses";
import { createResizeProgress, failResizeProgress, finishResizeProgress, updateResizeProgress } from "@/lib/resizeProgress";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { cleanupExpiredSupabaseTempUploads, downloadSupabaseTempFile, supabaseInputBucket } from "@/lib/supabaseTempStorage";
import { modeToPresets, readToolResizeSettings } from "@/lib/toolResizeSettings";

export const runtime = "nodejs";

const execFileAsync = promisify(execFile);
const ffmpegCandidates = [
  process.env.FFMPEG_PATH,
  "C:\\ffmpeg\\bin\\ffmpeg.exe",
  "C:\\ProgramData\\chocolatey\\bin\\ffmpeg.exe",
  "ffmpeg"
].filter(Boolean) as string[];

const presets: Record<string, [number, number]> = {
  _916: [1080, 1920],
  _169: [1920, 1080],
  _11: [1080, 1080],
  _34: [1080, 1440],
  _45: [1080, 1350],
  _23: [1080, 1620],
  _32: [1620, 1080],
  _43: [1440, 1080]
};

type Body = {
  projectId?: string;
  folderId?: string;
  videoIds?: string[];
  concepts?: Array<{ id?: string; name?: string; videoIds?: string[] }>;
  presetKeys?: string[];
  mode?: string;
  periodScope?: "day" | "week";
  outputFolder?: string;
  appTag?: string;
  appTags?: string[];
  coreUser?: string;
  copyToUnc?: boolean;
  uploadToGcs?: boolean;
  uploadMetaGcs?: boolean;
  uploadGoogleGcs?: boolean;
  backgroundColor?: string;
  blurValue?: string;
  progressJobId?: string;
};

type ResizeFolderInfo = {
  id: string;
  name?: string | null;
  period_date?: string | null;
  period_week?: string | null;
};

type ResizeVideo = {
  id: string;
  folder_id: string;
  drive_file_id: string;
  name: string;
  source_type?: string | null;
  local_path?: string | null;
  folder?: ResizeFolderInfo | null;
};

function outputName(input: string, preset: string, durationSec?: number | null) {
  const parsed = path.parse(input);
  const suffix = durationSec && durationSec > 0 ? `_${Math.round(durationSec)}s` : "";
  return `${parsed.name}${preset}${suffix}.mp4`;
}

function resizeDateStamp(date = new Date()) {
  const year = String(date.getFullYear()).slice(-2);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}${month}${day}`;
}

function incrementVerInName(name: string, offset: number) {
  const match = /(Ver)(\d+)/i.exec(name);
  if (!match || match.index === undefined) return null;
  const nextVersion = Number(match[2]) + offset;
  return `${name.slice(0, match.index)}${match[1]}${nextVersion}${name.slice(match.index + match[0].length)}`;
}

function insertVerInName(name: string, verNum: number, coreUser = "CoreUser") {
  const parts = name.split("_");
  if (parts.length >= 3) {
    const lang = parts.pop();
    const currentCoreUser = parts.pop();
    return `${parts.join("_")}_Ver${verNum}_${currentCoreUser || coreUser}_${lang}`;
  }
  return `${name}_Ver${verNum}`;
}

function conceptVideoPrefix(conceptName: string, videoIndex: number, totalInConcept: number, coreUser?: string) {
  if (totalInConcept <= 1) return conceptName;
  return incrementVerInName(conceptName, videoIndex - 1) ?? insertVerInName(conceptName, videoIndex, coreUser || "CoreUser");
}

function conceptOutputName(conceptName: string, videoIndex: number, totalInConcept: number, dateStamp: string, preset: string, durationSec?: number | null, coreUser?: string) {
  const prefix = conceptVideoPrefix(conceptName, videoIndex, totalInConcept, coreUser);
  const suffix = durationSec && durationSec > 0 ? `_${Math.round(durationSec)}s` : "";
  return `${prefix}_${dateStamp}${preset}${suffix}.mp4`;
}

function safeSegment(value: string) {
  return value.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_").trim() || "Output";
}

function uniqueValues(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)));
}

function ffmpegPath() {
  for (const candidate of ffmpegCandidates) {
    if (candidate.toLowerCase() === "ffmpeg") return candidate;
    if (fsSync.existsSync(candidate)) return candidate;
  }
  return "ffmpeg";
}

function periodKeyForBody(body: Body) {
  if (body.folderId) {
    const detail = localGetFolderDetail(body.folderId);
    if (body.periodScope === "week") return detail?.folder.period_week ?? isoWeek();
    return detail?.folder.period_date ?? isoDate();
  }
  return body.periodScope === "week" ? isoWeek() : isoDate();
}

async function walkFiles(folder: string): Promise<string[]> {
  const entries = await fs.readdir(folder, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    const fullPath = path.join(folder, entry.name);
    if (entry.isDirectory()) return walkFiles(fullPath);
    if (entry.isFile()) return [fullPath];
    return [];
  }));
  return files.flat();
}

async function listSupabaseApprovedVideos(body: Body): Promise<{ videos: ResizeVideo[]; project: { id: string; slug?: string | null; name?: string | null } | null; supabase: ReturnType<typeof supabaseAdmin> }> {
  const supabase = supabaseAdmin();
  let folderRows: ResizeFolderInfo[] = [];
  let project: { id: string; slug?: string | null; name?: string | null } | null = null;

  if (body.projectId) {
    const { data: projectRow, error: projectError } = await supabase
      .from("app_projects")
      .select("id, slug, name")
      .eq("id", body.projectId)
      .maybeSingle();
    if (projectError) throw projectError;
    project = projectRow;

    const { data, error } = await supabase
      .from("drive_folders")
      .select("id, name, period_date, period_week")
      .eq("project_id", body.projectId);
    if (error) throw error;
    folderRows = data ?? [];
  }

  if (body.folderId) {
    const { data, error } = await supabase
      .from("drive_folders")
      .select("id, name, period_date, period_week")
      .eq("id", body.folderId)
      .maybeSingle();
    if (error) throw error;
    if (data && !folderRows.some((folder) => folder.id === data.id)) folderRows.push(data);
  }

  const folderIds = new Set(folderRows.map((folder) => folder.id));
  let query = supabase
    .from("videos")
    .select("id, folder_id, drive_file_id, name, source_type, local_path")
    .eq("approval_status", "approved")
    .or("scan_status.eq.passed,manual_status.eq.win");

  if (body.videoIds?.length) query = query.in("id", body.videoIds);
  if (body.folderId) query = query.eq("folder_id", body.folderId);
  else if (folderIds.size) query = query.in("folder_id", Array.from(folderIds));

  const { data: videoRows, error: videosError } = await query;
  if (videosError) throw videosError;

  const folderById = new Map(folderRows.map((folder) => [folder.id, folder]));
  return {
    videos: (videoRows ?? []).map((video) => ({
      ...video,
      folder: folderById.get(video.folder_id) ?? null
    })),
    project,
    supabase
  };
}

async function uploadToGcs(input: { outputRoot: string; subfolders: string[]; appTag: string; bucket: string; credentialsPath: string }) {
  if (!input.bucket || !input.credentialsPath) return [];
  const auth = new google.auth.GoogleAuth({
    keyFile: input.credentialsPath,
    scopes: ["https://www.googleapis.com/auth/devstorage.full_control"]
  });
  const storage = google.storage({ version: "v1", auth });
  const prefix = input.appTag || "uploads";
  const existing = await storage.objects.list({
    bucket: input.bucket,
    prefix: `${prefix}/`,
    maxResults: 1
  });
  if (!existing.data.items?.length) return [];
  const links: string[] = [];
  for (const folder of input.subfolders) {
    const files = await walkFiles(folder);
    for (const file of files) {
      const rel = path.relative(input.outputRoot, file).replace(/\\/g, "/");
      const name = `${prefix}/${rel}`;
      await storage.objects.insert({
        bucket: input.bucket,
        name,
        media: {
          body: fsSync.createReadStream(file)
        }
      });
    }
    const topName = path.basename(folder);
    links.push(`https://console.cloud.google.com/storage/browser/${input.bucket}/${prefix}/${topName}?project=_`);
  }
  return links;
}

async function probeDuration(input: string) {
  const ffprobeCandidates = [
    process.env.FFPROBE_PATH,
    "C:\\ffmpeg\\bin\\ffprobe.exe",
    "C:\\ProgramData\\chocolatey\\bin\\ffprobe.exe",
    "ffprobe"
  ].filter(Boolean) as string[];
  const ffprobe = ffprobeCandidates.find((candidate) => candidate.toLowerCase() === "ffprobe" || fsSync.existsSync(candidate)) ?? "ffprobe";
  try {
    const { stdout } = await execFileAsync(ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", input], { windowsHide: true });
    const duration = Number(String(stdout).trim());
    return Number.isFinite(duration) ? Math.round(duration) : null;
  } catch {
    return null;
  }
}

function fallbackConceptName(video: ResizeVideo, primaryAppTag: string) {
  const localFolder = localGetFolderDetail(video.folder_id);
  return video.folder?.name || localFolder?.folder.name || (video.local_path ? path.basename(path.dirname(video.local_path)) : "") || primaryAppTag;
}

function buildConceptGroups(videos: ResizeVideo[], body: Body, primaryAppTag: string) {
  const videoById = new Map(videos.map((video) => [video.id, video]));
  const requested = (body.concepts ?? [])
    .map((concept, index) => {
      const videoIds = uniqueValues(concept.videoIds ?? []);
      const conceptVideos = videoIds.map((id) => videoById.get(id)).filter((video): video is ResizeVideo => Boolean(video));
      return {
        id: concept.id ?? `concept-${index + 1}`,
        name: safeSegment(concept.name || `Concept ${index + 1}`),
        videos: conceptVideos
      };
    })
    .filter((concept) => concept.videos.length);

  if (requested.length) return requested;

  const groups = new Map<string, { id: string; name: string; videos: ResizeVideo[] }>();
  for (const video of videos) {
    const name = safeSegment(fallbackConceptName(video, primaryAppTag));
    const key = name.toLowerCase();
    const existing = groups.get(key);
    if (existing) existing.videos.push(video);
    else groups.set(key, { id: key, name, videos: [video] });
  }
  return Array.from(groups.values());
}

function ffmpegArgs(input: string, output: string, preset: string, mode: string, color: string, blurValue: string) {
  const [width, height] = presets[preset];
  const size = `${width}:${height}`;
  const encode = [
    "-c:v", "libx264",
    "-preset", "ultrafast",
    "-crf", "23",
    "-pix_fmt", "yuv420p",
    "-c:a", "aac",
    "-ar", "44100",
    "-b:a", "128k",
    output
  ];

  if (mode === "scale_fill") {
    return ["-y", "-hide_banner", "-loglevel", "error", "-i", input, "-vf", `scale=${width}:-1,crop=${size},setsar=1,format=yuv420p`, "-map", "0:v:0", "-map", "0:a?", ...encode];
  }
  if (mode === "color") {
    return ["-y", "-hide_banner", "-loglevel", "error", "-i", input, "-vf", `scale=${size}:force_original_aspect_ratio=decrease,pad=${size}:(ow-iw)/2:(oh-ih)/2:color=${color},setsar=1,format=yuv420p`, "-map", "0:v:0", "-map", "0:a?", ...encode];
  }
  if (mode === "none" || mode === "fit") {
    return ["-y", "-hide_banner", "-loglevel", "error", "-i", input, "-vf", `scale=${size}:force_original_aspect_ratio=decrease,setsar=1,format=yuv420p`, "-map", "0:v:0", "-map", "0:a?", ...encode];
  }
  return [
    "-y", "-hide_banner", "-loglevel", "error", "-i", input,
    "-filter_complex",
    `[0:v]split=2[fg][bg];[bg]scale=${size}:force_original_aspect_ratio=increase,crop=${size},gblur=sigma=${blurValue}[b];[fg]scale=${size}:force_original_aspect_ratio=decrease[f];[b][f]overlay=(W-w)/2:(H-h)/2,format=yuv420p[v]`,
    "-map", "[v]", "-map", "0:a?", ...encode
  ];
}

export async function POST(request: Request) {
  let progressJobId: string | undefined;
  try {
    const body = await readJson<Body>(request);
    progressJobId = body.progressJobId;
    if (progressJobId) createResizeProgress(progressJobId, "Đang chuẩn bị resize");
    if (!body.projectId && !body.folderId) return jsonError("Thiếu projectId hoặc folderId");
    const settings = readToolResizeSettings();
    const presetKeys = body.presetKeys?.length ? body.presetKeys : modeToPresets(settings.config.mode);
    const isLocalRequest = Boolean(body.projectId?.startsWith("local-") || body.folderId?.startsWith("local-folder-") || body.videoIds?.some((id) => id.startsWith("local-video-")));
    const localProject = body.projectId ? localGetProject(body.projectId) : null;
    const remote = isLocalRequest ? null : await listSupabaseApprovedVideos(body);
    const videos: ResizeVideo[] = isLocalRequest
      ? (body.folderId
        ? localListApprovedVideosInFolder(body.folderId, body.videoIds)
        : localListApprovedVideos(body.projectId as string, body.videoIds))
      : remote?.videos ?? [];
    if (!videos.length) return jsonError("Chưa có video Win/đã duyệt trong đợt này để resize.");

    const ownerId = body.projectId ?? body.folderId ?? "local";
    const periodKey = isLocalRequest
      ? periodKeyForBody(body)
      : body.periodScope === "week"
        ? videos[0]?.folder?.period_week ?? isoWeek()
        : videos[0]?.folder?.period_date ?? isoDate();
    const appTargets = body.appTags?.length
      ? body.appTags
      : body.appTag
        ? [body.appTag]
        : settings.config.selected_apps?.length
          ? settings.config.selected_apps
          : [settings.config.move_destination || localProject?.slug || remote?.project?.slug || "uploads"];
    const primaryAppTag = appTargets[0] || "uploads";
    const outputRoot = body.outputFolder || settings.config.output_folder || path.join(process.cwd(), ".local-data", "outputs", ownerId, periodKey);
    const dateStamp = resizeDateStamp();
    const coreUser = body.coreUser || settings.config.core_user || "CoreUser";
    const bgStyle = body.mode || settings.config.bg_style || "blur";
    const backgroundColor = body.backgroundColor || settings.config.color_color || "#FEFBE7";
    const blurValue = body.blurValue || settings.config.blur_value || "30";
    const shouldCopyToUnc = body.copyToUnc ?? true;
    const shouldUploadToGcs = body.uploadToGcs ?? Boolean(settings.config.use_gcs);
    const shouldUploadMetaGcs = body.uploadMetaGcs ?? (settings.config.use_meta !== false);
    const shouldUploadGoogleGcs = body.uploadGoogleGcs ?? Boolean(settings.config.use_google);
    await fs.mkdir(outputRoot, { recursive: true });
    const outputs: unknown[] = [];
    const ffmpeg = ffmpegPath();
    const renderedTopDirs = new Map<string, string>();
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "quet-resize-"));

    if (!isLocalRequest && remote?.supabase) {
      let downloaded = 0;
      for (const video of videos) {
        if (video.local_path) continue;
        if (video.source_type !== "supabase") continue;
        downloaded += 1;
        updateResizeProgress(progressJobId, {
          percent: 3 + (downloaded / Math.max(videos.length, 1)) * 7,
          label: "Đang tải video tạm từ Supabase",
          current: video.name,
          completed: downloaded,
          total: videos.length
        });
        const folderName = safeSegment(video.folder?.name || primaryAppTag);
        const destination = path.join(tempRoot, folderName, `${video.id}-${safeSegment(video.name)}`);
        await downloadSupabaseTempFile(remote.supabase, video.drive_file_id, destination, supabaseInputBucket());
        video.local_path = destination;
      }
    }

    const missingSources = videos.filter((video) => !video.local_path || !fsSync.existsSync(video.local_path));
    if (missingSources.length) {
      throw new Error(`Không tìm thấy file nguồn có thể resize: ${missingSources.map((video) => video.name).join(", ")}`);
    }

    const conceptGroups = buildConceptGroups(videos, body, primaryAppTag);
    if (!conceptGroups.length) return jsonError("Chua co concept nao du video Win/da duyet de resize.");

    const renderTotal = Math.max(conceptGroups.reduce((sum, concept) => sum + concept.videos.length * presetKeys.length, 0), 1);
    let renderDone = 0;
    for (const concept of conceptGroups) {
      const conceptName = safeSegment(concept.name);
      const topName = `${dateStamp}_${conceptName}`;
      const finalOutputDir = path.join(outputRoot, topName);
      renderedTopDirs.set(topName, finalOutputDir);
      await fs.mkdir(finalOutputDir, { recursive: true });

      for (const [videoIndex, video] of concept.videos.entries()) {
      if (!video.local_path) continue;
      if (!fsSync.existsSync(video.local_path)) {
        throw new Error(`Không tìm thấy file nguồn: ${video.name}`);
      }
      const durationSec = await probeDuration(video.local_path);
      for (const preset of presetKeys) {
        const dims = presets[preset];
        if (!dims) continue;
        const name = conceptOutputName(conceptName, videoIndex + 1, concept.videos.length, dateStamp, preset, durationSec, coreUser);
        const outPath = path.join(finalOutputDir, name);
        updateResizeProgress(progressJobId, {
          percent: 10 + (renderDone / renderTotal) * 60,
          label: "Đang resize video",
          current: `${conceptName} / ${video.name} / ${preset}`,
          completed: renderDone,
          total: renderTotal
        });
        try {
            await execFileAsync(ffmpeg, ffmpegArgs(video.local_path, outPath, preset, bgStyle, backgroundColor, blurValue), { maxBuffer: 1024 * 1024 * 20, windowsHide: true });
        } catch (error) {
          const message = error instanceof Error ? error.message : "ffmpeg failed";
          throw new Error(`Resize thất bại cho ${video.name} ${preset}: ${message}`);
        }
        if (isLocalRequest) {
          outputs.push(localAddResizeOutput({
            video_id: video.id,
            preset,
            width: dims[0],
            height: dims[1],
            output_name: name,
            destination: "local",
            local_path: outPath
          }));
        } else if (remote?.supabase) {
          const { data, error } = await remote.supabase
            .from("resize_outputs")
            .insert({
              video_id: video.id,
              preset,
              width: dims[0],
              height: dims[1],
              output_name: name,
              output_url: null,
              destination: shouldCopyToUnc ? "unc" : "local"
            })
            .select("*")
            .single();
          if (error) throw error;
          outputs.push(data);
        }
        renderDone += 1;
        updateResizeProgress(progressJobId, {
          percent: 10 + (renderDone / renderTotal) * 60,
          label: "Đang resize video",
          current: `${conceptName} / ${video.name} / ${preset}`,
          completed: renderDone,
          total: renderTotal
        });
      }
    }
    }

    const copiedUncLinks: string[] = [];
    if (shouldCopyToUnc) {
      const copyTotal = Math.max(appTargets.length * Math.max(renderedTopDirs.size, 1), 1);
      let copyDone = 0;
      for (const tag of appTargets) {
        const appConfig = settings.apps.find((app) => app.name === tag);
        if (!appConfig?.folder) continue;
        for (const [topName, sourcePath] of renderedTopDirs) {
          updateResizeProgress(progressJobId, {
            percent: 70 + (copyDone / copyTotal) * 10,
            label: "Đang copy output sang UNC",
            current: `${tag} / ${topName}`,
            completed: copyDone,
            total: copyTotal
          });
          const destinationPath = path.join(appConfig.folder, topName);
          await fs.mkdir(path.dirname(destinationPath), { recursive: true });
          await fs.cp(sourcePath, destinationPath, { recursive: true, force: true });
          copiedUncLinks.push(destinationPath);
          copyDone += 1;
          updateResizeProgress(progressJobId, {
            percent: 70 + (copyDone / copyTotal) * 10,
            label: "Đang copy output sang UNC",
            current: `${tag} / ${topName}`,
            completed: copyDone,
            total: copyTotal
          });
        }
      }
    }

    const gcsLinks: string[] = [];
    if (shouldUploadToGcs) {
      const streams: Array<{ label: string; bucket: string; prefixFor: (tag: string) => string }> = [];
      const metaBucket = settings.config.gcs_streams?.Meta || settings.config.gcs_bucket_global || "";
      const googleBucket = settings.config.gcs_streams?.Google || "";
      if (shouldUploadMetaGcs && metaBucket) {
        streams.push({ label: "Meta", bucket: metaBucket, prefixFor: (tag) => tag });
      }
      if (shouldUploadGoogleGcs && googleBucket) {
        const parent = settings.config.gcs_google_parent_folder || "Application Tools T1";
        streams.push({ label: "YouTube", bucket: googleBucket, prefixFor: (tag) => `${parent}/${tag}` });
      }
      const uploadTotal = Math.max(appTargets.length * streams.length, 1);
      let uploadDone = 0;
      for (const tag of appTargets) {
        for (const stream of streams) {
          updateResizeProgress(progressJobId, {
            percent: 82 + (uploadDone / uploadTotal) * 14,
            label: `Đang upload ${stream.label} GCS/NMS`,
            current: tag,
            completed: uploadDone,
            total: uploadTotal
          });
          const links = await uploadToGcs({
            outputRoot,
            subfolders: Array.from(renderedTopDirs.values()),
            appTag: stream.prefixFor(tag),
            bucket: stream.bucket,
            credentialsPath: settings.config.gcs_credentials_global || ""
          });
          gcsLinks.push(...links.map((link) => `${stream.label}: ${link}`));
          uploadDone += 1;
          updateResizeProgress(progressJobId, {
            percent: 82 + (uploadDone / uploadTotal) * 14,
            label: `Đang upload ${stream.label} GCS/NMS`,
            current: tag,
            completed: uploadDone,
            total: uploadTotal
          });
        }
      }
    }

    updateResizeProgress(progressJobId, { percent: 98, label: "Đang dọn file tạm", current: "Cleanup" });
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
    if (remote?.supabase) {
      await cleanupExpiredSupabaseTempUploads(remote.supabase, { bucket: supabaseInputBucket() }).catch(() => undefined);
    }
    finishResizeProgress(progressJobId);

    return NextResponse.json({
      outputs,
      resizedVideos: videos.length,
      outputRoot,
      outputSubfolders: Array.from(renderedTopDirs.values()),
      copiedUncLinks,
      gcsLinks,
      appTag: primaryAppTag,
      appTags: appTargets,
      bgStyle,
      presetKeys
    });
  } catch (error) {
    failResizeProgress(progressJobId, error instanceof Error ? error.message : "Không thể resize video local");
    return jsonError(error instanceof Error ? error.message : "Không thể resize video local", 500);
  }
}

import fs from "fs";
import path from "path";
import { isoDate, isoWeek, isoWeekFromDateString, slugify } from "@/lib/period";

type LocalProject = {
  id: string;
  name: string;
  slug: string;
  subtitle?: string | null;
  theme_color?: string | null;
  nms_path?: string | null;
  baseline_created_date?: string | null;
  baseline_total?: number;
  baseline_done?: number;
  baseline_failed?: number;
  display_order?: number;
  status?: string;
  created_at?: string;
};

type LocalFolder = {
  id: string;
  project_id: string;
  drive_folder_id: string;
  name: string;
  path: string;
  source_type: string;
  local_path?: string | null;
  period_date: string;
  period_week?: string | null;
  status: string;
  created_at: string;
};

type LocalVideo = {
  id: string;
  folder_id: string;
  drive_file_id: string;
  name: string;
  mime_type?: string | null;
  size_bytes?: number | null;
  source_type: string;
  local_path?: string | null;
  scan_status: string;
  approval_status: string;
  manual_status: string;
  review_comment?: string | null;
  drive_view_link?: string | null;
  drive_preview_link?: string | null;
  thumbnail_url?: string | null;
  duration_sec?: number | null;
  width?: number | null;
  height?: number | null;
  fps?: number | null;
  codec?: string | null;
  has_audio?: boolean | null;
  bitrate_bps?: number | null;
  audio_channels?: number | null;
  scan_results?: LocalScanResult[];
  created_at: string;
};

type LocalScanResult = {
  rule_name: string;
  passed: boolean;
  value: string | null;
  reason: string | null;
  created_at: string;
};

type LocalResizeOutput = {
  id: string;
  video_id: string;
  preset: string;
  width: number;
  height: number;
  output_name: string;
  output_url: string;
  destination: string;
  local_path: string;
  created_at: string;
};

type LocalDb = {
  projects: LocalProject[];
  folders?: LocalFolder[];
  videos?: LocalVideo[];
  resize_outputs?: LocalResizeOutput[];
};

function emptyDb(): LocalDb {
  return { projects: [], folders: [], videos: [], resize_outputs: [] };
}

function dbPath() {
  return path.join(process.cwd(), ".local-data", "db.json");
}

function readDb(): LocalDb {
  const file = dbPath();
  if (!fs.existsSync(file)) {
    return emptyDb();
  }
  try {
    const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw) as LocalDb;
    return {
      projects: parsed.projects ?? [],
      folders: parsed.folders ?? [],
      videos: parsed.videos ?? [],
      resize_outputs: parsed.resize_outputs ?? []
    };
  } catch {
    return emptyDb();
  }
}

function writeDb(db: LocalDb) {
  const file = dbPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(db, null, 2), "utf8");
}

export function localListProjects() {
  const db = readDb();
  const folders = db.folders ?? [];
  const videos = db.videos ?? [];
  const today = isoDate();
  const week = isoWeek();

  return db.projects
    .slice()
    .sort((left, right) => (left.display_order ?? 100) - (right.display_order ?? 100) || left.name.localeCompare(right.name))
    .map((project) => {
      const projectFolders = folders.filter((folder) => folder.project_id === project.id);
      const folderIds = new Set(projectFolders.map((folder) => folder.id));
      const projectVideos = videos.filter((video) => folderIds.has(video.folder_id));
      const total = (project.baseline_total ?? 0) + projectVideos.length;
      const done = (project.baseline_done ?? 0) + projectVideos.filter((video) => video.scan_status === "passed").length;
      const failed = (project.baseline_failed ?? 0) + projectVideos.filter((video) => video.scan_status === "failed").length;
      const todayFolders = projectFolders.filter((folder) => folder.period_date === today);
      const weekFolders = projectFolders.filter((folder) => (folder.period_week ?? isoWeekFromDateString(folder.period_date)) === week);
      return {
        id: project.id,
        name: project.name,
        slug: project.slug,
        display_order: project.display_order ?? 100,
        subtitle: project.subtitle ?? null,
        theme_color: project.theme_color ?? "#2563eb",
        nms_path: project.nms_path ?? project.name,
        baseline_created_date: project.baseline_created_date ?? null,
        status: project.status ?? "active",
        drive_input_folder_id: null,
        drive_output_folder_id: null,
        folder_count: projectFolders.length,
        today_folder_count: todayFolders.length,
        week_folder_count: weekFolders.length,
        video_count: total,
        passed_count: done,
        approved_count: projectVideos.filter((video) => video.approval_status === "approved").length,
        failed_count: failed,
        success_rate: total ? Math.round((done / total) * 100) : 0
      };
    });
}

export function localListFolders() {
  const db = readDb();
  const videos = db.videos ?? [];
  return (db.folders ?? [])
    .slice()
    .sort((left, right) => right.created_at.localeCompare(left.created_at))
    .map((folder) => {
      const folderVideos = videos.filter((video) => video.folder_id === folder.id);
      const project = db.projects.find((item) => item.id === folder.project_id);
      return {
        id: folder.id,
        drive_folder_id: folder.drive_folder_id,
        name: folder.name,
        path: folder.path,
        source_type: folder.source_type,
        local_path: folder.local_path,
        period_date: folder.period_date,
        period_week: folder.period_week ?? isoWeekFromDateString(folder.period_date),
        project: project ? { id: project.id, name: project.name, slug: project.slug } : null,
        status: folder.status,
        created_at: folder.created_at,
        video_count: folderVideos.length,
        scanned_count: folderVideos.filter((video) => video.scan_status !== "not_scanned").length,
        approved_count: folderVideos.filter((video) => video.approval_status === "approved").length,
        failed_count: folderVideos.filter((video) => video.scan_status === "failed").length
      };
    });
}

export function localGetProject(id: string) {
  const project = readDb().projects.find((item) => item.id === id || item.slug === id);
  return project ?? null;
}

export function localGetProjectDetail(id: string) {
  const db = readDb();
  const project = db.projects.find((item) => item.id === id || item.slug === id);
  if (!project) return null;
  const folders = (db.folders ?? [])
    .filter((folder) => folder.project_id === project.id)
    .sort((left, right) => right.created_at.localeCompare(left.created_at))
    .map((folder) => ({
      ...folder,
      videos: (db.videos ?? [])
        .filter((video) => video.folder_id === folder.id)
        .map((video) => ({
          ...video,
          resize_outputs: (db.resize_outputs ?? []).filter((output) => output.video_id === video.id)
        }))
    }));
  return { project, folders };
}

export function localGetFolderDetail(id: string) {
  const db = readDb();
  const folder = (db.folders ?? []).find((item) => item.id === id);
  if (!folder) return null;
  const videos = (db.videos ?? [])
    .filter((video) => video.folder_id === folder.id)
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((video) => ({
      ...video,
      duration_sec: null,
        width: null,
        height: null,
        fps: null,
        codec: null,
        has_audio: null,
        bitrate_bps: null,
        audio_channels: null,
        scan_results: video.scan_results ?? [],
        resize_outputs: (db.resize_outputs ?? []).filter((output) => output.video_id === video.id)
      }));
  return {
    folder: {
      ...folder,
      period_week: folder.period_week ?? isoWeekFromDateString(folder.period_date)
    },
    videos
  };
}

export function localUpsertProject(name: string, options: { nmsPath?: string | null; subtitle?: string | null } = {}) {
  const db = readDb();
  const slug = slugify(name);
  const existing = db.projects.find((project) => project.slug === slug);
  const project: LocalProject = {
    ...(existing ?? {}),
    id: existing?.id ?? `local-${slug}-${Date.now()}`,
    name,
    slug,
    status: "active",
    nms_path: options.nmsPath ?? existing?.nms_path ?? name,
    subtitle: options.subtitle ?? existing?.subtitle ?? null,
    theme_color: existing?.theme_color ?? "#2563eb",
    baseline_total: existing?.baseline_total ?? 0,
    baseline_done: existing?.baseline_done ?? 0,
    baseline_failed: existing?.baseline_failed ?? 0,
    baseline_created_date: existing?.baseline_created_date ?? new Date().toISOString().slice(0, 10),
    display_order: existing?.display_order ?? 100,
    created_at: existing?.created_at ?? new Date().toISOString()
  };

  db.projects = existing ? db.projects.map((item) => item.slug === slug ? project : item) : [...db.projects, project];
  writeDb(db);
  return project;
}

export function localAddImportedFolder(input: {
  projectId: string;
  driveFolderId: string;
  name: string;
  path: string;
  sourceType?: string;
  localPath?: string | null;
  periodDate?: string;
  periodWeek?: string | null;
  status?: string;
  createdAt?: string;
}) {
  const db = readDb();
  const project = db.projects.find((item) => item.id === input.projectId || item.slug === input.projectId);
  if (!project) throw new Error("Local project not found");

  const folderId = `local-folder-${project.slug}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const folder: LocalFolder = {
    id: folderId,
    project_id: project.id,
    drive_folder_id: input.driveFolderId,
    name: input.name,
    path: input.path,
    source_type: input.sourceType ?? "drive_import",
    local_path: input.localPath ?? input.path,
    period_date: input.periodDate ?? isoDate(),
    period_week: input.periodWeek ?? isoWeek(),
    status: input.status ?? "imported",
    created_at: input.createdAt ?? new Date().toISOString()
  };

  db.folders = [...(db.folders ?? []), folder];
  writeDb(db);
  return folder;
}

export function localAddImportedVideo(input: {
  folderId: string;
  driveFileId: string;
  name: string;
  mimeType?: string | null;
  sizeBytes?: number | null;
  sourceType?: string;
  localPath: string;
  driveViewLink?: string | null;
  drivePreviewLink?: string | null;
  thumbnailUrl?: string | null;
  scanStatus?: string;
  approvalStatus?: string;
  manualStatus?: string;
  reviewComment?: string | null;
}) {
  const db = readDb();
  const folder = (db.folders ?? []).find((item) => item.id === input.folderId);
  if (!folder) throw new Error("Local folder not found");

  const videoId = `local-video-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const video: LocalVideo = {
    id: videoId,
    folder_id: folder.id,
    drive_file_id: input.driveFileId,
    name: input.name,
    mime_type: input.mimeType ?? "video/mp4",
    size_bytes: input.sizeBytes ?? null,
    source_type: input.sourceType ?? "drive_import",
    local_path: input.localPath,
    scan_status: input.scanStatus ?? "passed",
    approval_status: input.approvalStatus ?? "approved",
    manual_status: input.manualStatus ?? "win",
    review_comment: input.reviewComment ?? null,
    drive_view_link: input.driveViewLink ?? null,
    drive_preview_link: input.drivePreviewLink ?? null,
    thumbnail_url: input.thumbnailUrl ?? null,
    duration_sec: null,
    width: null,
    height: null,
    fps: null,
    codec: null,
    has_audio: null,
    bitrate_bps: null,
    audio_channels: null,
    scan_results: [],
    created_at: new Date().toISOString()
  };

  db.videos = [...(db.videos ?? []), video];
  writeDb(db);
  return video;
}

export function localAddImportedVideos(input: {
  folderId: string;
  videos: Array<{
    driveFileId: string;
    name: string;
    mimeType?: string | null;
    sizeBytes?: number | null;
    localPath: string;
    driveViewLink?: string | null;
    drivePreviewLink?: string | null;
    thumbnailUrl?: string | null;
  }>;
}) {
  return input.videos.map((video) => localAddImportedVideo({
    folderId: input.folderId,
    driveFileId: video.driveFileId,
    name: video.name,
    mimeType: video.mimeType ?? "video/mp4",
    sizeBytes: video.sizeBytes ?? null,
    localPath: video.localPath,
    driveViewLink: video.driveViewLink,
    drivePreviewLink: video.drivePreviewLink,
    thumbnailUrl: video.thumbnailUrl,
    scanStatus: "passed",
    approvalStatus: "approved",
    manualStatus: "win"
  }));
}

export function localAddUploadedVideo(input: {
  projectId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  localPath: string;
}) {
  const db = readDb();
  const project = db.projects.find((item) => item.id === input.projectId || item.slug === input.projectId);
  if (!project) throw new Error("Local project not found");
  const date = isoDate();
  const week = isoWeek();
  const folderId = `local-folder-${project.slug}-${date}`;
  const folders = db.folders ?? [];
  const existingFolder = folders.find((folder) => folder.id === folderId);
  const folder: LocalFolder = existingFolder ? {
    ...existingFolder,
    period_week: existingFolder.period_week ?? week
  } : {
    id: folderId,
    project_id: project.id,
    drive_folder_id: `local:${project.slug}/${date}`,
    name: `${project.name} / ${date}`,
    path: path.dirname(input.localPath),
    source_type: "local_upload",
    local_path: path.dirname(input.localPath),
    period_date: date,
    period_week: week,
    status: "imported",
    created_at: new Date().toISOString()
  };
  const videoId = `local-video-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const video: LocalVideo = {
    id: videoId,
    folder_id: folder.id,
    drive_file_id: `local:${videoId}`,
    name: input.fileName,
    mime_type: input.mimeType,
    size_bytes: input.sizeBytes,
    source_type: "local_upload",
    local_path: input.localPath,
    scan_status: "not_scanned",
    approval_status: "pending",
    manual_status: "pending",
    review_comment: null,
    drive_view_link: `/api/local/files/${videoId}`,
    drive_preview_link: `/api/local/files/${videoId}`,
    thumbnail_url: null,
    duration_sec: null,
    width: null,
    height: null,
    fps: null,
    codec: null,
    has_audio: null,
    bitrate_bps: null,
    audio_channels: null,
    scan_results: [],
    created_at: new Date().toISOString()
  };

  db.folders = existingFolder ? folders.map((item) => item.id === folder.id ? folder : item) : [...folders, folder];
  db.videos = [...(db.videos ?? []), video];
  writeDb(db);
  return { folder, video };
}

export function localGetVideo(id: string) {
  return (readDb().videos ?? []).find((video) => video.id === id) ?? null;
}

export function localUpdateVideoReview(input: { videoId: string; manualStatus?: string; reviewComment?: string }) {
  const db = readDb();
  const videos = db.videos ?? [];
  const video = videos.find((item) => item.id === input.videoId);
  if (!video) return null;
  const manualStatus = input.manualStatus ?? video.manual_status;
  const approvalStatus =
    manualStatus === "win" ? "approved" :
      manualStatus === "fail" ? "rejected" :
        manualStatus === "needs_fix" || manualStatus === "pending" ? "pending" :
          video.approval_status;
  const next = {
    ...video,
    scan_status: manualStatus === "win" ? "passed" : video.scan_status,
    manual_status: manualStatus,
    approval_status: approvalStatus,
    review_comment: input.reviewComment !== undefined ? input.reviewComment : video.review_comment
  };
  db.videos = videos.map((item) => item.id === input.videoId ? next : item);
  writeDb(db);
  return next;
}

export function localListApprovedVideos(projectId: string, videoIds?: string[]) {
  const db = readDb();
  const project = db.projects.find((item) => item.id === projectId || item.slug === projectId);
  if (!project) throw new Error("Local project not found");
  const folderIds = new Set((db.folders ?? []).filter((folder) => folder.project_id === project.id).map((folder) => folder.id));
  const selected = videoIds?.length ? new Set(videoIds) : null;
  return (db.videos ?? []).filter((video) => {
    if (selected && !selected.has(video.id)) return false;
    return folderIds.has(video.folder_id) && (video.scan_status === "passed" || video.manual_status === "win") && video.approval_status === "approved" && video.local_path;
  });
}

export function localListApprovedVideosInFolder(folderId: string, videoIds?: string[]) {
  const selected = videoIds?.length ? new Set(videoIds) : null;
  return (readDb().videos ?? []).filter((video) => {
    if (video.folder_id !== folderId || !video.local_path) return false;
    if (selected && !selected.has(video.id)) return false;
    return (video.scan_status === "passed" || video.manual_status === "win") && video.approval_status === "approved";
  });
}

export function localListVideosForScan(input: { projectId?: string; folderId?: string; videoIds?: string[] }) {
  const db = readDb();
  const selected = input.videoIds?.length ? new Set(input.videoIds) : null;
  let folderIds: Set<string> | null = null;

  if (input.folderId) {
    folderIds = new Set([input.folderId]);
  } else if (input.projectId) {
    const project = db.projects.find((item) => item.id === input.projectId || item.slug === input.projectId);
    if (!project) throw new Error("Local project not found");
    folderIds = new Set((db.folders ?? []).filter((folder) => folder.project_id === project.id).map((folder) => folder.id));
  }

  return (db.videos ?? []).filter((video) => {
    if (selected && !selected.has(video.id)) return false;
    if (folderIds && !folderIds.has(video.folder_id)) return false;
    return Boolean(video.local_path);
  });
}

export function localApplyVideoScan(input: {
  videoId: string;
  duration_sec: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  codec: string | null;
  has_audio: boolean | null;
  bitrate_bps: number | null;
  audio_channels: number | null;
  scan_status: "passed" | "failed";
  scan_results: LocalScanResult[];
}) {
  const db = readDb();
  let updated: LocalVideo | null = null;
  db.videos = (db.videos ?? []).map((video) => {
    if (video.id !== input.videoId) return video;
    updated = {
      ...video,
      duration_sec: input.duration_sec,
      width: input.width,
      height: input.height,
      fps: input.fps,
      codec: input.codec,
      has_audio: input.has_audio,
      bitrate_bps: input.bitrate_bps,
      audio_channels: input.audio_channels,
      scan_status: input.scan_status,
      approval_status: video.manual_status === "fail" ? "rejected" : video.manual_status === "win" ? "approved" : "pending",
      scan_results: input.scan_results
    };
    return updated;
  });
  writeDb(db);
  return updated;
}

export function localSetVideoApproval(videoIds: string[], approvalStatus: "approved" | "rejected") {
  const db = readDb();
  const selected = new Set(videoIds);
  let updated = 0;
  db.videos = (db.videos ?? []).map((video) => {
    if (!selected.has(video.id)) return video;
    updated += 1;
    return { ...video, approval_status: approvalStatus };
  });
  writeDb(db);
  return updated;
}

export function localMarkVideosPassed(input: { folderId?: string; videoIds?: string[] }) {
  const db = readDb();
  const selected = input.videoIds?.length ? new Set(input.videoIds) : null;
  let updated = 0;
  db.videos = (db.videos ?? []).map((video) => {
    if (input.folderId && video.folder_id !== input.folderId) return video;
    if (selected && !selected.has(video.id)) return video;
    updated += 1;
    return { ...video, scan_status: "passed" };
  });
  writeDb(db);
  return updated;
}

export function localApprovePassedInFolder(folderId: string) {
  const db = readDb();
  let updated = 0;
  db.videos = (db.videos ?? []).map((video) => {
    if (video.folder_id !== folderId || video.scan_status !== "passed") return video;
    updated += 1;
    return { ...video, approval_status: "approved" };
  });
  writeDb(db);
  return updated;
}

export function localAddResizeOutput(output: Omit<LocalResizeOutput, "id" | "created_at" | "output_url"> & { output_url?: string }) {
  const db = readDb();
  const id = `local-output-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const row: LocalResizeOutput = {
    ...output,
    id,
    output_url: output.output_url ?? `/api/local/outputs/${id}`,
    created_at: new Date().toISOString()
  };
  db.resize_outputs = [...(db.resize_outputs ?? []), row];
  writeDb(db);
  return row;
}

export function localGetResizeOutput(id: string) {
  return (readDb().resize_outputs ?? []).find((output) => output.id === id) ?? null;
}

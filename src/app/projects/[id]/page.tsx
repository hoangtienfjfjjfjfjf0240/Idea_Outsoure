"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ChangeEvent, MouseEvent, useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { createClient } from "@supabase/supabase-js";
import { StatusPill } from "@/components/StatusPill";
import { isoDate, isoWeek } from "@/lib/period";

type ResizeOutput = {
  preset: string;
  output_name: string;
  output_url: string;
  destination: string;
};

type ScanResult = {
  rule_name: string;
  passed: boolean;
  value: string | null;
  reason: string | null;
  created_at: string;
};

type Video = {
  id: string;
  drive_file_id: string;
  name: string;
  source_type?: string | null;
  created_at?: string | null;
  size_bytes: number | null;
  duration_sec?: number | null;
  width?: number | null;
  height?: number | null;
  fps?: number | null;
  codec?: string | null;
  has_audio?: boolean | null;
  bitrate_bps?: number | null;
  scan_status: string;
  approval_status: string;
  manual_status: string | null;
  review_comment: string | null;
  drive_preview_link: string | null;
  drive_view_link: string | null;
  thumbnail_url: string | null;
  scan_results?: ScanResult[];
  resize_outputs?: ResizeOutput[];
};

type Folder = {
  id: string;
  name: string | null;
  period_date: string | null;
  period_week: string | null;
  videos: Video[];
};

type Project = {
  id: string;
  name: string;
  slug: string;
  nms_path?: string | null;
};

type UploadState = {
  name: string;
  progress: number;
  status: string;
};

type ResizeProgress = {
  status: "queued" | "running" | "done" | "failed";
  percent: number;
  label: string;
  detail?: string;
  current?: string;
  completed?: number;
  total?: number;
};

type VideoWithFolder = Video & {
  folderId: string;
  folderName: string | null;
  periodDate: string | null;
  periodWeek: string | null;
};

type ManualStatus = "pending" | "win" | "fail" | "needs_fix";
type TimelineFilter = "all" | "today" | "week" | "month" | "range";
type ProjectStage = "check" | "resize";

type IdeaRow = {
  id: string;
  concept: string;
  creativeType: string;
  estimate: string;
  detail: string;
  linkCloud: string;
  comment: string;
  videoId?: string;
  videoIds?: string[];
  extra?: Record<string, string>;
};

type ConceptResizeGroup = {
  id: string;
  name: string;
  videoIds: string[];
};

type ToolResizeSettings = {
  toolDir?: string;
  config?: {
    input_folders?: string[];
    output_folder?: string;
    frames_output_folder?: string;
    mode?: string;
    bg_style?: string;
    color_color?: string;
    blur_value?: string;
    core_user?: string;
    move_option?: string;
    move_destination?: string;
    user_email?: string;
    use_gcs?: boolean;
    gcs_bucket_global?: string;
    gcs_credentials_global?: string;
    gcs_streams?: Record<string, string>;
    gcs_google_parent_folder?: string;
    gcs_google_channels_list?: string[];
    selected_apps?: string[];
    use_meta?: boolean;
    use_google?: boolean;
  };
  apps?: Array<{ name: string; folder: string; pinned: boolean; gcs_bucket?: string; gcs_credentials?: string }>;
  selectedApps?: Array<{ name: string; folder: string; pinned?: boolean; gcs_bucket?: string; gcs_credentials?: string }>;
  selectedApp?: { name: string; folder: string; gcs_bucket?: string; gcs_credentials?: string } | null;
  hasGcsCredentials?: boolean;
};

const quickPresetOptions = [
  { key: "_11", label: "1:1 Square" },
  { key: "_23", label: "2:3 Portrait" },
  { key: "_32", label: "3:2 Landscape" },
  { key: "_34", label: "3:4 Vertical" },
  { key: "_43", label: "4:3 Standard" },
  { key: "_45", label: "4:5 Portrait" },
  { key: "_169", label: "16:9 Wide" },
  { key: "_916", label: "9:16 Story" }
];

function presetKeysForMode(mode?: string) {
  if (mode === "3_sizes") return ["_916", "_169", "_11"];
  if (mode === "4_sizes_meta") return ["_34", "_916", "_45", "_11"];
  return ["_11", "_23", "_32", "_34", "_43", "_45", "_169", "_916"];
}

function formatBytes(value: number | null) {
  if (!value) return "-";
  const units = ["B", "KB", "MB", "GB"];
  let size = value;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  return `${size.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatPeriodDate(value?: string | null) {
  if (!value) return "-";
  const [year, month, day] = value.split("-");
  return day && month && year ? `${day}/${month}/${year}` : value;
}

function formatMonthLabel(value?: string | null) {
  if (!value) return "-";
  const [year, month] = value.split("-");
  return month && year ? `Tháng ${Number(month)} / ${year}` : value;
}

type WeekOption = {
  key: string;
  start: string;
  end: string;
  label: string;
  range: string;
};

function parseDateKey(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function dateKeyFromUtc(date: Date) {
  return date.toISOString().slice(0, 10);
}

function addUtcDays(date: Date, days: number) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function startOfIsoWeekDate(dateKey: string) {
  const date = parseDateKey(dateKey);
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - day + 1);
  return date;
}

function buildWeekOptions(fromDateKey: string, endYear = 2026): WeekOption[] {
  const options: WeekOption[] = [];
  let cursor = startOfIsoWeekDate(fromDateKey);
  const endDate = new Date(Date.UTC(endYear, 11, 31));
  while (cursor <= endDate) {
    const start = dateKeyFromUtc(cursor);
    const rangeEnd = addUtcDays(cursor, 6);
    const end = dateKeyFromUtc(rangeEnd);
    const key = isoWeek(cursor);
    const weekNumber = key.split("-W")[1] ?? key;
    options.push({
      key,
      start,
      end,
      label: `Tuần ${Number(weekNumber)} / ${key.slice(0, 4)}`,
      range: `${formatPeriodDate(start)} - ${formatPeriodDate(end)}`
    });
    cursor = addUtcDays(cursor, 7);
  }
  return options;
}

function failureSummaries(video: { scan_results?: ScanResult[] }, limit = 2) {
  return (video.scan_results ?? [])
    .filter(isVisualChecklistResult)
    .filter((result) => !result.passed)
    .slice(0, limit)
    .map((result) => `${result.rule_name}${result.value ? ` (${result.value})` : ""}`);
}

function isVisualChecklistResult(result: Pick<ScanResult, "rule_name">) {
  const text = result.rule_name.toLowerCase();
  return text.includes("giật") || text.includes("đứng") || text.includes("jitter") || text.includes("chớp") || text.includes("black");
}

function visualChecklistResults(video?: { scan_results?: ScanResult[] } | null) {
  return (video?.scan_results ?? []).filter(isVisualChecklistResult);
}

function summarizeApiFailures(results?: Array<{ failures?: Array<{ ruleName?: string; value?: string | null; reason?: string | null }> }>) {
  const counts = new Map<string, number>();
  for (const result of results ?? []) {
    for (const failure of result.failures ?? []) {
      const label = `${failure.ruleName ?? "Rule lỗi"}${failure.value ? ` (${failure.value})` : ""}`;
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .sort((left, right) => right[1] - left[1])
    .slice(0, 3)
    .map(([label, count]) => `${label}: ${count} video`)
    .join("; ");
}

function formatFailureComment(failures?: Array<{ ruleName?: string; value?: string | null; reason?: string | null }>) {
  const failItems = failures ?? [];
  if (!failItems.length) return "";
  return `[Checklist] ${failItems.map((failure) => {
    const name = failure.ruleName ?? "Lỗi checklist";
    const value = failure.value ? `: ${failure.value}` : "";
    const reason = failure.reason ? ` - ${failure.reason}` : "";
    return `${name}${value}${reason}`;
  }).join("; ")}`;
}

function isAutoChecklistComment(value?: string | null) {
  return Boolean(value?.trim().startsWith("[Checklist]"));
}

function canResizeInWeb(video: Video, isLocalProject: boolean) {
  if (isLocalProject) return true;
  return ["supabase", "local", "local_upload"].includes(video.source_type ?? "");
}

function resizeDateStamp(date = new Date()) {
  return `${String(date.getFullYear()).slice(-2)}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
}

function safeConceptSegment(value: string) {
  return value.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_").trim() || "Concept";
}

function incrementVerInName(name: string, offset: number) {
  const match = /(Ver)(\d+)/i.exec(name);
  if (!match || match.index === undefined) return null;
  return `${name.slice(0, match.index)}${match[1]}${Number(match[2]) + offset}${name.slice(match.index + match[0].length)}`;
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

function previewConceptVideoName(conceptName: string, videoIndex: number, totalVideos: number, coreUser?: string) {
  const cleanName = safeConceptSegment(conceptName);
  if (totalVideos <= 1) return cleanName;
  return incrementVerInName(cleanName, videoIndex - 1) ?? insertVerInName(cleanName, videoIndex, coreUser || "CoreUser");
}

function parseIdeaSheetText(raw: string): IdeaRow[] {
  const lines = raw.split(/\r?\n/).map((line) => line.trimEnd()).filter(Boolean);
  if (!lines.length) return [];
  const cells = lines.map((line) => line.includes("\t") ? line.split("\t") : line.split(","));
  const first = cells[0].join(" ").toLowerCase();
  const startIndex = /concept|creative|estimate|detail|link|comment/.test(first) ? 1 : 0;
  return cells.slice(startIndex).map((cols, index) => ({
    id: `idea-${Date.now()}-${index}`,
    concept: cols[0]?.trim() ?? "",
    creativeType: cols[1]?.trim() ?? "",
    estimate: cols[2]?.trim() ?? "",
    detail: cols[3]?.trim() ?? "",
    linkCloud: cols[4]?.trim() ?? "",
    comment: cols[5]?.trim() ?? "",
    videoId: "",
    videoIds: [],
    extra: {}
  })).filter((row) => row.concept || row.creativeType || row.detail || row.linkCloud);
}

function browserSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error("Thiếu cấu hình Supabase browser env");
  return createClient(url, anonKey);
}

async function uploadToSupabaseStorage(bucket: string, path: string, token: string, file: File) {
  const supabase = browserSupabase();
  const { error } = await supabase.storage.from(bucket).uploadToSignedUrl(path, token, file, {
    contentType: file.type || "video/mp4",
    upsert: true
  });
  if (error) throw error;
}

async function uploadToLocalProject(projectId: string, file: File) {
  const form = new FormData();
  form.append("projectId", projectId);
  form.append("file", file);
  const res = await fetch("/api/local/upload-file", { method: "POST", body: form });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? "Không thể nhập tệp video cục bộ");
  return json;
}

function asVideoWithFolder(video: Video): VideoWithFolder {
  return {
    ...video,
    folderId: "",
    folderName: null,
    periodDate: null,
    periodWeek: null
  };
}

function createBlankIdeaRow(id = `idea-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`): IdeaRow {
  return {
    id,
    concept: "",
    creativeType: "",
    estimate: "",
    detail: "",
    linkCloud: "",
    comment: "",
    videoId: "",
    videoIds: [],
    extra: {}
  };
}

export function ProjectDetailPageView({ stage = "check" }: { stage?: ProjectStage }) {
  const params = useParams<{ id: string }>();
  const [project, setProject] = useState<Project | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [uploads, setUploads] = useState<UploadState[]>([]);
  const [selectedVideo, setSelectedVideo] = useState<VideoWithFolder | null>(null);
  const [selectedVideoIds, setSelectedVideoIds] = useState<Set<string>>(new Set());
  const [comment, setComment] = useState("");
  const [resizePeriodScope, setResizePeriodScope] = useState<"day" | "week">("day");
  const [resizeMode, setResizeMode] = useState("blur");
  const [quickPresets, setQuickPresets] = useState<string[]>(["_916", "_169", "_11"]);
  const [toolSettings, setToolSettings] = useState<ToolResizeSettings | null>(null);
  const [appTag, setAppTag] = useState("");
  const [appTags, setAppTags] = useState<string[]>([]);
  const [outputFolder, setOutputFolder] = useState("");
  const [copyToUnc, setCopyToUnc] = useState(true);
  const [uploadMetaGcs, setUploadMetaGcs] = useState(false);
  const [uploadYoutubeGcs, setUploadYoutubeGcs] = useState(false);
  const [appSearch, setAppSearch] = useState("");
  const [timelineStart, setTimelineStart] = useState("");
  const [timelineEnd, setTimelineEnd] = useState("");
  const [selectedWeekKey, setSelectedWeekKey] = useState(() => isoWeek());
  const [ideaSheetText, setIdeaSheetText] = useState("");
  const [ideaRows, setIdeaRows] = useState<IdeaRow[]>([]);
  const [customColumns, setCustomColumns] = useState<string[]>([]);
  const [showIdeaImport, setShowIdeaImport] = useState(false);
  const [showTimelineTools, setShowTimelineTools] = useState(false);
  const [showPreviewPane, setShowPreviewPane] = useState(false);
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilter>("week");
  const [activeFolderId, setActiveFolderId] = useState("all");
  const [resizeProgress, setResizeProgress] = useState<ResizeProgress | null>(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  async function load() {
    const res = await fetch(`/api/projects/${params.id}`, { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? "Không thể tải thông tin dự án");
    setProject(json.project);
    setFolders(json.folders);
    const flatVideos = flattenVideos(json.folders);
    const validVideoIds = new Set(flatVideos.map((video) => video.id));
    setSelectedVideoIds((current) => new Set([...current].filter((id) => validVideoIds.has(id))));
    setSelectedVideo((current) => {
      if (!flatVideos.length) return null;
      return flatVideos.find((video) => video.id === current?.id) ?? flatVideos[0];
    });
  }

  function flattenVideos(folderRows: Folder[]): VideoWithFolder[] {
    return folderRows.flatMap((folder) => (folder.videos ?? []).map((video) => ({
      ...video,
      folderId: folder.id,
      folderName: folder.name,
      periodDate: folder.period_date,
      periodWeek: folder.period_week
    })));
  }

  useEffect(() => {
    load().catch((error) => setMessage(error.message));
  }, [params.id]);

  useEffect(() => {
    fetch("/api/tool-resize-settings", { cache: "no-store" })
      .then((res) => res.json())
      .then((json: ToolResizeSettings) => {
        setToolSettings(json);
        const configuredApps = json.config?.selected_apps?.length
          ? json.config.selected_apps
          : json.selectedApps?.map((app) => app.name).filter(Boolean) ?? [];
        const fallbackApp = json.config?.move_destination ?? json.selectedApp?.name ?? "";
        const nextAppTags = configuredApps.length ? configuredApps : fallbackApp ? [fallbackApp] : [];
        setAppTags(nextAppTags);
        setAppTag(nextAppTags[0] ?? "");
        setOutputFolder(json.config?.output_folder ?? "");
        setResizeMode(json.config?.bg_style ?? "blur");
        setQuickPresets(presetKeysForMode(json.config?.mode));
        setUploadMetaGcs(Boolean(json.config?.use_gcs && json.config?.use_meta !== false));
        setUploadYoutubeGcs(Boolean(json.config?.use_gcs && json.config?.use_google));
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    setComment(selectedVideo?.review_comment ?? "");
  }, [selectedVideo?.id]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(`quet-idea-sheet:${params.id}`);
      if (saved) setIdeaRows(JSON.parse(saved) as IdeaRow[]);
      const savedColumns = window.localStorage.getItem(`quet-idea-columns:${params.id}`);
      if (savedColumns) setCustomColumns(JSON.parse(savedColumns) as string[]);
    } catch {
      // localStorage is optional; the QC flow still works without it.
    }
  }, [params.id]);

  useEffect(() => {
    try {
      window.localStorage.setItem(`quet-idea-sheet:${params.id}`, JSON.stringify(ideaRows));
      window.localStorage.setItem(`quet-idea-columns:${params.id}`, JSON.stringify(customColumns));
    } catch {
      // Ignore local persistence errors.
    }
  }, [customColumns, ideaRows, params.id]);

  const todayKey = isoDate();
  const weekKey = isoWeek();
  const monthKey = todayKey.slice(0, 7);
  const weekOptions = useMemo(() => buildWeekOptions(todayKey, 2026), [todayKey]);
  const selectedWeek = weekOptions.find((week) => week.key === selectedWeekKey) ?? weekOptions[0];
  const allVideos = useMemo<VideoWithFolder[]>(() => flattenVideos(folders), [folders]);
  const timelineFolders = useMemo(() => folders.filter((folder) => {
    if (timelineFilter === "range" || timelineStart || timelineEnd) {
      if (!folder.period_date) return false;
      if (timelineStart && folder.period_date < timelineStart) return false;
      if (timelineEnd && folder.period_date > timelineEnd) return false;
      return true;
    }
    if (timelineFilter === "today") return folder.period_date === todayKey;
    if (timelineFilter === "week") return folder.period_week === selectedWeekKey;
    if (timelineFilter === "month") return folder.period_date?.startsWith(monthKey);
    return true;
  }), [folders, monthKey, selectedWeekKey, timelineEnd, timelineFilter, timelineStart, todayKey]);
  const activeFolders = useMemo(() => {
    if (activeFolderId === "all") return timelineFolders;
    return timelineFolders.filter((folder) => folder.id === activeFolderId);
  }, [activeFolderId, timelineFolders]);
  const videos = useMemo<VideoWithFolder[]>(() => flattenVideos(activeFolders), [activeFolders]);
  const selectedBulkVideos = useMemo(() => videos.filter((video) => selectedVideoIds.has(video.id)), [selectedVideoIds, videos]);
  const allVideosSelected = videos.length > 0 && videos.every((video) => selectedVideoIds.has(video.id));
  const ideaRowsForView = useMemo<IdeaRow[]>(() => {
    if (ideaRows.length) return ideaRows.map((row) => ({ ...row, extra: row.extra ?? {}, videoIds: row.videoIds ?? (row.videoId ? [row.videoId] : []) }));
    if (!videos.length) return Array.from({ length: 6 }, (_, index) => createBlankIdeaRow(`blank-${index + 1}`));
    return videos.map((video) => ({
      id: `video-${video.id}`,
      concept: video.name,
      creativeType: "Video",
      estimate: "1",
      detail: video.folderName ?? video.periodDate ?? "",
      linkCloud: video.drive_view_link ?? "",
      comment: video.review_comment ?? "",
      videoId: video.id,
      videoIds: [video.id],
      extra: {}
    }));
  }, [ideaRows, videos]);
  const summary = useMemo(() => ({
    total: videos.length,
    passed: videos.filter((video) => video.scan_status === "passed").length,
    failed: videos.filter((video) => video.scan_status === "failed").length,
    approved: videos.filter((video) => video.approval_status === "approved").length,
    outputs: videos.reduce((sum, video) => sum + (video.resize_outputs?.length ?? 0), 0)
  }), [videos]);
  const timelineLabel =
    activeFolderId !== "all"
      ? timelineFolders.find((folder) => folder.id === activeFolderId)?.name ?? "Đợt đã chọn"
      : timelineFilter === "today"
        ? `Hôm nay ${formatPeriodDate(todayKey)}`
        : timelineFilter === "week"
          ? `${selectedWeekKey === weekKey ? "Tuần này" : "Tuần"} ${selectedWeek?.key ?? selectedWeekKey}`
          : timelineFilter === "month"
            ? formatMonthLabel(monthKey)
            : timelineFilter === "range"
              ? `${timelineStart ? formatPeriodDate(timelineStart) : "Từ đầu"} - ${timelineEnd ? formatPeriodDate(timelineEnd) : "hiện tại"}`
            : "Tất cả các đợt";

  useEffect(() => {
    if (activeFolderId !== "all" && !timelineFolders.some((folder) => folder.id === activeFolderId)) {
      setActiveFolderId("all");
    }
  }, [activeFolderId, timelineFolders]);

  useEffect(() => {
    const visibleIds = new Set(videos.map((video) => video.id));
    setSelectedVideoIds((current) => new Set([...current].filter((id) => visibleIds.has(id))));
    setSelectedVideo((current) => videos.find((video) => video.id === current?.id) ?? videos[0] ?? null);
  }, [videos]);

  function applyVideoUpdate(updated: Video) {
    setFolders((current) => current.map((folder) => ({
      ...folder,
      videos: folder.videos.map((video) => video.id === updated.id ? { ...video, ...updated } : video)
    })));
    setSelectedVideo((current) => current?.id === updated.id ? { ...current, ...updated } : current);
  }

  async function uploadVideoFile(file: File) {
    if (params.id.startsWith("local-")) {
      const saved = await uploadToLocalProject(params.id, file);
      return saved.video as Video;
    }

    const sessionRes = await fetch("/api/storage/upload-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId: params.id,
        fileName: file.name,
        mimeType: file.type || "video/mp4",
        sizeBytes: file.size
      })
    });
    const session = await sessionRes.json();
    if (!sessionRes.ok) throw new Error(session.error ?? "Không thể tạo phiên tải lên Google Drive");

    await uploadToSupabaseStorage(session.bucket, session.storagePath, session.token, file);
    const completeRes = await fetch("/api/storage/complete-upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        folderId: session.folder.id,
        bucket: session.bucket,
        storagePath: session.storagePath,
        fileName: file.name,
        mimeType: file.type || "video/mp4",
        sizeBytes: file.size
      })
    });
    const complete = await completeRes.json();
    if (!completeRes.ok) throw new Error(complete.error ?? "Không thể lưu thông tin metadata video");
    return complete.video as Video;
  }

  async function uploadFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []).filter((file) => file.type.startsWith("video/"));
    if (!files.length) return;
    setLoading(true);
    setMessage("");
    try {
      for (const file of files) {
        setUploads((current) => [...current.filter((item) => item.name !== file.name), { name: file.name, progress: 0, status: "Đang nạp..." }]);
        if (params.id.startsWith("local-")) {
          await uploadToLocalProject(params.id, file);
          setUploads((current) => current.map((item) => item.name === file.name ? { ...item, progress: 100, status: "Xong" } : item));
          continue;
        }

        const sessionRes = await fetch("/api/storage/upload-session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            projectId: params.id,
            fileName: file.name,
            mimeType: file.type || "video/mp4",
            sizeBytes: file.size
          })
        });
        const session = await sessionRes.json();
        if (!sessionRes.ok) throw new Error(session.error ?? "Không thể tạo phiên tải lên Google Drive");

        await uploadToSupabaseStorage(session.bucket, session.storagePath, session.token, file);
        const completeRes = await fetch("/api/storage/complete-upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            folderId: session.folder.id,
            bucket: session.bucket,
            storagePath: session.storagePath,
            fileName: file.name,
            mimeType: file.type || "video/mp4",
            sizeBytes: file.size
          })
        });
        const complete = await completeRes.json();
        if (!completeRes.ok) throw new Error(complete.error ?? "Không thể lưu thông tin siêu dữ liệu video");
        setUploads((current) => current.map((item) => item.name === file.name ? { ...item, progress: 100, status: "Đã lưu" } : item));
      }
      await load();
      setMessage("Nhập video hoàn tất. Vui lòng bấm Win cho các video đạt chuẩn, sau đó tiến hành resize các video đã duyệt.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Tải lên thất bại");
    } finally {
      setLoading(false);
      event.target.value = "";
    }
  }

  function setTimelineQuick(filter: Exclude<TimelineFilter, "range">) {
    setTimelineFilter(filter);
    if (filter === "week") setSelectedWeekKey(weekKey);
    setTimelineStart("");
    setTimelineEnd("");
    setActiveFolderId("all");
    setShowTimelineTools(false);
  }

  function selectTimelineWeek(week: WeekOption) {
    setSelectedWeekKey(week.key);
    setTimelineFilter("week");
    setTimelineStart("");
    setTimelineEnd("");
    setActiveFolderId("all");
    setShowTimelineTools(false);
  }

  function shiftTimelineMode(direction: -1 | 1) {
    if (timelineFilter === "week" && weekOptions.length) {
      const currentIndex = Math.max(0, weekOptions.findIndex((week) => week.key === selectedWeekKey));
      const nextIndex = Math.min(Math.max(currentIndex + direction, 0), weekOptions.length - 1);
      selectTimelineWeek(weekOptions[nextIndex]);
      return;
    }
    const modes: Exclude<TimelineFilter, "range">[] = ["today", "week", "month", "all"];
    const currentMode = timelineFilter === "range" ? "week" : timelineFilter;
    const currentIndex = modes.indexOf(currentMode);
    const nextMode = modes[(currentIndex + direction + modes.length) % modes.length];
    setTimelineQuick(nextMode);
  }

  function importIdeaRows() {
    const rows = parseIdeaSheetText(ideaSheetText);
    if (!rows.length) {
      setMessage("Chưa đọc được dữ liệu sheet. Hãy copy các cột Concept, Creative Type, Estimate, Detail, Link Cloud từ Google Sheet rồi dán lại.");
      return;
    }
    setIdeaRows(rows);
    setMessage(`Đã nạp ${rows.length} idea vào bảng QC song song.`);
  }

  function updateIdeaRowField(rowId: string, field: keyof Omit<IdeaRow, "id" | "videoIds">, value: string) {
    setIdeaRows((current) => {
      const base = current.length ? current : ideaRowsForView;
      return base.map((row) => row.id === rowId ? { ...row, [field]: value } : row);
    });
  }

  function updateIdeaRowExtra(rowId: string, column: string, value: string) {
    setIdeaRows((current) => {
      const base = current.length ? current : ideaRowsForView;
      return base.map((row) => row.id === rowId ? { ...row, extra: { ...(row.extra ?? {}), [column]: value } } : row);
    });
  }

  function addIdeaRow() {
    setIdeaRows((current) => [...(current.length ? current : ideaRowsForView), createBlankIdeaRow()]);
  }

  function addIdeaColumn() {
    const label = window.prompt("Tên cột mới", `Cột ${customColumns.length + 1}`)?.trim();
    if (!label) return;
    setCustomColumns((current) => current.includes(label) ? current : [...current, label]);
  }

  function removeIdeaColumn(column: string) {
    setCustomColumns((current) => current.filter((item) => item !== column));
    setIdeaRows((current) => {
      const base = current.length ? current : ideaRowsForView;
      return base.map((row) => {
        const nextExtra = { ...(row.extra ?? {}) };
        delete nextExtra[column];
        return { ...row, extra: nextExtra };
      });
    });
  }

  function removeIdeaRowVideo(rowId: string, videoId: string, event: MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    const removedVideo = videos.find((video) => video.id === videoId);
    const removedLinks = [removedVideo?.drive_view_link, removedVideo?.drive_preview_link].filter(Boolean);
    const currentRow = ideaRowsForView.find((row) => row.id === rowId);
    const currentRowIds = currentRow ? [...(currentRow.videoIds ?? []), ...(currentRow.videoId ? [currentRow.videoId] : [])].filter(Boolean) : [];
    const nextSelectedVideo = videos.find((video) => currentRowIds.filter((id) => id !== videoId).includes(video.id)) ?? null;
    setIdeaRows((current) => {
      const base = current.length ? current : ideaRowsForView;
      return base.map((row) => {
        if (row.id !== rowId) return row;
        const currentIds = [...(row.videoIds ?? []), ...(row.videoId ? [row.videoId] : [])].filter(Boolean);
        const nextIds = Array.from(new Set(currentIds)).filter((id) => id !== videoId);
        const nextLinkCloud = row.linkCloud
          .split(/\r?\n/)
          .map((item) => item.trim())
          .filter(Boolean)
          .filter((item) => !removedLinks.includes(item))
          .join("\n");
        return {
          ...row,
          videoId: nextIds[0] ?? "",
          videoIds: nextIds,
          linkCloud: nextLinkCloud
        };
      });
    });
    if (selectedVideo?.id === videoId) {
      setSelectedVideo(nextSelectedVideo);
    }
  }

  function getIdeaRowVideoIds(row: IdeaRow, index: number) {
    const ids = [...(row.videoIds ?? []), ...(row.videoId ? [row.videoId] : [])].filter(Boolean);
    if (!ids.length && !ideaRows.length && videos[index]) ids.push(videos[index].id);
    return Array.from(new Set(ids));
  }

  function getIdeaRowVideos(row: IdeaRow, index: number) {
    return getIdeaRowVideoIds(row, index)
      .map((videoId) => videos.find((video) => video.id === videoId))
      .filter((video): video is VideoWithFolder => Boolean(video));
  }

  function getConceptName(row: IdeaRow, index: number) {
    const fallbackVideo = getIdeaRowVideos(row, index)[0];
    return safeConceptSegment(row.concept || row.detail || fallbackVideo?.name || `Concept ${index + 1}`);
  }

  function getConceptFolderPreview(row: IdeaRow, index: number) {
    return `${resizeDateStamp()}_${getConceptName(row, index)}`;
  }

  function getConceptStats(rowVideos: VideoWithFolder[]) {
    const passed = rowVideos.filter((video) => video.scan_status === "passed" || video.manual_status === "win").length;
    const approved = rowVideos.filter((video) => video.approval_status === "approved").length;
    const failed = rowVideos.filter((video) => video.scan_status === "failed" || video.manual_status === "fail" || video.manual_status === "needs_fix").length;
    const ready = rowVideos.length > 0 && rowVideos.every((video) => (video.scan_status === "passed" || video.manual_status === "win") && video.approval_status === "approved" && canResizeInWeb(video, isLocal));
    const label = !rowVideos.length ? "Chưa có video" : ready ? "Sẵn sàng resize" : failed ? "Cần sửa" : passed === rowVideos.length ? "Chờ duyệt concept" : "Đang QC";
    return { total: rowVideos.length, passed, approved, failed, ready, label };
  }

  function buildConceptGroupFromRow(row: IdeaRow, index: number, requireReady = false): ConceptResizeGroup | null {
    const rowVideos = getIdeaRowVideos(row, index);
    const stats = getConceptStats(rowVideos);
    if (!rowVideos.length) return null;
    if (requireReady && !stats.ready) return null;
    return {
      id: row.id,
      name: getConceptName(row, index),
      videoIds: rowVideos.map((video) => video.id)
    };
  }

  function buildApprovedConceptResizeGroups() {
    return ideaRowsForView
      .map((row, index) => buildConceptGroupFromRow(row, index, true))
      .filter((group): group is ConceptResizeGroup => Boolean(group));
  }

  async function reviewConcept(row: IdeaRow, index: number, manualStatus: ManualStatus, event: MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    const rowVideos = getIdeaRowVideos(row, index);
    if (!rowVideos.length) {
      setMessage("Concept này chưa có video để duyệt.");
      return;
    }
    setLoading(true);
    setMessage("");
    try {
      let updatedCount = 0;
      for (const video of rowVideos) {
        const res = await fetch("/api/videos/review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            videoId: video.id,
            manualStatus,
            reviewComment: row.comment || video.review_comment || ""
          })
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Không thể cập nhật QC concept");
        applyVideoUpdate(json.video);
        updatedCount += 1;
      }
      await load();
      const label = manualStatus === "win" ? "Win" : manualStatus === "fail" ? "Fail" : manualStatus === "needs_fix" ? "Cần sửa" : "Reset";
      setMessage(`Đã đánh dấu concept "${getConceptName(row, index)}" là ${label} cho ${updatedCount} video.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể cập nhật QC concept");
    } finally {
      setLoading(false);
    }
  }

  async function scanConcept(row: IdeaRow, index: number, event: MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    const videoIds = getIdeaRowVideoIds(row, index);
    if (!videoIds.length) {
      setMessage("Concept này chưa có video để quét checklist.");
      return;
    }
    setLoading(true);
    setMessage("");
    try {
      const res = await fetch("/api/scan-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: params.id, videoIds })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Quét checklist concept thất bại");
      await load();
      applyScanCommentsToIdeaRows(json.results);
      setMessage(`Đã quét concept "${getConceptName(row, index)}": PASS ${json.passed ?? 0}, lỗi ${json.failed ?? 0}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Quét checklist concept thất bại");
    } finally {
      setLoading(false);
    }
  }

  async function uploadIdeaRowVideo(rowId: string, event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []).filter((item) => item.type.startsWith("video/") || /\.(mp4|mov|m4v|webm|avi|mkv)$/i.test(item.name));
    if (!files.length) return;
    setLoading(true);
    setMessage("");
    try {
      const uploadedVideos: Video[] = [];
      for (const file of files) {
        setUploads((current) => [...current.filter((item) => item.name !== file.name), { name: file.name, progress: 0, status: "Đang nạp..." }]);
        const uploaded = await uploadVideoFile(file);
        uploadedVideos.push(uploaded);
        setUploads((current) => current.map((item) => item.name === file.name ? { ...item, progress: 100, status: "Đã lưu" } : item));
      }
      setIdeaRows((current) => {
        const base = current.length ? current : ideaRowsForView;
        return base.map((row) => row.id === rowId ? {
          ...row,
          concept: row.concept || files[0].name,
          linkCloud: Array.from(new Set([
            ...row.linkCloud.split(/\r?\n/).map((item) => item.trim()).filter(Boolean),
            ...uploadedVideos.map((video) => video.drive_view_link ?? video.drive_preview_link ?? "").filter(Boolean)
          ])).join("\n"),
          videoId: row.videoId || uploadedVideos[0]?.id || "",
          videoIds: Array.from(new Set([
            ...(row.videoIds ?? []),
            ...(row.videoId ? [row.videoId] : []),
            ...uploadedVideos.map((video) => video.id)
          ]))
        } : row);
      });
      if (uploadedVideos[0]) {
        setSelectedVideo(asVideoWithFolder(uploadedVideos[0]));
        setShowPreviewPane(true);
      }
      await load();
      setUploads([]);
      setMessage(`Đã upload và map ${uploadedVideos.length} video vào dòng idea.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Tải video vào dòng idea thất bại");
    } finally {
      setLoading(false);
      event.target.value = "";
    }
  }

  function applyScanCommentsToIdeaRows(results?: Array<{ videoId?: string; scanStatus?: string; failures?: Array<{ ruleName?: string; value?: string | null; reason?: string | null }> }>) {
    if (!results?.length) return;
    const resultByVideoId = new Map(results.filter((item) => item.videoId).map((item) => [item.videoId as string, item]));
    setIdeaRows((current) => {
      const base = current.length ? current : ideaRowsForView;
      return base.map((row, index) => {
        const videoIds = getIdeaRowVideoIds(row, index);
        const failures = videoIds.flatMap((videoId) => resultByVideoId.get(videoId)?.failures ?? []);
        const nextComment = formatFailureComment(failures);
        if (nextComment) return { ...row, videoId: videoIds[0] ?? "", videoIds, comment: nextComment };
        if (isAutoChecklistComment(row.comment)) return { ...row, videoId: videoIds[0] ?? "", videoIds, comment: "" };
        return { ...row, videoId: videoIds[0] ?? "", videoIds };
      });
    });
  }

  function clearIdeaRows() {
    setIdeaRows([]);
    setCustomColumns([]);
    setIdeaSheetText("");
  }

  async function saveReview(videoId: string, manualStatus?: ManualStatus) {
    const res = await fetch("/api/videos/review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ videoId, manualStatus, reviewComment: comment })
    });
    const json = await res.json();
    if (!res.ok) {
      setMessage(json.error ?? "Không thể lưu kết quả đánh giá");
      return;
    }
    applyVideoUpdate(json.video);
    setMessage(manualStatus === "win" ? "Đã đánh dấu QC Win thủ công. Video chỉ sẵn sàng resize khi không phát hiện giật hình/chớp đen." : manualStatus ? "Trạng thái đánh giá đã được cập nhật." : "Phản hồi nhận xét đã được lưu.");
  }

  async function reviewVideos(videoIds: string[], manualStatus: ManualStatus) {
    if (!videoIds.length) {
      setMessage("Chọn ít nhất một video để đánh giá nhanh.");
      return;
    }
    setLoading(true);
    setMessage("");
    try {
      let updatedCount = 0;
      for (const videoId of videoIds) {
        const video = videos.find((item) => item.id === videoId);
        const res = await fetch("/api/videos/review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            videoId,
            manualStatus,
            reviewComment: videoId === selectedVideo?.id ? comment : video?.review_comment ?? ""
          })
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Không thể cập nhật đánh giá video");
        applyVideoUpdate(json.video);
        updatedCount += 1;
      }
      await load();
      const label = manualStatus === "win" ? "QC Win" : manualStatus === "fail" ? "Fail" : manualStatus === "needs_fix" ? "Cần sửa" : "Reset";
      setMessage(`Đã cập nhật ${updatedCount} video sang trạng thái ${label}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể cập nhật đánh giá video");
    } finally {
      setLoading(false);
    }
  }

  async function markAllOk() {
    await reviewVideos(videos.map((video) => video.id), "win");
  }

  async function scanProjectChecklist() {
    const videoIds = selectedVideoIds.size ? [...selectedVideoIds] : videos.map((video) => video.id);
    if (!videoIds.length) {
      setMessage("Chưa có video trong đợt đang chọn để quét checklist.");
      return;
    }
    setLoading(true);
    setMessage("");
    try {
      const res = await fetch("/api/scan-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: params.id, videoIds })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Quét checklist thất bại");
      await load();
      applyScanCommentsToIdeaRows(json.results);
      const reasonText = summarizeApiFailures(json.results);
      setMessage(`Quét hoàn tất: ${json.scanned ?? 0} video. ĐẠT: ${json.passed ?? 0}, LỖI: ${json.failed ?? 0}.${reasonText ? ` Lý do chính: ${reasonText}.` : ""}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Quét checklist thất bại");
    } finally {
      setLoading(false);
    }
  }

  async function approvePassedProject() {
    const videoIds = videos.filter((video) => video.scan_status === "passed").map((video) => video.id);
    if (!videoIds.length) {
      setMessage("Không tìm thấy video nào ở trạng thái PASS để thực hiện duyệt.");
      return;
    }
    setLoading(true);
    setMessage("");
    try {
      const res = await fetch("/api/videos/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoIds })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Không thể duyệt các video đã quét PASS");
      await load();
      setMessage(`Đã duyệt ${json.updated ?? videoIds.length} video trạng thái PASS.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể duyệt các video đã quét PASS");
    } finally {
      setLoading(false);
    }
  }

  function createProgressJobId(prefix: string) {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function pollResizeProgress(jobId: string) {
    const interval = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/local/resize-progress/${jobId}`, { cache: "no-store" });
        if (!res.ok) return;
        const json = await res.json() as ResizeProgress;
        setResizeProgress(json);
        if (json.status === "done" || json.status === "failed") {
          window.clearInterval(interval);
        }
      } catch {
        // Keep the current progress state if a polling tick fails.
      }
    }, 700);
    return interval;
  }

  async function resizeApprovedLocal() {
    const conceptGroups = buildApprovedConceptResizeGroups();
    const resizeVideoIds = Array.from(new Set(conceptGroups.flatMap((concept) => concept.videoIds)));
    if (!conceptGroups.length || !resizeVideoIds.length) {
      setMessage("Chưa có concept nào đủ Win/đã duyệt trong bộ lọc hiện tại để resize.");
      return;
    }
    const progressJobId = createProgressJobId("resize");
    const progressPoller = pollResizeProgress(progressJobId);
    setResizeProgress({ status: "running", percent: 1, label: "Đang chuẩn bị resize" });
    setLoading(true);
    setMessage("");
    try {
      const res = await fetch("/api/local/resize-project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: params.id,
          videoIds: resizeVideoIds,
          concepts: conceptGroups,
          presetKeys: quickPresets,
          mode: resizeMode,
          periodScope: resizePeriodScope,
          outputFolder: outputFolder || undefined,
          appTag: selectedAppNames[0] || undefined,
          appTags: selectedAppNames.length ? selectedAppNames : undefined,
          coreUser: toolSettings?.config?.core_user,
          copyToUnc,
          uploadToGcs: uploadMetaGcs || uploadYoutubeGcs,
          uploadMetaGcs,
          uploadGoogleGcs: uploadYoutubeGcs,
          backgroundColor: toolSettings?.config?.color_color,
          blurValue: toolSettings?.config?.blur_value,
          progressJobId
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Chạy render resize video thất bại");
      await load();
      const uncText = json.copiedUncLinks?.length ? ` Sao chép UNC thành công: ${json.copiedUncLinks.length} folder.` : "";
      const gcsText = json.gcsLinks?.length ? ` Tải lên GCS: ${json.gcsLinks.length} liên kết.` : "";
      setResizeProgress({ status: "done", percent: 100, label: "Hoàn tất resize/upload", detail: `Tạo ${json.outputs?.length ?? 0} file đầu ra` });
      setMessage(`Hoàn tất ${conceptGroups.length} concept: tạo ${json.outputs?.length ?? 0} file đầu ra. Thư mục xuất: ${json.outputRoot}.${uncText}${gcsText}`);
    } catch (error) {
      setResizeProgress({ status: "failed", percent: 100, label: "Resize/upload thất bại", detail: error instanceof Error ? error.message : "Chạy render resize video thất bại" });
      setMessage(error instanceof Error ? error.message : "Chạy render resize video thất bại");
    } finally {
      window.clearInterval(progressPoller);
      setLoading(false);
    }
  }

  async function uploadGcsOnly(source: "output" | "input", stream?: "meta" | "youtube") {
    if (!selectedAppNames.length) {
      setMessage("Chưa chọn app UNC/NMS.");
      return;
    }
    const useMeta = stream ? stream === "meta" : uploadMetaGcs;
    const useYoutube = stream ? stream === "youtube" : uploadYoutubeGcs;
    if (!useMeta && !useYoutube) {
      setMessage("Chưa chọn luồng Meta GCS hoặc YouTube GCS.");
      return;
    }
    const progressJobId = createProgressJobId("gcs");
    const progressPoller = pollResizeProgress(progressJobId);
    setResizeProgress({ status: "running", percent: 1, label: "Đang chuẩn bị upload GCS/NMS" });
    setLoading(true);
    setMessage("");
    try {
      const folderNames = activeFolders
        .map((folder) => folder.name)
        .filter((name): name is string => Boolean(name));
      const res = await fetch("/api/local/gcs-upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source,
          appTags: selectedAppNames,
          outputRoot: outputFolder || toolSettings?.config?.output_folder || undefined,
          folderNames: source === "output" ? folderNames : undefined,
          uploadMetaGcs: useMeta,
          uploadGoogleGcs: useYoutube,
          progressJobId
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Upload GCS/NMS thất bại");
      setResizeProgress({ status: "done", percent: 100, label: "Upload GCS/NMS hoàn tất", detail: `${json.links?.length ?? 0} liên kết` });
      setMessage(`${source === "input" ? "Direct upload input" : "Re-upload output"} hoàn tất: ${json.links?.length ?? 0} liên kết GCS/NMS.`);
    } catch (error) {
      setResizeProgress({ status: "failed", percent: 100, label: "Upload GCS/NMS thất bại", detail: error instanceof Error ? error.message : "Upload GCS/NMS thất bại" });
      setMessage(error instanceof Error ? error.message : "Upload GCS/NMS thất bại");
    } finally {
      window.clearInterval(progressPoller);
      setLoading(false);
    }
  }

  function selectVideo(video: VideoWithFolder) {
    setSelectedVideo(video);
    setShowPreviewPane(true);
  }

  function toggleVideoSelection(videoId: string) {
    setSelectedVideoIds((current) => {
      const next = new Set(current);
      if (next.has(videoId)) next.delete(videoId);
      else next.add(videoId);
      return next;
    });
  }

  function toggleAllVideoSelection() {
    setSelectedVideoIds((current) => {
      if (videos.length > 0 && videos.every((video) => current.has(video.id))) return new Set();
      return new Set(videos.map((video) => video.id));
    });
  }

  async function quickReview(video: VideoWithFolder, manualStatus: ManualStatus, event: MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    await reviewVideos([video.id], manualStatus);
  }

  function toggleQuickPreset(preset: string) {
    setQuickPresets((current) => current.includes(preset) ? current.filter((item) => item !== preset) : [...current, preset]);
  }

  function setSingleAppTarget(tag: string) {
    setAppTag(tag);
    setAppTags(tag ? [tag] : []);
  }

  function toggleAppTarget(tag: string) {
    setAppTags((current) => {
      const base = current.length ? current : appTag ? [appTag] : [];
      const next = base.includes(tag) ? base.filter((item) => item !== tag) : [...base, tag];
      setAppTag(next[0] ?? "");
      return next;
    });
  }

  function selectConfiguredApps() {
    const configuredApps = toolSettings?.config?.selected_apps?.length
      ? toolSettings.config.selected_apps
      : toolSettings?.selectedApps?.map((app) => app.name) ?? [];
    setAppTags(configuredApps);
    setAppTag(configuredApps[0] ?? "");
  }

  function selectVisibleApps() {
    const names = visibleToolApps.map((app) => app.name);
    setAppTags(names);
    setAppTag(names[0] ?? "");
  }

  function clearAppTargets() {
    setAppTags([]);
    setAppTag("");
  }

  function setUploadToGcs(checked: boolean) {
    setUploadMetaGcs(checked && Boolean(metaBucket));
    setUploadYoutubeGcs(checked && Boolean(googleBucket));
  }

  function suggestOutputFolder() {
    const appName = selectedAppNames[0] || project?.slug || "Output";
    const now = new Date();
    const pad = (value: number) => String(value).padStart(2, "0");
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
    const desktop = toolSettings?.toolDir?.replace(/[\\/]tool_resize[\\/]?$/i, "") || "C:\\Users\\Admin\\Desktop";
    setOutputFolder(`${desktop}\\${appName}\\${stamp}`);
  }

  const selectedFolderId = selectedVideo?.folderId ?? folders[0]?.id;
  const isLocal = params.id.startsWith("local-");
  const conceptSummaries = ideaRowsForView.map((row, index) => ({
    row,
    index,
    name: getConceptName(row, index),
    videos: getIdeaRowVideos(row, index),
    stats: getConceptStats(getIdeaRowVideos(row, index))
  }));
  const conceptTotal = conceptSummaries.filter((item) => item.videos.length || item.row.concept || item.row.detail || item.row.linkCloud).length;
  const conceptReadyCount = conceptSummaries.filter((item) => item.stats.ready).length;
  const conceptFailCount = conceptSummaries.filter((item) => item.stats.failed > 0).length;
  const approvedConceptGroups = buildApprovedConceptResizeGroups();
  const immediateResizeCount = approvedConceptGroups.reduce((sum, concept) => sum + concept.videoIds.length, 0);
  const canRunImmediateResize = approvedConceptGroups.length > 0 && quickPresets.length > 0;
  const tempStoragePolicy = "Supabase tạm 7 ngày · bản chính lưu UNC/NMS sau resize";
  const pendingReview = videos.filter((video) => (video.manual_status ?? "pending") === "pending").length;
  const scanPassedCount = videos.filter((video) => video.scan_status === "passed").length;
  const reviewFailed = videos.filter((video) => video.manual_status !== "win" && (video.scan_status === "failed" || video.manual_status === "fail" || video.manual_status === "needs_fix")).length;
  const selectedAppNames = appTags.length ? appTags : appTag ? [appTag] : [];
  const selectedToolApps = toolSettings?.apps?.filter((app) => selectedAppNames.includes(app.name)) ?? [];
  const appSearchQuery = appSearch.trim().toLowerCase();
  const visibleToolApps = (toolSettings?.apps ?? []).filter((app) => {
    if (!appSearchQuery) return true;
    return [app.name, app.folder].filter(Boolean).join(" ").toLowerCase().includes(appSearchQuery);
  });
  const appLabel = selectedAppNames.length ? `${selectedAppNames.length} app` : "chưa chọn app";
  const selectedToolApp = selectedToolApps[0] ?? toolSettings?.selectedApp ?? null;
  const effectiveOutputFolder = outputFolder || toolSettings?.config?.output_folder || "";
  const metaBucket = toolSettings?.config?.gcs_streams?.Meta || toolSettings?.config?.gcs_bucket_global || selectedToolApp?.gcs_bucket || "";
  const googleBucket = toolSettings?.config?.gcs_streams?.Google || "";
  const metaReady = Boolean(metaBucket && (toolSettings?.hasGcsCredentials || selectedToolApp?.gcs_credentials));
  const youtubeReady = Boolean(googleBucket && (toolSettings?.hasGcsCredentials || selectedToolApp?.gcs_credentials));
  const activeBuckets = [
    toolSettings?.config?.use_meta !== false && metaBucket ? `Meta: ${metaBucket}` : "",
    toolSettings?.config?.use_google && googleBucket ? `YouTube: ${googleBucket}` : ""
  ].filter(Boolean);
  const effectiveGcsBucket = activeBuckets.join(" / ") || metaBucket;
  const gcsConfigured = Boolean(metaReady || youtubeReady);
  const uploadToGcs = uploadMetaGcs || uploadYoutubeGcs;
  const isCheckStage = stage === "check";
  const isResizeStage = stage === "resize";
  const resizeChecklist = [
    { label: "Concept Sẵn Resize", value: conceptReadyCount, ready: conceptReadyCount > 0 },
    { label: "Kích Thước Xuất", value: quickPresets.length, ready: quickPresets.length > 0 },
    { label: "Kỳ báo cáo", value: resizePeriodScope === "day" ? "Ngày" : "Tuần", ready: true },
    { label: "Folder Đích", value: outputFolder ? "Đã đặt" : "-", ready: Boolean(outputFolder) },
    { label: "App UNC/NMS", value: selectedAppNames.length || "-", ready: selectedAppNames.length > 0 }
  ];

  return (
    <>
      <div className="project-header">
        <div>
          <Link className="back-link" href="/">Dashboard</Link>
          <h1>{project?.name ?? "Dự án"}</h1>
        </div>
        <div className="header-actions">
          {selectedFolderId ? <Link href={`/folders/${selectedFolderId}`}>Mở Batch Đang Chọn</Link> : null}
        </div>
      </div>

      <nav className="workflow-stepper" aria-label="Quy trình QC và resize">
        <Link className={`workflow-step-link ${isCheckStage ? "is-active" : ""}`} href={`/projects/${params.id}/check`}>
          <span>1</span>
          <strong>Checklist QC</strong>
          <small>Quét AI, Win/Fail, comment</small>
        </Link>
        <Link className={`workflow-step-link ${isResizeStage ? "is-active" : ""}`} href={`/projects/${params.id}/resize`}>
          <span>2</span>
          <strong>Resize Upload</strong>
          <small>UNC, Meta GCS, YouTube GCS</small>
        </Link>
      </nav>

      <section className={`workflow-split ${isResizeStage ? "resize-stage-only" : "check-stage-only"}`}>
        {isCheckStage ? (
        <div className="workflow-part checklist-part">
          <div className="workflow-part-head">
            <div>
              <span className="stage-kicker">Phần 1</span>
              <h2>Checklist, AI đánh giá và QC theo concept</h2>
              <p>Mỗi dòng concept chứa một hoặc nhiều video. Duyệt concept để đưa cả nhóm sang resize/NMS.</p>
            </div>
            <span className="stage-status">{timelineLabel}</span>
          </div>

          <div className="checklist-layout">
            <aside className="period-filter-panel">
              <div className="period-filter-head">
                <span>Timeline</span>
                <strong>{timelineFolders.length} đợt</strong>
              </div>
              <div className="period-quick-grid">
                {[
                  { key: "today", label: "Hôm nay" },
                  { key: "week", label: "Tuần này" },
                  { key: "month", label: "Tháng này" },
                  { key: "all", label: "Tất cả" }
                ].map((item) => (
                  <button
                    key={item.key}
                    className={timelineFilter === item.key ? "is-active" : ""}
                    onClick={() => setTimelineQuick(item.key as Exclude<TimelineFilter, "range">)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <button className="timeline-toggle" onClick={() => setShowTimelineTools((current) => !current)}>
                {showTimelineTools ? "Ẩn timeline" : "Mở timeline"}
              </button>
              {showTimelineTools ? (
              <>
              <div className="date-range-filter">
                <label>
                  Từ ngày
                  <input
                    type="date"
                    value={timelineStart}
                    onChange={(event) => {
                      setTimelineStart(event.target.value);
                      setTimelineFilter("range");
                      setActiveFolderId("all");
                    }}
                  />
                </label>
                <label>
                  Đến ngày
                  <input
                    type="date"
                    value={timelineEnd}
                    onChange={(event) => {
                      setTimelineEnd(event.target.value);
                      setTimelineFilter("range");
                      setActiveFolderId("all");
                    }}
                  />
                </label>
                <button onClick={() => setTimelineQuick("all")}>Xóa lọc ngày</button>
              </div>
              <div className="period-context">
                <span>{formatPeriodDate(todayKey)}</span>
                <span>{weekKey}</span>
                <span>{formatMonthLabel(monthKey)}</span>
              </div>
              <div className="batch-list">
                <button className={activeFolderId === "all" ? "is-active" : ""} onClick={() => setActiveFolderId("all")}>
                  <strong>Tất cả trong bộ lọc</strong>
                  <span>{timelineFolders.reduce((sum, folder) => sum + folder.videos.length, 0)} video</span>
                </button>
                {timelineFolders.map((folder) => {
                  const passedCount = folder.videos.filter((video) => video.scan_status === "passed").length;
                  const approvedCount = folder.videos.filter((video) => video.approval_status === "approved").length;
                  return (
                    <button key={folder.id} className={activeFolderId === folder.id ? "is-active" : ""} onClick={() => setActiveFolderId(folder.id)}>
                      <strong>{folder.name ?? formatPeriodDate(folder.period_date)}</strong>
                      <span>{formatPeriodDate(folder.period_date)} · {folder.period_week ?? "Chưa có tuần"}</span>
                      <small>{folder.videos.length} video · PASS {passedCount} · Win {approvedCount}</small>
                    </button>
                  );
                })}
                {!timelineFolders.length ? <p className="muted">Chưa có đợt input nào trong bộ lọc này.</p> : null}
              </div>
              </>
              ) : (
                <div className="timeline-current">
                  <strong>{timelineLabel}</strong>
                  <span>{videos.length} video</span>
                </div>
              )}
            </aside>

            <div className="checklist-main">
              <div className="timeline-bar-wrap">
                <div className="timeline-bar" aria-label="Bộ lọc thời gian">
                  <button
                    className="timeline-arrow"
                    type="button"
                    onClick={() => shiftTimelineMode(-1)}
                    aria-label="Lùi bộ lọc thời gian"
                  >
                    {"<"}
                  </button>
                  <button
                    className="timeline-current-button"
                    type="button"
                    onClick={() => setShowTimelineTools((current) => !current)}
                    aria-expanded={showTimelineTools}
                  >
                    <span className="timeline-calendar-icon">▣</span>
                    <strong>{timelineLabel}</strong>
                    <small>{timelineFolders.length} đợt · {videos.length} video</small>
                  </button>
                  <button
                    className="timeline-arrow"
                    type="button"
                    onClick={() => shiftTimelineMode(1)}
                    aria-label="Tới bộ lọc thời gian"
                  >
                    {">"}
                  </button>
                </div>

                {showTimelineTools ? (
                  <div className="timeline-popover">
                    <div className="timeline-popover-col">
                      <span className="action-label">Chọn nhanh</span>
                      <div className="timeline-quick-list">
                        {[
                          { key: "today", label: "Hôm nay" },
                          { key: "week", label: "Tuần này" },
                          { key: "month", label: "Tháng này" },
                          { key: "all", label: "Tất cả" }
                        ].map((item) => (
                          <button
                            key={item.key}
                            className={timelineFilter === item.key && (item.key !== "week" || selectedWeekKey === weekKey) ? "is-active" : ""}
                            type="button"
                            onClick={() => setTimelineQuick(item.key as Exclude<TimelineFilter, "range">)}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="timeline-popover-col timeline-week-plan">
                      <span className="action-label">Kế hoạch tuần tới hết 2026</span>
                      <div className="timeline-week-list">
                        {weekOptions.map((week) => {
                          const folderCount = folders.filter((folder) => folder.period_week === week.key).length;
                          const videoCount = folders
                            .filter((folder) => folder.period_week === week.key)
                            .reduce((sum, folder) => sum + folder.videos.length, 0);
                          return (
                            <button
                              key={week.key}
                              className={timelineFilter === "week" && selectedWeekKey === week.key ? "is-active" : ""}
                              type="button"
                              onClick={() => selectTimelineWeek(week)}
                            >
                              <strong>{week.label}</strong>
                              <span>{week.key} · {week.range}</span>
                              <small>{folderCount} đợt · {videoCount} video</small>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="timeline-popover-col">
                      <span className="action-label">Khoảng ngày</span>
                      <div className="timeline-date-grid">
                        <label>
                          Từ ngày
                          <input
                            type="date"
                            value={timelineStart}
                            onChange={(event) => {
                              setTimelineStart(event.target.value);
                              setTimelineFilter("range");
                              setActiveFolderId("all");
                            }}
                          />
                        </label>
                        <label>
                          Đến ngày
                          <input
                            type="date"
                            value={timelineEnd}
                            onChange={(event) => {
                              setTimelineEnd(event.target.value);
                              setTimelineFilter("range");
                              setActiveFolderId("all");
                            }}
                          />
                        </label>
                        <button type="button" onClick={() => setTimelineQuick("all")}>Xóa lọc</button>
                      </div>
                    </div>

                    <div className="timeline-popover-col">
                      <span className="action-label">Đợt trong bộ lọc</span>
                      <div className="timeline-batch-list">
                        <button className={activeFolderId === "all" ? "is-active" : ""} type="button" onClick={() => setActiveFolderId("all")}>
                          <strong>Tất cả trong bộ lọc</strong>
                          <span>{timelineFolders.reduce((sum, folder) => sum + folder.videos.length, 0)} video</span>
                        </button>
                        {timelineFolders.map((folder) => {
                          const passedCount = folder.videos.filter((video) => video.scan_status === "passed").length;
                          const approvedCount = folder.videos.filter((video) => video.approval_status === "approved").length;
                          return (
                            <button key={folder.id} className={activeFolderId === folder.id ? "is-active" : ""} type="button" onClick={() => setActiveFolderId(folder.id)}>
                              <strong>{folder.name ?? formatPeriodDate(folder.period_date)}</strong>
                              <span>{formatPeriodDate(folder.period_date)} · {folder.period_week ?? "Chưa có tuần"}</span>
                              <small>{folder.videos.length} video · PASS {passedCount} · Win {approvedCount}</small>
                            </button>
                          );
                        })}
                        {!timelineFolders.length ? <p className="muted">Chưa có đợt input nào trong bộ lọc này.</p> : null}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
              <div className="metric-row checklist-metrics">
                <div className="metric neutral"><span>Concept</span><strong>{conceptTotal}</strong></div>
                <div className="metric ok"><span>Video assets</span><strong>{summary.total}</strong></div>
                <div className="metric info"><span>Concept sẵn resize</span><strong>{conceptReadyCount}</strong></div>
                <div className="metric warn"><span>Concept cần sửa</span><strong>{conceptFailCount}</strong></div>
              </div>

              <div className="qc-action-panel checklist-actions">
                <button disabled={loading || !videos.length} onClick={scanProjectChecklist}>
                  Quét giật hình / chớp đen
                </button>
                <button disabled={loading || !scanPassedCount} onClick={approvePassedProject}>
                  Duyệt toàn bộ video PASS trong đợt
                </button>
                <button disabled={loading || !videos.length} onClick={markAllOk}>
                  Đánh dấu toàn bộ QC Win
                </button>
              </div>
            </div>
          </div>
        </div>
        ) : null}

        {isResizeStage ? (
        <div className="workflow-part resize-upload-part">
          <div className="workflow-part-head">
            <div>
              <span className="stage-kicker">Phần 2</span>
              <h2>Resize và upload concept lên NMS / YouTube</h2>
              <p>Chỉ chạy các concept đã Win đủ video. Output tạo theo folder YYMMDD_Concept và tên video theo rule Ver của tool Python.</p>
            </div>
            <span className="stage-status">{quickPresets.length} size · {appLabel}</span>
          </div>

          <div className="action-panel resize-action-panel">
            <div className="action-group action-wide">
              <span className="action-label">Kích thước đầu ra</span>
              <div className="chip-row">
                {quickPresetOptions.map((preset) => (
                  <button
                    key={preset.key}
                    className={quickPresets.includes(preset.key) ? "is-active" : ""}
                    onClick={() => toggleQuickPreset(preset.key)}
                    style={{ fontSize: "12px", padding: "6px 10px" }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="action-group">
              <span className="action-label">Nền khung hình</span>
              <select value={resizeMode} onChange={(event) => setResizeMode(event.target.value)} aria-label="Resize mode">
                <option value="blur">Làm mờ nền (Blur)</option>
                <option value="color">Đổ màu nền (Color)</option>
                <option value="scale_fill">Crop lấp đầy</option>
                <option value="none">Không nền</option>
              </select>
            </div>
            <div className="action-group">
              <span className="action-label">Kỳ upload</span>
              <div className="segmented" aria-label="Resize period">
                <button className={resizePeriodScope === "day" ? "is-active" : ""} onClick={() => setResizePeriodScope("day")}>Theo ngày</button>
                <button className={resizePeriodScope === "week" ? "is-active" : ""} onClick={() => setResizePeriodScope("week")}>Theo tuần</button>
              </div>
            </div>
            <div className="action-group">
              <span className="action-label">Sau render</span>
              <label className="toggle-line">
                <input type="checkbox" checked={copyToUnc} onChange={(event) => setCopyToUnc(event.target.checked)} />
                <span>Copy UNC</span>
              </label>
              <span className="stream-status">{copyToUnc ? `${selectedAppNames.length || 0} app sẽ nhận file qua UNC` : "Chỉ render ra output local"}</span>
            </div>
            <div className="action-group action-wide">
              <div className="app-manager-head">
                <span className="action-label">Quản lý App</span>
                <strong>{appLabel}</strong>
              </div>
              <div className="app-manager-tools">
                <input value={appSearch} onChange={(event) => setAppSearch(event.target.value)} placeholder="Tìm app hoặc UNC..." aria-label="Tìm app" />
                <button onClick={selectConfiguredApps}>Theo config</button>
                <button onClick={selectVisibleApps}>Chọn hết</button>
                <button onClick={clearAppTargets}>Bỏ hết</button>
              </div>
              <div className="selected-app-chips">
                {selectedAppNames.map((name) => (
                  <button key={name} onClick={() => toggleAppTarget(name)}>{name} ×</button>
                ))}
                {!selectedAppNames.length ? <span>Chưa chọn app từ custom_links.json</span> : null}
              </div>
              <div className="app-target-grid">
                {visibleToolApps.map((app) => (
                  <label key={app.name} className={`check-option app-target ${selectedAppNames.includes(app.name) ? "is-active" : ""}`}>
                    <input type="checkbox" checked={selectedAppNames.includes(app.name)} onChange={() => toggleAppTarget(app.name)} />
                    <span>{app.name}{app.pinned ? " *" : ""}</span>
                  </label>
                ))}
              </div>
              <span className="muted small-note">{selectedToolApps.map((app) => app.folder).filter(Boolean).slice(0, 2).join(" · ") || "Chọn app để copy UNC và tạo prefix NMS"}</span>
            </div>
            <div className="action-group action-wide">
              <span className="action-label">Thư mục output</span>
              <div className="input-button-row">
                <input value={outputFolder} onChange={(event) => setOutputFolder(event.target.value)} placeholder="Đường dẫn thư mục đầu ra" />
                <button onClick={suggestOutputFolder}>Đề xuất</button>
              </div>
            </div>
            <div className="action-group action-note">
              <span className="action-label">Tool resize</span>
              <span>Mode: {toolSettings?.config?.mode ?? "-"}</span>
              <span>Background: {toolSettings?.config?.bg_style ?? "-"}</span>
              <span>Bucket: {effectiveGcsBucket || "-"}</span>
            </div>
          </div>

          <div className="gcs-stream-grid">
            <div className={`gcs-stream-card ${uploadMetaGcs ? "is-active" : ""}`}>
              <div className="gcs-stream-head">
                <div>
                  <span className="action-label">Meta GCS</span>
                  <strong>{metaBucket || "Chưa cấu hình bucket"}</strong>
                </div>
                <label className="toggle-line">
                  <input type="checkbox" checked={uploadMetaGcs} onChange={(event) => setUploadMetaGcs(event.target.checked)} disabled={!metaReady} />
                  <span>Bật</span>
                </label>
              </div>
              <p>Prefix upload theo app: <strong>{selectedAppNames[0] || "app"}</strong></p>
              <div className="upload-extra-actions">
                <button disabled={loading || !metaReady} onClick={() => uploadGcsOnly("output", "meta")}>Re-upload Meta</button>
                <button disabled={loading || !metaReady} onClick={() => uploadGcsOnly("input", "meta")}>Direct Meta</button>
              </div>
            </div>
            <div className={`gcs-stream-card ${uploadYoutubeGcs ? "is-active" : ""}`}>
              <div className="gcs-stream-head">
                <div>
                  <span className="action-label">YouTube GCS</span>
                  <strong>{googleBucket || "Chưa cấu hình bucket"}</strong>
                </div>
                <label className="toggle-line">
                  <input type="checkbox" checked={uploadYoutubeGcs} onChange={(event) => setUploadYoutubeGcs(event.target.checked)} disabled={!youtubeReady} />
                  <span>Bật</span>
                </label>
              </div>
              <p>Prefix upload: <strong>{toolSettings?.config?.gcs_google_parent_folder || "Application Tools T1"}/{selectedAppNames[0] || "app"}</strong></p>
              <div className="upload-extra-actions">
                <button disabled={loading || !youtubeReady} onClick={() => uploadGcsOnly("output", "youtube")}>Re-upload YouTube</button>
                <button disabled={loading || !youtubeReady} onClick={() => uploadGcsOnly("input", "youtube")}>Direct YouTube</button>
              </div>
            </div>
          </div>

          <div className="render-strip">
            <div className="resize-checklist compact">
              {resizeChecklist.map((item) => (
                <div className={`check-item ${item.ready ? "is-ready" : ""}`} key={item.label}>
                  <span>{item.value}</span>
                  <strong>{item.label}</strong>
                </div>
              ))}
            </div>
            <button
              className="primary action-primary"
              disabled={loading || !canRunImmediateResize}
              onClick={resizeApprovedLocal}
            >
              {loading ? "Đang render/upload..." : "Resize tất cả concept đã Win"}
            </button>
            <div className="upload-extra-actions">
              <button disabled={loading || !gcsConfigured || !uploadToGcs} onClick={() => uploadGcsOnly("output")}>Re-upload stream đã bật</button>
              <button disabled={loading || !gcsConfigured || !uploadToGcs} onClick={() => uploadGcsOnly("input")}>Direct stream đã bật</button>
            </div>
            {!canRunImmediateResize && summary.approved ? <span className="muted render-note">Các video đã duyệt không nằm trong kho local/Supabase tạm nên chưa thể resize trực tiếp trên web.</span> : null}
            {resizeProgress ? (
              <div className={`resize-progress-card ${resizeProgress.status === "failed" ? "is-failed" : resizeProgress.status === "done" ? "is-done" : ""}`}>
                <div className="progress-label">
                  <strong>{resizeProgress.label}</strong>
                  <span>{resizeProgress.percent}%</span>
                </div>
                <div className="progress"><span style={{ width: `${resizeProgress.percent}%`, background: resizeProgress.status === "failed" ? "var(--danger)" : "var(--primary)" } as CSSProperties} /></div>
                <p>{resizeProgress.current || resizeProgress.detail || "Đang xử lý..."}{resizeProgress.total ? ` · ${resizeProgress.completed ?? 0}/${resizeProgress.total}` : ""}</p>
              </div>
            ) : null}
          </div>
        </div>
        ) : null}
      </section>

      {message ? <p className={`message ${message.toLowerCase().includes("thất bại") || message.toLowerCase().includes("không thể") ? "error" : ""}`}>{message}</p> : null}

      {isCheckStage ? (
      <section className="section idea-sheet-panel">
        <div className="section-head">
          <div>
            <h2>Idea Sheet QC</h2>
            <p>{ideaRowsForView.length} dòng · thêm hàng/cột tự do, upload nhiều video theo từng concept.</p>
          </div>
          <div className="header-actions">
            <button onClick={addIdeaRow}>Thêm hàng</button>
            <button onClick={addIdeaColumn}>Thêm cột</button>
            <button onClick={clearIdeaRows}>Xóa bảng</button>
          </div>
        </div>
        {false ? (
          <div className="idea-import-grid">
            <label>
              Dán dữ liệu sheet
              <textarea
                value={ideaSheetText}
                onChange={(event) => setIdeaSheetText(event.target.value)}
                rows={4}
                placeholder={"Concept\tCreative Type\tSố lượng Estimate\tDetail\tLink Cloud\tComment"}
              />
            </label>
            <div className="idea-import-note">
              <strong>Import từ Google Sheet</strong>
              <span>Nhận 5 cột chính và Comment. Link Cloud là link outsource hoặc Drive.</span>
              <button onClick={importIdeaRows}>Nạp sheet vào bảng</button>
            </div>
          </div>
        ) : null}
        {uploads.length ? (
          <div className="upload-list idea-upload-list">
            {uploads.map((upload) => (
              <div className="upload-row" key={upload.name}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <strong>{upload.name}</strong>
                  <span className="muted" style={{ fontSize: "12px" }}>{upload.status} ({upload.progress}%)</span>
                </div>
                <div className="progress"><span style={{ width: `${upload.progress}%`, background: "var(--primary)" } as CSSProperties} /></div>
              </div>
            ))}
          </div>
        ) : null}
        <div className="idea-table-wrap">
          <table className="idea-sheet-table">
            <thead>
              <tr>
                <th>Concept</th>
                <th>Creative Type</th>
                <th>Estimate</th>
                <th>Detail</th>
                <th>Video assets / Link</th>
                <th>Comment</th>
                {customColumns.map((column) => (
                  <th key={column}>
                    <div className="custom-column-head">
                      <span>{column}</span>
                      <button type="button" onClick={() => removeIdeaColumn(column)} aria-label={`Xóa cột ${column}`}>Xóa</button>
                    </div>
                  </th>
                ))}
                <th>QC concept</th>
              </tr>
            </thead>
            <tbody>
              {ideaRowsForView.map((row, index) => {
                const rowVideos = getIdeaRowVideos(row, index);
                const pairedVideo = rowVideos[0] ?? null;
                const conceptStats = getConceptStats(rowVideos);
                const conceptName = getConceptName(row, index);
                const conceptFolderPreview = getConceptFolderPreview(row, index);
                return (
                  <tr
                    key={row.id}
                    className={pairedVideo?.id === selectedVideo?.id ? "selected-row" : ""}
                    onClick={(event) => {
                      const target = event.target as HTMLElement;
                      if (target.closest("input, textarea, select, button, a, label")) return;
                      if (pairedVideo) selectVideo(pairedVideo);
                    }}
                  >
                    <td className="idea-concept">
                      <textarea
                        value={row.concept}
                        onChange={(event) => updateIdeaRowField(row.id, "concept", event.target.value)}
                        rows={3}
                        placeholder="Concept / note idea..."
                      />
                    </td>
                    <td>
                      <input
                        value={row.creativeType}
                        onChange={(event) => updateIdeaRowField(row.id, "creativeType", event.target.value)}
                        placeholder="Video, PLA/GIF..."
                      />
                    </td>
                    <td>
                      <input
                        value={row.estimate}
                        onChange={(event) => updateIdeaRowField(row.id, "estimate", event.target.value)}
                        placeholder="Số lượng"
                      />
                    </td>
                    <td className="idea-detail">
                      <textarea
                        value={row.detail}
                        onChange={(event) => updateIdeaRowField(row.id, "detail", event.target.value)}
                        rows={3}
                        placeholder="Detail..."
                      />
                    </td>
                    <td>
                      <div className="link-cloud-tools">
                        <label className="button-like link-upload-button">
                          Upload video concept
                          <input type="file" accept="video/*" multiple onChange={(event) => uploadIdeaRowVideo(row.id, event)} disabled={loading} />
                        </label>
                        {pairedVideo ? <button type="button" onClick={() => selectVideo(pairedVideo)}>Xem nhanh</button> : null}
                      </div>
                      <textarea
                        value={row.linkCloud}
                        onChange={(event) => updateIdeaRowField(row.id, "linkCloud", event.target.value)}
                        rows={2}
                        placeholder="Dán link outsource/Drive hoặc upload tại đây..."
                      />
                      {row.linkCloud ? <a href={row.linkCloud} target="_blank" className="sheet-link">Mở link</a> : null}
                      {rowVideos.length ? (
                        <div className="row-video-chips">
                          {rowVideos.map((video) => (
                            <span key={video.id} className={`row-video-chip ${selectedVideo?.id === video.id ? "is-active" : ""}`}>
                              <button type="button" className="chip-main" onClick={() => selectVideo(video)}>
                                {video.name}
                              </button>
                              <button type="button" className="chip-remove" aria-label={`Gỡ ${video.name} khỏi dòng idea`} onClick={(event) => removeIdeaRowVideo(row.id, video.id, event)}>
                                X
                              </button>
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <textarea
                        value={row.comment}
                        onChange={(event) => updateIdeaRowField(row.id, "comment", event.target.value)}
                        rows={2}
                        placeholder="Comment QC..."
                      />
                    </td>
                    {customColumns.map((column) => (
                      <td key={`${row.id}-${column}`} className="idea-extra-cell">
                        <textarea
                          value={row.extra?.[column] ?? ""}
                          onChange={(event) => updateIdeaRowExtra(row.id, column, event.target.value)}
                          rows={2}
                          placeholder={column}
                        />
                      </td>
                    ))}
                    <td>
                      <div className="idea-qc-status">
                        <strong className="idea-qc-video-name">{conceptName}</strong>
                        <span className={`concept-status-badge ${conceptStats.ready ? "is-ready" : conceptStats.failed ? "is-fail" : ""}`}>{conceptStats.label}</span>
                        <small>{conceptStats.total} video · PASS {conceptStats.passed} · Win {conceptStats.approved}</small>
                        <small className="concept-folder-preview">{conceptFolderPreview}</small>
                        {pairedVideo ? <StatusPill value={conceptStats.ready ? "approved" : pairedVideo.manual_status ?? pairedVideo.scan_status} /> : null}
                        <div className="row-review-actions">
                          <button disabled={loading || !conceptStats.total} onClick={(event) => scanConcept(row, index, event)}>Quét</button>
                          <button className={conceptStats.ready ? "is-active" : ""} disabled={loading || !conceptStats.total} onClick={(event) => reviewConcept(row, index, "win", event)}>Win concept</button>
                          <button className={conceptStats.failed ? "is-active danger-action" : "danger-action"} disabled={loading || !conceptStats.total} onClick={(event) => reviewConcept(row, index, "fail", event)}>Fail</button>
                          <button disabled={loading || !conceptStats.total} onClick={(event) => reviewConcept(row, index, "needs_fix", event)}>Sửa</button>
                        </div>
                        {rowVideos.find((video) => video.review_comment)?.review_comment ? <small>{rowVideos.find((video) => video.review_comment)?.review_comment}</small> : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!ideaRowsForView.length ? (
                <tr>
                  <td colSpan={7 + customColumns.length} className="muted">Chưa có idea hoặc video trong bộ lọc này.</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
      ) : null}

      <section className="project-actions legacy-project-actions">
        <div className="workflow-steps">
          <div className={`workflow-step ${summary.total ? "is-ready" : ""}`}>
            <span>1</span>
            <strong>1. Nạp video</strong>
            <small>{summary.total ? `Đã nạp ${summary.total} video` : "Chưa có video"}</small>
          </div>
          <div className={`workflow-step ${summary.approved ? "is-ready" : ""}`}>
            <span>2</span>
            <strong>2. Đánh giá QC</strong>
            <small>{summary.approved} đã duyệt, {pendingReview} đang chờ</small>
          </div>
          <div className={`workflow-step ${summary.approved && quickPresets.length ? "is-ready" : ""}`}>
            <span>3</span>
            <strong>3. Cấu hình Resize</strong>
            <small>{quickPresets.length} kích thước, {resizePeriodScope === "day" ? "theo ngày" : "theo tuần"}</small>
          </div>
          <div className={`workflow-step ${summary.outputs ? "is-ready" : ""}`}>
            <span>4</span>
            <strong>4. Xuất file</strong>
            <small>Đã tạo {summary.outputs} file đầu ra</small>
          </div>
        </div>
        <div className="metric-row">
          <div className="metric neutral"><span>Tổng Video</span><strong>{summary.total}</strong></div>
          <div className="metric ok"><span>Quét Pass</span><strong>{summary.passed}</strong></div>
          <div className="metric info"><span>Đã Duyệt (Win)</span><strong>{summary.approved}</strong></div>
          <div className="metric warn"><span>Cần Sửa / Lỗi</span><strong>{reviewFailed}</strong></div>
        </div>
        
        <div className="operation-stack">
          <details className="tool-accordion" open>
            <summary>
              <div>
                <span className="action-label">QC nhanh</span>
                <strong>Quét checklist và duyệt PASS</strong>
              </div>
              <span>{summary.passed} PASS / {summary.failed} lỗi</span>
            </summary>
            <div className="accordion-body quick-qc-grid">
              <button disabled={loading || !videos.length} onClick={scanProjectChecklist}>
                Quét giật hình / chớp đen
              </button>
              <button disabled={loading || !scanPassedCount} onClick={approvePassedProject}>
                Duyệt tất cả video PASS
              </button>
              <button disabled={loading || !videos.length} onClick={markAllOk}>
                Đánh dấu tất cả QC Win
              </button>
            </div>
          </details>

          <details className="tool-accordion">
            <summary>
              <div>
                <span className="action-label">Resize & Output</span>
                <strong>Cấu hình render, output và NMS</strong>
              </div>
              <span>{quickPresets.length} size / {resizePeriodScope === "day" ? "ngày" : "tuần"} / {appLabel}</span>
            </summary>
            <div className="accordion-body action-panel action-panel-folded">
              <div className="action-group">
                <span className="action-label">Kích thước đầu ra</span>
                <div className="chip-row">
                  {quickPresetOptions.map((preset) => (
                    <button
                      key={preset.key}
                      className={quickPresets.includes(preset.key) ? "is-active" : ""}
                      onClick={() => toggleQuickPreset(preset.key)}
                      style={{ fontSize: "12px", padding: "6px 10px" }}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="action-group">
                <span className="action-label">Xử lý nền khung hình</span>
                <select value={resizeMode} onChange={(event) => setResizeMode(event.target.value)} aria-label="Resize mode">
                  <option value="blur">Làm mờ ảnh nền (Blur)</option>
                  <option value="color">Đổ màu ảnh nền (Color)</option>
                  <option value="scale_fill">Cắt và lấp đầy khung hình (Crop)</option>
                  <option value="none">Giữ nguyên gốc (No Background)</option>
                </select>
              </div>
              <div className="action-group">
                <span className="action-label">Kỳ báo cáo xuất</span>
                <div className="segmented" aria-label="Resize period">
                  <button className={resizePeriodScope === "day" ? "is-active" : ""} onClick={() => setResizePeriodScope("day")}>Theo ngày</button>
                  <button className={resizePeriodScope === "week" ? "is-active" : ""} onClick={() => setResizePeriodScope("week")}>Theo tuần</button>
                </div>
              </div>
              <div className="action-group">
                <span className="action-label">Thao tác sau render</span>
                <label className="toggle-line">
                  <input type="checkbox" checked={copyToUnc} onChange={(event) => setCopyToUnc(event.target.checked)} />
                  <span>Copy UNC</span>
                </label>
                <label className="toggle-line">
                  <input type="checkbox" checked={uploadToGcs} onChange={(event) => setUploadToGcs(event.target.checked)} />
                  <span>Upload GCS/NMS</span>
                </label>
              </div>
              <div className="action-group action-wide">
                <span className="action-label">App UNC/NMS</span>
                <select value={appTag} onChange={(event) => setSingleAppTarget(event.target.value)} aria-label="Tool resize app">
                  <option value="">Chọn ứng dụng từ custom_links.json</option>
                  {toolSettings?.apps?.map((app) => (
                    <option key={app.name} value={app.name}>{app.name}{app.pinned ? " (ghim)" : ""}</option>
                  ))}
                </select>
              </div>
              <div className="action-group action-wide">
                <span className="action-label">Thư mục output</span>
                <div className="input-button-row">
                  <input value={outputFolder} onChange={(event) => setOutputFolder(event.target.value)} placeholder="Đường dẫn thư mục đầu ra" />
                  <button onClick={suggestOutputFolder}>Đề xuất</button>
                </div>
              </div>
              <div className="action-group action-note">
                <span className="action-label">Thông tin Tool hiện tại</span>
                <span>Chế độ: {toolSettings?.config?.mode ?? "-"} / Background: {toolSettings?.config?.bg_style ?? "-"}</span>
                <span>GCS Bucket: {effectiveGcsBucket || "-"}</span>
              </div>
            </div>
          </details>

          <div className="render-strip">
            <div className="resize-checklist compact">
              {resizeChecklist.map((item) => (
                <div className={`check-item ${item.ready ? "is-ready" : ""}`} key={item.label}>
                  <span>{item.value}</span>
                  <strong>{item.label}</strong>
                </div>
              ))}
            </div>
            <button
              className="primary action-primary"
              disabled={loading || !canRunImmediateResize}
              onClick={resizeApprovedLocal}
            >
              {loading ? "Đang tiến hành xử lý Render..." : "Bắt đầu chạy Render"}
            </button>
            {!canRunImmediateResize && summary.approved ? <span className="muted render-note">Các video đã duyệt không nằm trong kho local/Supabase tạm nên chưa thể resize trực tiếp trên web.</span> : null}
            {resizeProgress ? (
              <div className={`resize-progress-card ${resizeProgress.status === "failed" ? "is-failed" : resizeProgress.status === "done" ? "is-done" : ""}`}>
                <div className="progress-label">
                  <strong>{resizeProgress.label}</strong>
                  <span>{resizeProgress.percent}%</span>
                </div>
                <div className="progress"><span style={{ width: `${resizeProgress.percent}%`, background: resizeProgress.status === "failed" ? "var(--danger)" : "var(--primary)" } as CSSProperties} /></div>
                <p>{resizeProgress.current || resizeProgress.detail || "Đang xử lý..."}{resizeProgress.total ? ` · ${resizeProgress.completed ?? 0}/${resizeProgress.total}` : ""}</p>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <section className="section upload-panel">
        <div className="section-head">
          <div>
            <h2>Tải tệp video đầu vào lên dự án</h2>
            <p>Chọn các file video local tải lên dự án. Các tệp tin này sẽ được lưu trữ trong thư mục cục bộ `.local-data` và có thể render ngay sau khi QC hoàn tất.</p>
          </div>
        </div>
        <div className="upload-grid">
          <label className="upload-drop">
            <span>Kéo thả hoặc click để chọn file video tải lên</span>
            <input type="file" accept="video/*" multiple onChange={uploadFiles} disabled={loading} />
          </label>
          <div className="nms-card">
            <span>Kho tạm: {tempStoragePolicy}</span>
            <strong>Thông số thư mục ứng dụng</strong>
            <span>Thư mục xuất đầu ra: {effectiveOutputFolder || "-"}</span>
            <span>Đường dẫn thư mục UNC: {selectedToolApp?.folder || project?.nms_path || "-"}</span>
            <span>Input cấu hình: {toolSettings?.config?.input_folders?.length ?? 0} thư mục / App đã chọn: {appLabel} / Trạng thái GCS: {gcsConfigured ? "Sẵn sàng" : "Chưa kết nối"}</span>
          </div>
        </div>
        {uploads.length ? (
          <div className="upload-list">
            {uploads.map((upload) => (
              <div className="upload-row" key={upload.name}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <strong>{upload.name}</strong>
                  <span className="muted" style={{ fontSize: "12px" }}>{upload.status} ({upload.progress}%)</span>
                </div>
                <div className="progress"><span style={{ width: `${upload.progress}%`, background: "var(--primary)" } as CSSProperties} /></div>
              </div>
            ))}
          </div>
        ) : null}
        {message ? <p className={`message ${message.toLowerCase().includes("thất bại") || message.toLowerCase().includes("không thể") ? "error" : ""}`}>{message}</p> : null}
      </section>

      {isCheckStage && showPreviewPane && selectedVideo ? (
      <section className="section review-workspace">
        <div className="review-layout">
          <div className="video-list-pane">
            <div className="pane-title">
              <h2>Danh sách Video</h2>
              <span>Có {videos.length} tệp tin</span>
            </div>
            <div className="bulk-review-bar">
              <label className="bulk-select-all">
                <input type="checkbox" checked={allVideosSelected} onChange={toggleAllVideoSelection} />
                <span>{selectedBulkVideos.length ? `${selectedBulkVideos.length} video đã chọn` : "Chọn nhiều để đánh giá nhanh"}</span>
              </label>
              <div className="row-review-actions">
                <button disabled={loading || !selectedBulkVideos.length} onClick={() => reviewVideos([...selectedVideoIds], "win")}>Win</button>
                <button disabled={loading || !selectedBulkVideos.length} onClick={() => reviewVideos([...selectedVideoIds], "fail")}>Fail</button>
                <button disabled={loading || !selectedBulkVideos.length} onClick={() => reviewVideos([...selectedVideoIds], "needs_fix")}>Cần sửa</button>
                <button disabled={loading || !selectedBulkVideos.length} onClick={() => reviewVideos([...selectedVideoIds], "pending")}>Reset</button>
              </div>
            </div>
            <table>
              <thead>
                <tr>
                  <th className="checkbox-cell">Chọn</th>
                  <th>Video</th>
                  <th>Dung lượng</th>
                  <th>Checklist</th>
                  <th>Phê duyệt</th>
                  <th>QC Đánh giá</th>
                  <th>Comment</th>
                </tr>
              </thead>
              <tbody>
                {videos.map((video) => (
                  <tr key={video.id} onClick={() => selectVideo(video)} className={`${selectedVideo?.id === video.id ? "selected-row" : ""} ${selectedVideoIds.has(video.id) ? "checked-row" : ""}`}>
                    <td className="checkbox-cell">
                      <input
                        type="checkbox"
                        checked={selectedVideoIds.has(video.id)}
                        onClick={(event) => event.stopPropagation()}
                        onChange={() => toggleVideoSelection(video.id)}
                        aria-label={`Chọn ${video.name}`}
                      />
                    </td>
                    <td>
                      <strong>{video.name}</strong>
                      <div className="muted" style={{ fontSize: "11px", marginTop: "2px" }}>{video.folderName ?? video.periodDate ?? "-"}</div>
                    </td>
                    <td className="nowrap">{formatBytes(video.size_bytes)}</td>
                    <td>
                      <StatusPill value={video.scan_status} />
                      {failureSummaries(video).length ? (
                        <div className="failure-summary">
                          {failureSummaries(video).join("; ")}
                        </div>
                      ) : null}
                    </td>
                    <td><StatusPill value={video.approval_status} /></td>
                    <td>
                      <div className="status-stack">
                        <StatusPill value={video.manual_status ?? "pending"} />
                        <div className="row-review-actions">
                          <button className={video.manual_status === "win" ? "is-active" : ""} disabled={loading} onClick={(event) => quickReview(video, "win", event)}>Win</button>
                          <button className={video.manual_status === "fail" ? "is-active danger-action" : "danger-action"} disabled={loading} onClick={(event) => quickReview(video, "fail", event)}>Fail</button>
                          <button className={video.manual_status === "needs_fix" ? "is-active" : ""} disabled={loading} onClick={(event) => quickReview(video, "needs_fix", event)}>Sửa</button>
                        </div>
                      </div>
                    </td>
                    <td className="comment-cell">
                      {video.review_comment ? video.review_comment : <span className="muted">Chưa có</span>}
                    </td>
                  </tr>
                ))}
                {!videos.length ? (
                  <tr>
                    <td colSpan={7} className="muted" style={{ textAlign: "center", padding: "30px" }}>Chưa có video nào. Hãy tải video lên ở khu vực phía trên.</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className="review-pane">
            {selectedVideo ? (
              <>
                <div className="pane-title">
                  <h2 style={{ wordBreak: "break-all", fontSize: "18px" }}>{selectedVideo.name}</h2>
                  <div className="preview-title-actions">
                    <StatusPill value={selectedVideo.manual_status ?? "pending"} />
                    <button type="button" className="preview-close-button" onClick={() => setShowPreviewPane(false)}>Đóng</button>
                  </div>
                </div>
                
                <div className="video-preview" style={{ marginBottom: "16px" }}>
                  {selectedVideo.drive_preview_link?.startsWith("/api/local/files/") ? (
                    <video controls src={selectedVideo.drive_preview_link} />
                  ) : (
                    <iframe src={selectedVideo.drive_preview_link ?? `https://drive.google.com/file/d/${selectedVideo.drive_file_id}/preview`} allow="autoplay" title={selectedVideo.name} />
                  )}
                </div>

                <div className="scan-meta" style={{ marginBottom: "16px" }}>
                  <span>{selectedVideo.width && selectedVideo.height ? `${selectedVideo.width}x${selectedVideo.height}` : "No resolution"}</span>
                  <span>{selectedVideo.fps ? `${Number(selectedVideo.fps).toFixed(2)} FPS` : "No FPS"}</span>
                  <span>{selectedVideo.codec ? selectedVideo.codec.toUpperCase() : "No codec"}</span>
                  <span>{selectedVideo.has_audio === false ? "Không âm thanh" : "Có âm thanh"}</span>
                </div>

                <div className="section-head" style={{ marginBottom: "10px", marginTop: "20px" }}>
                  <h2 style={{ fontSize: "14px", textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--muted)" }}>Kết quả quét giật hình / chớp đen</h2>
                </div>

                {visualChecklistResults(selectedVideo).length ? (
                  <div className="scan-result-list" style={{ marginBottom: "20px" }}>
                    {visualChecklistResults(selectedVideo).map((item) => (
                      <div className={`scan-result ${item.passed ? "is-ready" : "is-fail"}`} key={`${selectedVideo.id}-${item.rule_name}`}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <strong>{item.rule_name}</strong>
                          <span className={`result-status ${item.passed ? "is-pass" : "is-fail"}`}>
                            {item.passed ? "PASS" : "FAIL"}
                          </span>
                        </div>
                        <span>Kết quả: {item.value ?? "-"}{item.reason ? ` - Lý do: ${item.reason}` : ""}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted" style={{ fontSize: "13px", padding: "12px", background: "var(--panel-muted)", borderRadius: "8px", marginBottom: "20px" }}>
                    Chưa quét giật hình/chớp đen. Hãy nhấn nút <b>Quét giật hình / chớp đen</b> ở bảng thao tác chính.
                  </p>
                )}

                <div className="review-buttons" style={{ marginBottom: "16px" }}>
                  <button className={`primary ${selectedVideo.manual_status === "win" ? "is-active" : ""}`} onClick={() => saveReview(selectedVideo.id, "win")} style={{ flex: "1 0 auto" }}>
                    Đạt (Win)
                  </button>
                  <button className={selectedVideo.manual_status === "fail" ? "is-active" : ""} onClick={() => saveReview(selectedVideo.id, "fail")} style={{ flex: "1 0 auto" }}>
                    Lỗi (Fail)
                  </button>
                  <button className={selectedVideo.manual_status === "needs_fix" ? "is-active" : ""} onClick={() => saveReview(selectedVideo.id, "needs_fix")} style={{ flex: "1 0 auto" }}>
                    Cần sửa
                  </button>
                  <button className={selectedVideo.manual_status === "pending" ? "is-active" : ""} onClick={() => saveReview(selectedVideo.id, "pending")}>
                    Reset
                  </button>
                  {selectedVideo.drive_view_link ? (
                    <a href={selectedVideo.drive_view_link} target="_blank" className="open-button" style={{ display: "inline-flex", alignItems: "center" }}>
                      Mở file gốc
                    </a>
                  ) : null}
                </div>

                <label className="comment-box" style={{ display: "grid", gap: "8px" }}>
                  <span style={{ fontSize: "13px", color: "var(--muted)", fontWeight: "600" }}>Phản hồi / Nhận xét gửi Outsource</span>
                  <textarea 
                    value={comment} 
                    onChange={(event) => setComment(event.target.value)} 
                    rows={4} 
                    placeholder="Nhập ghi chú lỗi, yêu cầu chỉnh sửa cho outsource tại đây..."
                  />
                </label>
                <button className="primary" onClick={() => saveReview(selectedVideo.id)} style={{ width: "100%", marginTop: "10px", minHeight: "40px" }}>
                  Lưu nhận xét phản hồi
                </button>

                {selectedVideo.resize_outputs?.length ? (
                  <div className="output-list">
                    <strong>Đầu ra đã xử lý Resize (Outputs)</strong>
                    {selectedVideo.resize_outputs.map((output) => (
                      <a key={`${output.preset}-${output.output_url}`} href={output.output_url} target="_blank">
                        {output.preset} - {output.output_name}
                      </a>
                    ))}
                  </div>
                ) : null}
              </>
            ) : (
              <div className="stat" style={{ textAlign: "center", padding: "40px 20px" }}>
                <strong>Vui lòng chọn một video bên danh sách để xem preview và thực hiện đánh giá QC.</strong>
              </div>
            )}
          </div>
        </div>
      </section>
      ) : null}
    </>
  );
}

export default function ProjectDetailPage() {
  return <ProjectDetailPageView stage="check" />;
}

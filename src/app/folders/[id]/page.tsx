"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { StatusPill } from "@/components/StatusPill";

type ScanResult = {
  rule_name: string;
  passed: boolean;
  value: string | null;
  reason: string | null;
  created_at: string;
};

type ResizeOutput = {
  preset: string;
  width: number;
  height: number;
  output_drive_file_id: string | null;
  output_name: string | null;
  output_url: string | null;
  destination: string | null;
};

type Video = {
  id: string;
  name: string;
  size_bytes: number | null;
  duration_sec: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  codec: string | null;
  has_audio: boolean | null;
  scan_status: string;
  approval_status: string;
  scan_results: ScanResult[];
  resize_outputs: ResizeOutput[];
};

type Folder = {
  id: string;
  name: string | null;
  drive_folder_id: string;
  period_date?: string | null;
  period_week?: string | null;
  project_id?: string | null;
};

type ToolResizeSettings = {
  toolDir?: string;
  config?: {
    input_folders?: string[];
    output_folder?: string;
    mode?: string;
    bg_style?: string;
    color_color?: string;
    blur_value?: string;
    move_destination?: string;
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

const filters = ["Tất cả", "Đã quét PASS", "Quét lỗi (FAIL)", "Đã phê duyệt (Approved)", "Chưa phê duyệt", "Chưa quét"];
const presetOptions = [
  { key: "_11", label: "1:1 Standard" },
  { key: "_23", label: "2:3 Portrait" },
  { key: "_32", label: "3:2 Landscape" },
  { key: "_34", label: "3:4 Vertical" },
  { key: "_43", label: "4:3 Standard" },
  { key: "_45", label: "4:5 Portrait" },
  { key: "_169", label: "16:9 Wide" },
  { key: "_916", label: "9:16 Story" }
];
const presetPackages = {
  all: ["_11", "_23", "_32", "_34", "_43", "_45", "_169", "_916"],
  main: ["_916", "_169", "_11"],
  meta: ["_34", "_916", "_45", "_11"]
};

function presetKeysForMode(mode?: string) {
  if (mode === "3_sizes") return presetPackages.main;
  if (mode === "4_sizes_meta") return presetPackages.meta;
  return presetPackages.all;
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

export default function FolderDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [folder, setFolder] = useState<Folder | null>(null);
  const [videos, setVideos] = useState<Video[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("Tất cả");
  const [presets, setPresets] = useState<string[]>(presetPackages.main);
  const [mode, setMode] = useState("blur");
  const [destination, setDestination] = useState<"nms" | "drive">("nms");
  const [periodScope, setPeriodScope] = useState<"day" | "week">("day");
  const [toolSettings, setToolSettings] = useState<ToolResizeSettings | null>(null);
  const [appTag, setAppTag] = useState("");
  const [appTags, setAppTags] = useState<string[]>([]);
  const [outputFolder, setOutputFolder] = useState("");
  const [copyToUnc, setCopyToUnc] = useState(true);
  const [uploadToGcs, setUploadToGcs] = useState(false);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  async function load() {
    const res = await fetch(`/api/folders/${params.id}/videos`, { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? "Không thể tải thông tin batch");
    setFolder(json.folder);
    setVideos(json.videos);
  }

  useEffect(() => {
    load().catch((error) => setMessage(error.message));
  }, [params.id]);

  useEffect(() => {
    fetch("/api/tool-resize-settings", { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Không thể tải cấu hình tool resize");
        return json as ToolResizeSettings;
      })
      .then((json) => {
        setToolSettings(json);
        const configuredApps = json.config?.selected_apps?.length
          ? json.config.selected_apps
          : json.selectedApps?.map((app) => app.name).filter(Boolean) ?? [];
        const fallbackApp = json.config?.move_destination ?? json.selectedApp?.name ?? "";
        const nextAppTags = configuredApps.length ? configuredApps : fallbackApp ? [fallbackApp] : [];
        setAppTags(nextAppTags);
        setAppTag(nextAppTags[0] ?? "");
        setOutputFolder(json.config?.output_folder ?? "");
        setMode(json.config?.bg_style ?? "blur");
        setPresets(presetKeysForMode(json.config?.mode));
        setUploadToGcs(Boolean(json.config?.use_gcs));
      })
      .catch(() => undefined);
  }, []);

  const filteredVideos = useMemo(() => {
    return videos.filter((video) => {
      if (filter === "Đã quét PASS") return video.scan_status === "passed";
      if (filter === "Quét lỗi (FAIL)") return video.scan_status === "failed";
      if (filter === "Đã phê duyệt (Approved)") return video.approval_status === "approved";
      if (filter === "Chưa phê duyệt") return video.approval_status !== "approved";
      if (filter === "Chưa quét") return video.scan_status === "not_scanned";
      return true;
    });
  }, [filter, videos]);

  function selectedIds() {
    return Array.from(selected);
  }

  async function postAction(path: string, body: Record<string, unknown> = {}) {
    setLoading(true);
    setMessage("");
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Yêu cầu xử lý thất bại");
      if (json.scanned !== undefined) {
        const reasonText = summarizeApiFailures(json.results);
        setMessage(`Quét hoàn tất: ${json.scanned} video. ĐẠT: ${json.passed ?? 0}, LỖI: ${json.failed ?? 0}.${reasonText ? ` Lý do chính: ${reasonText}.` : ""}`);
      } else if (json.outputs) {
        const uncText = json.copiedUncLinks?.length ? ` Copy UNC: ${json.copiedUncLinks.length} thư mục.` : "";
        const gcsText = json.gcsLinks?.length ? ` Upload GCS/NMS: ${json.gcsLinks.length} liên kết.` : "";
        const outputText = json.outputRoot ? ` Thư mục output: ${json.outputRoot}.` : "";
        setMessage(`Resize hoàn tất: Đã tạo ${json.outputs.length} file đầu ra.${outputText}${uncText}${gcsText}`);
      } else if (json.job) {
        setMessage(`Đã tạo tiến trình ${json.job.type} (ID: ${json.job.id.slice(0, 8)}) cho ${json.includedVideos ?? json.job.total_items ?? 0} video.`);
      } else if (json.links) {
        setMessage(`${json.source === "input" ? "Direct upload input" : "Re-upload output"} hoàn tất: ${json.links.length} liên kết GCS/NMS.`);
      } else {
        setMessage(`Cập nhật trạng thái thành công cho ${json.updated ?? 0} video.`);
      }
      setSelected(new Set());
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Yêu cầu xử lý thất bại");
    } finally {
      setLoading(false);
    }
  }

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function togglePreset(preset: string) {
    setPresets((current) => current.includes(preset) ? current.filter((item) => item !== preset) : [...current, preset]);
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

  const isLocalFolder = folder?.drive_folder_id.startsWith("local:") ?? params.id.startsWith("local-folder-");
  const readyForResize = videos.filter((video) => video.scan_status === "passed" && video.approval_status === "approved").length;
  const resizeCandidateCount = videos.filter((video) => {
    if (selected.size && !selected.has(video.id)) return false;
    return video.scan_status === "passed" && video.approval_status === "approved";
  }).length;
  const activePresetPackage =
    presets.length === presetPackages.all.length && presetPackages.all.every((preset) => presets.includes(preset)) ? "all" :
    presets.length === presetPackages.main.length && presetPackages.main.every((preset) => presets.includes(preset)) ? "main" :
    presets.length === presetPackages.meta.length && presetPackages.meta.every((preset) => presets.includes(preset)) ? "meta" :
    presets.length === 0 ? "none" :
    "custom";
  const selectedAppNames = appTags.length ? appTags : appTag ? [appTag] : [];
  const selectedToolApps = toolSettings?.apps?.filter((app) => selectedAppNames.includes(app.name)) ?? [];
  const selectedToolApp = selectedToolApps[0] ?? toolSettings?.selectedApp ?? null;
  const effectiveOutputFolder = outputFolder || toolSettings?.config?.output_folder || "";
  const metaBucket = toolSettings?.config?.gcs_streams?.Meta || toolSettings?.config?.gcs_bucket_global || selectedToolApp?.gcs_bucket || "";
  const googleBucket = toolSettings?.config?.gcs_streams?.Google || "";
  const activeBuckets = [
    toolSettings?.config?.use_meta !== false && metaBucket ? `Meta: ${metaBucket}` : "",
    toolSettings?.config?.use_google && googleBucket ? `Google: ${googleBucket}` : ""
  ].filter(Boolean);
  const effectiveGcsBucket = activeBuckets.join(" / ") || metaBucket;
  const gcsConfigured = Boolean((metaBucket || googleBucket) && (toolSettings?.hasGcsCredentials || selectedToolApp?.gcs_credentials));

  function createResize() {
    const ids = selectedIds();
    if (isLocalFolder) {
      return postAction("/api/local/resize-project", {
        folderId: params.id,
        videoIds: ids.length ? ids : undefined,
        presetKeys: presets,
        mode,
        periodScope,
        outputFolder: outputFolder || undefined,
        appTag: selectedAppNames[0] || undefined,
        appTags: selectedAppNames.length ? selectedAppNames : undefined,
        copyToUnc,
        uploadToGcs,
        backgroundColor: toolSettings?.config?.color_color,
        blurValue: toolSettings?.config?.blur_value
      });
    }
    return postAction("/api/resize-jobs", {
      folderId: params.id,
      videoIds: ids.length ? ids : undefined,
      presets,
      mode,
      destination,
      periodScope
    });
  }

  function uploadGcsOnly(source: "output" | "input") {
    const folderNames = folder?.name ? [folder.name] : undefined;
    return postAction("/api/local/gcs-upload", {
      source,
      appTags: selectedAppNames.length ? selectedAppNames : undefined,
      outputRoot: outputFolder || toolSettings?.config?.output_folder || undefined,
      folderNames: source === "output" ? folderNames : undefined
    });
  }

  return (
    <>
      <div className="project-header">
        <div>
          {folder?.project_id ? (
            <Link className="back-link" href={`/projects/${folder.project_id}`}>Trở lại dự án</Link>
          ) : (
            <Link className="back-link" href="/">Dự án</Link>
          )}
          <h1>Batch: {folder?.name ?? "Chi tiết Batch"}</h1>
          <p>Hiển thị danh sách {videos.length} video. Có {readyForResize} video đã đạt điều kiện QC & Duyệt, sẵn sàng tiến hành chạy Job Resize.</p>
        </div>
        <div className="header-actions">
          <Link href="/jobs">Xem Jobs</Link>
        </div>
      </div>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Đánh giá & Duyệt chất lượng hàng loạt</h2>
            <p>Chọn các video cần thao tác bằng hộp kiểm, chạy quét checklist thông số kỹ thuật tự động hoặc duyệt/từ chối hàng loạt.</p>
          </div>
        </div>
        <div className="toolbar" style={{ gap: "10px" }}>
          <select value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Bộ lọc video" style={{ maxWidth: "200px" }}>
            {filters.map((item) => <option key={item}>{item}</option>)}
          </select>
          <button disabled={loading} onClick={() => postAction("/api/scan-jobs", { folderId: params.id, videoIds: selectedIds().length ? selectedIds() : undefined })}>
            Quét checklist kỹ thuật
          </button>
          <button disabled={loading || !selected.size} onClick={() => postAction("/api/videos/approve", { videoIds: selectedIds() })}>
            Duyệt video đã chọn
          </button>
          <button className="primary" disabled={loading} onClick={() => postAction(`/api/folders/${params.id}/approve-passed`)}>
            Duyệt toàn bộ video PASS
          </button>
          <button disabled={loading || !selected.size} onClick={() => postAction("/api/videos/reject", { videoIds: selectedIds() })} style={{ color: "var(--danger)", borderColor: "rgba(239,68,68,0.3)" }}>
            Từ chối video đã chọn
          </button>
        </div>

        <div className="section-head resize-head">
          <div>
            <h2>Cấu hình xuất hình (Resize & Render)</h2>
            <p>Lưu ý: Hệ thống chỉ xử lý render đối với những video đạt trạng thái PASS + ĐÃ DUYỆT. Nếu không có video nào được chọn cụ thể, Job sẽ render toàn bộ các video đủ điều kiện trong batch.</p>
          </div>
        </div>
        <div className="action-panel">
          <div className="action-group">
            <span className="action-label">Xử lý nền khung hình</span>
            <select value={mode} onChange={(event) => setMode(event.target.value)} aria-label="Chế độ nền resize">
              <option value="blur">Làm mờ ảnh nền (Blur)</option>
              <option value="color">Đổ màu nền (Color)</option>
              <option value="scale_fill">Cắt lấp đầy khung hình (Crop)</option>
              <option value="none">Giữ nguyên gốc (No Background)</option>
            </select>
          </div>
          <div className="action-group">
            <span className="action-label">Kỳ báo cáo xuất</span>
            <div className="segmented" aria-label="Kỳ báo cáo xuất">
              <button className={periodScope === "day" ? "is-active" : ""} onClick={() => setPeriodScope("day")}>Theo ngày</button>
              <button className={periodScope === "week" ? "is-active" : ""} onClick={() => setPeriodScope("week")}>Theo tuần</button>
            </div>
          </div>
          <div className="action-group">
            <span className="action-label">Cổng upload đầu ra</span>
            <select value={destination} onChange={(event) => setDestination(event.target.value as "nms" | "drive")} aria-label="Cổng tải lên đầu ra" disabled={isLocalFolder}>
              <option value="nms">Hệ thống NMS</option>
              <option value="drive">Google Drive</option>
            </select>
          </div>
          <div className="action-group">
            <span className="action-label">App UNC/NMS</span>
            <select value={appTag} onChange={(event) => setSingleAppTarget(event.target.value)} aria-label="App UNC/NMS">
              <option value="">Chọn nhanh một app</option>
              {toolSettings?.apps?.map((app) => (
                <option key={app.name} value={app.name}>{app.name}{app.pinned ? " *" : ""}</option>
              ))}
            </select>
            <div className="app-target-grid compact">
              {toolSettings?.apps?.map((app) => (
                <label key={app.name} className={`check-option app-target ${selectedAppNames.includes(app.name) ? "is-active" : ""}`}>
                  <input type="checkbox" checked={selectedAppNames.includes(app.name)} onChange={() => toggleAppTarget(app.name)} />
                  <span>{app.name}{app.pinned ? " *" : ""}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="action-group action-wide">
            <span className="action-label">Thư mục output</span>
            <input value={outputFolder} onChange={(event) => setOutputFolder(event.target.value)} placeholder="Đường dẫn thư mục output giống tool resize" />
          </div>
          <div className="action-group">
            <span className="action-label">Sau render</span>
            <label className="toggle-line">
              <input type="checkbox" checked={copyToUnc} onChange={(event) => setCopyToUnc(event.target.checked)} />
              <span>Copy vào UNC</span>
            </label>
            <label className="toggle-line">
              <input type="checkbox" checked={uploadToGcs} onChange={(event) => setUploadToGcs(event.target.checked)} />
              <span>Upload GCS/NMS</span>
            </label>
          </div>
          <div className="action-group action-note">
            <span className="action-label">Thông tin từ tool resize</span>
            <span>UNC: {selectedToolApp?.folder || "-"}</span>
            <span>Output: {effectiveOutputFolder || "-"}</span>
            <span>GCS: {gcsConfigured ? effectiveGcsBucket : "Chưa sẵn sàng"}</span>
            <span>App: {selectedAppNames.length ? selectedAppNames.join(", ") : "-"}</span>
          </div>
          <div className="action-group action-wide">
            <span className="action-label">Gói kích thước</span>
            <div className="chip-row">
              <button className={activePresetPackage === "all" ? "is-active" : ""} onClick={() => setPresets(presetPackages.all)}>8 size chuẩn</button>
              <button className={activePresetPackage === "main" ? "is-active" : ""} onClick={() => setPresets(presetPackages.main)}>3 size chính</button>
              <button className={activePresetPackage === "meta" ? "is-active" : ""} onClick={() => setPresets(presetPackages.meta)}>4 size Meta</button>
              <button className={activePresetPackage === "none" ? "is-active" : ""} onClick={() => setPresets([])}>Bỏ chọn hết</button>
            </div>
          </div>
          <div className="action-group action-wide">
            <span className="action-label">Preset chi tiết</span>
            <div className="chip-row">
              {presetOptions.map((preset) => (
                <label key={preset.key} className={`check-option ${presets.includes(preset.key) ? "is-active" : ""}`}>
                  <input type="checkbox" checked={presets.includes(preset.key)} onChange={() => togglePreset(preset.key)} />
                  {preset.label}
                </label>
              ))}
            </div>
          </div>
          <div className="resize-checklist compact">
            <div className={`check-item ${resizeCandidateCount ? "is-ready" : ""}`}>
              <span>{resizeCandidateCount}</span>
              <strong>{selected.size ? "Video đã chọn khả dụng" : "Video khả dụng"}</strong>
            </div>
            <div className={`check-item ${presets.length ? "is-ready" : ""}`}>
              <span>{presets.length}</span>
              <strong>Kích thước xuất</strong>
            </div>
            <div className="check-item is-ready">
              <span>{periodScope === "day" ? "Ngày" : "Tuần"}</span>
              <strong>{periodScope === "day" ? (folder?.period_date ?? "Kỳ ngày") : (folder?.period_week ?? "Kỳ tuần")}</strong>
            </div>
            <div className={`check-item ${isLocalFolder || destination ? "is-ready" : ""}`}>
              <span>{isLocalFolder ? "LOCAL" : destination.toUpperCase()}</span>
              <strong>Mục tiêu đầu ra</strong>
            </div>
          </div>
          <button className="primary action-primary" disabled={loading || !presets.length || !resizeCandidateCount} onClick={createResize}>
            {loading ? "Đang xử lý Render..." : `Bắt đầu Render & Xuất file (${isLocalFolder ? "LOCAL + UNC/NMS" : `Tải lên ${destination.toUpperCase()}`})`}
          </button>
          <div className="upload-extra-actions">
            <button disabled={loading || !isLocalFolder || !gcsConfigured} onClick={() => uploadGcsOnly("output")}>Re-upload Output → NMS</button>
            <button disabled={loading || !gcsConfigured} onClick={() => uploadGcsOnly("input")}>Direct Input → NMS</button>
          </div>
        </div>
        {message ? <p className={`message ${message.toLowerCase().includes("thất bại") || message.toLowerCase().includes("lỗi") ? "error" : ""}`}>{message}</p> : null}
      </section>

      <section className="section">
        <table>
          <thead>
            <tr>
              <th className="checkbox-cell">
                <input 
                  type="checkbox" 
                  checked={filteredVideos.length > 0 && filteredVideos.every(v => selected.has(v.id))}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelected(new Set([...Array.from(selected), ...filteredVideos.map(v => v.id)]));
                    } else {
                      const next = new Set(selected);
                      filteredVideos.forEach(v => next.delete(v.id));
                      setSelected(next);
                    }
                  }}
                  aria-label="Chọn tất cả hiển thị"
                />
              </th>
              <th>Tên Video (Filename)</th>
              <th>Thời lượng</th>
              <th>Độ phân giải</th>
              <th>FPS</th>
              <th>Dung lượng</th>
              <th>Checklist</th>
              <th>Phê duyệt</th>
              <th>Chi tiết quét lỗi</th>
              <th>Đầu ra (Outputs)</th>
            </tr>
          </thead>
          <tbody>
            {filteredVideos.map((video) => {
              const failures = (video.scan_results ?? []).filter((result) => !result.passed);
              return (
                <tr key={video.id} className={selected.has(video.id) ? "selected-row" : ""}>
                  <td className="checkbox-cell">
                    <input type="checkbox" checked={selected.has(video.id)} onChange={() => toggle(video.id)} aria-label={`Chọn ${video.name}`} />
                  </td>
                  <td>
                    <strong>{video.name}</strong>
                    <div className="muted" style={{ fontSize: "11px", marginTop: "2px" }}>
                      Codec: {video.codec ? video.codec.toUpperCase() : "-"} {video.has_audio === false ? " | no audio" : ""}
                    </div>
                  </td>
                  <td className="nowrap">{video.duration_sec ? `${Number(video.duration_sec).toFixed(1)}s` : "-"}</td>
                  <td className="nowrap">{video.width && video.height ? `${video.width}x${video.height}` : "-"}</td>
                  <td>{video.fps ? Number(video.fps).toFixed(2) : "-"}</td>
                  <td className="nowrap">{formatBytes(video.size_bytes)}</td>
                  <td><StatusPill value={video.scan_status} /></td>
                  <td><StatusPill value={video.approval_status} /></td>
                  <td>
                    {failures.length ? (
                      <ul className="compact-list" style={{ color: "var(--danger)", fontSize: "12px" }}>
                        {failures.map((failure) => <li key={`${video.id}-${failure.rule_name}`}>{failure.rule_name}: {failure.reason}</li>)}
                      </ul>
                    ) : <span className="muted">-</span>}
                  </td>
                  <td>
                    {video.resize_outputs?.length ? (
                      <ul className="compact-list" style={{ fontSize: "12px" }}>
                        {video.resize_outputs.map((output) => (
                          <li key={`${output.preset}-${output.output_drive_file_id ?? output.output_url}`}>
                            <span className="muted" style={{ marginRight: "4px" }}>[{output.destination ?? "nms"}]</span>
                            {output.output_url ? (
                              <a href={output.output_url} target="_blank" style={{ color: "var(--primary-dark)", fontWeight: "700" }}>{output.preset}</a>
                            ) : output.output_drive_file_id ? (
                              <a href={`https://drive.google.com/file/d/${output.output_drive_file_id}/view`} target="_blank" style={{ color: "var(--primary-dark)", fontWeight: "700" }}>{output.preset} (Drive)</a>
                            ) : (
                              <span>{output.output_name ?? output.preset}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : <span className="muted">-</span>}
                  </td>
                </tr>
              );
            })}
            {!filteredVideos.length ? (
              <tr>
                <td colSpan={10} className="muted" style={{ textAlign: "center", padding: "30px" }}>Không tìm thấy video nào phù hợp với bộ lọc.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>
    </>
  );
}

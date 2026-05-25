"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthContext";
import { StatusPill } from "@/components/StatusPill";

type FolderRow = {
  id: string;
  drive_folder_id: string;
  name: string | null;
  status: string;
  source_type?: string;
  period_date?: string;
  period_week?: string;
  project?: { id: string; name: string; slug: string } | null;
  video_count: number;
  scanned_count: number;
  approved_count: number;
  failed_count: number;
};

type ToolApp = {
  name: string;
  folder: string;
  pinned: boolean;
  gcs_bucket?: string;
  gcs_credentials?: string;
  hasAsanaPat?: boolean;
};

type ToolConfig = {
  output_folder?: string;
  mode?: string;
  bg_style?: string;
  color_color?: string;
  blur_value?: string;
  move_destination?: string;
  selected_apps?: string[];
  use_gcs?: boolean;
  use_meta?: boolean;
  use_google?: boolean;
  gcs_bucket_global?: string;
  gcs_streams?: Record<string, string>;
  gcs_google_parent_folder?: string;
  gcs_google_channels_list?: string[];
  core_user?: string;
};

const presetPackages = {
  all: ["_11", "_23", "_32", "_34", "_43", "_45", "_169", "_916"],
  main: ["_916", "_169", "_11"],
  meta: ["_34", "_916", "_45", "_11"]
};

function formatDate(value?: string | null) {
  if (!value) return "-";
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

function makeDefaultBatchName() {
  return `Drive Batch ${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}`;
}

function splitLinks(raw: string) {
  return raw
    .split(/[\n,;]+/g)
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseBatchItems(raw: string) {
  return raw
    .split(/\n+/g)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [label, ...rest] = line.split("|");
      const link = (rest.length ? rest.join("|") : label).trim();
      return {
        label: rest.length ? label.trim() : "",
        link
      };
    })
    .filter((item) => item.link);
}

function presetLabelCount(presets: string[]) {
  if (presets.length === presetPackages.main.length && presetPackages.main.every((preset) => presets.includes(preset))) return "3 size chính";
  if (presets.length === presetPackages.meta.length && presetPackages.meta.every((preset) => presets.includes(preset))) return "4 size Meta";
  if (presets.length === presetPackages.all.length && presetPackages.all.every((preset) => presets.includes(preset))) return "8 size chuẩn";
  return `${presets.length} size`;
}

export default function DashboardPage() {
  const { permissions } = useAuth();
  const [folders, setFolders] = useState<FolderRow[]>([]);
  const [toolApps, setToolApps] = useState<ToolApp[]>([]);
  const [toolConfig, setToolConfig] = useState<ToolConfig | null>(null);
  const [toolDir, setToolDir] = useState("");
  const [batchName, setBatchName] = useState(makeDefaultBatchName);
  const [linksText, setLinksText] = useState("");
  const [resizeMode, setResizeMode] = useState("blur");
  const [periodScope, setPeriodScope] = useState<"day" | "week">("day");
  const [presets, setPresets] = useState<string[]>(presetPackages.main);
  const [outputFolder, setOutputFolder] = useState("");
  const [copyToUnc, setCopyToUnc] = useState(true);
  const [uploadMetaGcs, setUploadMetaGcs] = useState(false);
  const [uploadGoogleGcs, setUploadGoogleGcs] = useState(false);
  const [selectedAppNames, setSelectedAppNames] = useState<string[]>([]);
  const [appSearch, setAppSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [lastProject, setLastProject] = useState<{ id: string; name: string } | null>(null);

  async function loadFolders() {
    const res = await fetch("/api/folders", { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? "Không thể tải danh sách batch");
    setFolders(json.folders ?? []);
  }

  async function loadToolSettings() {
    const res = await fetch("/api/tool-resize-settings", { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) return;
    setToolApps(json.apps ?? []);
    setToolConfig(json.config ?? null);
    setToolDir(json.toolDir ?? "");
    setOutputFolder(json.config?.output_folder ?? "");
    setResizeMode(json.config?.bg_style ?? "blur");
    setUploadMetaGcs(Boolean(json.config?.use_gcs && json.config?.use_meta !== false));
    setUploadGoogleGcs(Boolean(json.config?.use_gcs && json.config?.use_google));
    const configured = json.config?.selected_apps?.length
      ? json.config.selected_apps
      : json.config?.move_destination
        ? [json.config.move_destination]
        : [];
    setSelectedAppNames(configured);
  }

  useEffect(() => {
    loadFolders().catch((error) => setMessage(error.message));
    loadToolSettings().catch(() => undefined);
  }, []);

  const visibleApps = useMemo(() => {
    const query = appSearch.trim().toLowerCase();
    return toolApps.filter((app) => !query || [app.name, app.folder].join(" ").toLowerCase().includes(query));
  }, [appSearch, toolApps]);

  const activeApps = useMemo(() => {
    const names = selectedAppNames.length ? selectedAppNames : toolConfig?.selected_apps?.length ? toolConfig.selected_apps : [];
    return toolApps.filter((app) => names.includes(app.name));
  }, [selectedAppNames, toolApps, toolConfig?.selected_apps]);

  const parsedItems = useMemo(() => parseBatchItems(linksText), [linksText]);
  const selectedAppPreview = useMemo(() => selectedAppNames.slice(0, 4), [selectedAppNames]);
  const selectedAppSummary = selectedAppNames.length ? selectedAppNames.join(" · ") : "Chưa chọn app đích";
  const metaBucket = toolConfig?.gcs_streams?.Meta || toolConfig?.gcs_bucket_global || activeApps[0]?.gcs_bucket || "";
  const youtubeBucket = toolConfig?.gcs_streams?.Google || "";
  const recentFolders = useMemo(() => folders.slice(0, 10), [folders]);
  const totals = useMemo(() => {
    const totalVideos = folders.reduce((sum, folder) => sum + folder.video_count, 0);
    const approved = folders.reduce((sum, folder) => sum + folder.approved_count, 0);
    const failed = folders.reduce((sum, folder) => sum + folder.failed_count, 0);
    return {
      batches: folders.length,
      videos: totalVideos,
      approved,
      failed,
      ready: approved
    };
  }, [folders]);

  function togglePresetPackage(next: string) {
    if (next === "all") return setPresets(presetPackages.all);
    if (next === "main") return setPresets(presetPackages.main);
    if (next === "meta") return setPresets(presetPackages.meta);
    return setPresets([]);
  }

  function togglePreset(preset: string) {
    setPresets((current) => current.includes(preset) ? current.filter((item) => item !== preset) : [...current, preset]);
  }

  function toggleApp(name: string) {
    setSelectedAppNames((current) => current.includes(name) ? current.filter((item) => item !== name) : [...current, name]);
  }

  function selectConfiguredApps() {
    setSelectedAppNames(toolConfig?.selected_apps?.length ? toolConfig.selected_apps : toolConfig?.move_destination ? [toolConfig.move_destination] : []);
  }

  function selectVisibleApps() {
    setSelectedAppNames(visibleApps.map((app) => app.name));
  }

  function clearApps() {
    setSelectedAppNames([]);
  }

  async function runBatch(event: FormEvent) {
    event.preventDefault();
    if (!permissions.canWriteWorkflow) {
      setMessage("Bạn cần tài khoản Editor/Admin để chạy batch.");
      return;
    }

    const items = parsedItems;
    if (!items.length) {
      setMessage("Dán ít nhất một dòng nội dung | link Drive.");
      return;
    }
    if (!presets.length) {
      setMessage("Chọn ít nhất một preset resize.");
      return;
    }

    setLoading(true);
    setMessage("Đang tải Drive folder...");
    try {
      const importRes = await fetch("/api/local/import-drive-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchName,
          items,
          linksText
        })
      });
      const importJson = await importRes.json();
      if (!importRes.ok) throw new Error(importJson.error ?? "Không thể import Drive batch");

      setLastProject({ id: importJson.project.id, name: importJson.project.name });
      setMessage(`Đã tải ${importJson.importedVideos} video từ ${importJson.importedFolders?.length ?? 0} folder. Đang resize...`);

      const resizeRes = await fetch("/api/local/resize-project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: importJson.project.id,
          presetKeys: presets,
          mode: resizeMode,
          periodScope,
          outputFolder: outputFolder || undefined,
          appTag: selectedAppNames[0] || undefined,
          appTags: selectedAppNames.length ? selectedAppNames : undefined,
          copyToUnc,
          uploadToGcs: uploadMetaGcs || uploadGoogleGcs,
          uploadMetaGcs,
          uploadGoogleGcs,
          backgroundColor: toolConfig?.color_color,
          blurValue: toolConfig?.blur_value,
          coreUser: toolConfig?.core_user
        })
      });
      const resizeJson = await resizeRes.json();
      if (!resizeRes.ok) throw new Error(resizeJson.error ?? "Không thể resize batch");

      const gcsText = [
        resizeJson.copiedUncLinks?.length ? `UNC ${resizeJson.copiedUncLinks.length}` : "",
        resizeJson.gcsLinks?.length ? `NMS ${resizeJson.gcsLinks.length}` : ""
      ].filter(Boolean).join(" / ");

      setMessage(`Xong: import ${importJson.importedFolders?.length ?? 0} folder, ${importJson.importedVideos} video, tạo ${resizeJson.outputs?.length ?? 0} output${gcsText ? `. ${gcsText}` : "."}`);
      setLinksText("");
      await loadFolders();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể xử lý batch");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <section className="section drive-intro">
        <div className="page-title">
          <div>
            <div className="eyebrow">Drive batch</div>
            <h1>Tải link Drive, đổi tên, resize và upload</h1>
            <p>Luồng chính chỉ còn nhập nhiều folder Drive một lúc, tự tải về local, đổi tên folder/video theo nội dung, rồi resize và đẩy lên NMS/YouTube.</p>
          </div>
          <div className="header-actions">
            <span className="open-button">{presetLabelCount(presets)}</span>
            <span className="open-button">{periodScope === "day" ? "Theo ngày" : "Theo tuần"}</span>
            {lastProject ? <Link className="open-button" href={`/projects/${lastProject.id}`}>Mở batch</Link> : null}
          </div>
        </div>

        <div className="metric-row drive-metrics">
          <div className="metric neutral"><span>Batch</span><strong>{totals.batches}</strong></div>
          <div className="metric info"><span>Video</span><strong>{totals.videos}</strong></div>
          <div className="metric ok"><span>Ready</span><strong>{totals.ready}</strong></div>
          <div className="metric warn"><span>Lỗi</span><strong>{totals.failed}</strong></div>
        </div>
      </section>

      <div className="drive-layout">
        <div className="drive-main">
          <form className="drive-workspace" onSubmit={runBatch}>
            <details className="tool-accordion drive-accordion" open>
              <summary>
                <div>
                  <span className="action-label">Bước 1</span>
                  <strong>Nhập nhiều link Drive</strong>
                  <small>Dán mỗi dòng một folder. App sẽ tải về local, đổi tên rồi chạy resize.</small>
                </div>
                <span>{parsedItems.length ? `${parsedItems.length} nội dung · ${batchName}` : "Chưa có dòng Drive hợp lệ"}</span>
              </summary>
              <div className="accordion-body drive-accordion-body">
                <div className="drive-card-head">
                  <div className="tool-summary">
                    <span>{parsedItems.length} dòng hợp lệ</span>
                    <span>{selectedAppNames.length ? `${selectedAppNames.length} app đích` : "Chưa chọn app đích"}</span>
                  </div>
                  <button
                    type="submit"
                    className="primary"
                    disabled={loading || !permissions.canWriteWorkflow || !parsedItems.length || !presets.length}
                  >
                    {loading ? "Đang xử lý..." : "Tải về + Resize + Upload"}
                  </button>
                </div>

                <div className="drive-input-grid">
                  <label className="action-group">
                    Tên batch
                    <input value={batchName} onChange={(event) => setBatchName(event.target.value)} placeholder="Drive Batch 2026-05-25" disabled={!permissions.canWriteWorkflow} />
                  </label>
                  <label className="action-group">
                    Chế độ nền
                    <select value={resizeMode} onChange={(event) => setResizeMode(event.target.value)} disabled={!permissions.canWriteWorkflow}>
                      <option value="blur">Làm mờ nền (Blur)</option>
                      <option value="color">Đổ màu nền (Color)</option>
                      <option value="scale_fill">Crop lấp đầy</option>
                      <option value="none">Không nền</option>
                    </select>
                  </label>
                </div>

                <label className="action-group drive-textarea-block">
                  Danh sách nội dung
                  <textarea
                    rows={7}
                    value={linksText}
                    onChange={(event) => setLinksText(event.target.value)}
                    placeholder={"Tên nội dung 1 | https://drive.google.com/drive/folders/...\nTên nội dung 2 | https://drive.google.com/drive/folders/..."}
                    disabled={!permissions.canWriteWorkflow}
                  />
                </label>

                <div className="drive-note-row">
                  <span>Hỗ trợ định dạng `Tên nội dung | link Drive`.</span>
                  <span>Nhận {parsedItems.length} dòng hợp lệ.</span>
                </div>
              </div>
            </details>

            <details className="tool-accordion drive-accordion" open>
              <summary>
                <div>
                  <span className="action-label">Bước 2</span>
                  <strong>Xuất file, preset và upload</strong>
                  <small>Chọn size, kỳ báo cáo, hậu xử lý và đường dẫn output.</small>
                </div>
                <span>{presetLabelCount(presets)} · {periodScope === "day" ? "Ngày" : "Tuần"} · {(uploadMetaGcs || uploadGoogleGcs) ? "Upload bật" : "Upload tắt"}</span>
              </summary>
              <div className="accordion-body drive-accordion-body">
                <div className="gcs-stream-grid compact drive-stream-grid">
                  <div className={`gcs-stream-card ${uploadMetaGcs ? "is-active" : ""}`}>
                    <div className="gcs-stream-head">
                      <div>
                        <span className="action-label">Meta NMS</span>
                        <strong>{metaBucket || "Chưa cấu hình"}</strong>
                      </div>
                      <StatusPill value={uploadMetaGcs ? "enabled" : "disabled"} />
                    </div>
                    <p>Upload output sang Meta bucket theo app tag đang chọn.</p>
                  </div>
                  <div className={`gcs-stream-card ${uploadGoogleGcs ? "is-active" : ""}`}>
                    <div className="gcs-stream-head">
                      <div>
                        <span className="action-label">YouTube GCS</span>
                        <strong>{youtubeBucket || "Chưa cấu hình"}</strong>
                      </div>
                      <StatusPill value={uploadGoogleGcs ? "enabled" : "disabled"} />
                    </div>
                    <p>Upload output sang bucket Google/YouTube nếu bật.</p>
                  </div>
                </div>

                <div className="action-panel action-panel-folded drive-action-panel">
                  <div className="action-group">
                    <span className="action-label">Resize preset</span>
                    <div className="chip-row">
                      <button type="button" className={presets.length === presetPackages.all.length ? "is-active" : ""} onClick={() => togglePresetPackage("all")}>8 size</button>
                      <button type="button" className={presets.length === presetPackages.main.length && presetPackages.main.every((preset) => presets.includes(preset)) ? "is-active" : ""} onClick={() => togglePresetPackage("main")}>3 size chính</button>
                      <button type="button" className={presets.length === presetPackages.meta.length && presetPackages.meta.every((preset) => presets.includes(preset)) ? "is-active" : ""} onClick={() => togglePresetPackage("meta")}>4 size Meta</button>
                      <button type="button" className={presets.length === 0 ? "is-active" : ""} onClick={() => togglePresetPackage("none")}>Bỏ hết</button>
                    </div>
                  </div>

                  <div className="action-group">
                    <span className="action-label">Period upload</span>
                    <div className="segmented">
                      <button type="button" className={periodScope === "day" ? "is-active" : ""} onClick={() => setPeriodScope("day")}>Theo ngày</button>
                      <button type="button" className={periodScope === "week" ? "is-active" : ""} onClick={() => setPeriodScope("week")}>Theo tuần</button>
                    </div>
                  </div>

                  <div className="action-group">
                    <span className="action-label">Sau render</span>
                    <label className="toggle-line">
                      <input type="checkbox" checked={copyToUnc} onChange={(event) => setCopyToUnc(event.target.checked)} disabled={!permissions.canWriteWorkflow} />
                      <span>Copy UNC</span>
                    </label>
                    <label className="toggle-line">
                      <input type="checkbox" checked={uploadMetaGcs} onChange={(event) => setUploadMetaGcs(event.target.checked)} disabled={!permissions.canWriteWorkflow || !metaBucket} />
                      <span>Upload Meta</span>
                    </label>
                    <label className="toggle-line">
                      <input type="checkbox" checked={uploadGoogleGcs} onChange={(event) => setUploadGoogleGcs(event.target.checked)} disabled={!permissions.canWriteWorkflow || !youtubeBucket} />
                      <span>Upload YouTube</span>
                    </label>
                  </div>

                  <div className="action-group action-wide">
                    <span className="action-label">Thư mục output</span>
                    <input value={outputFolder} onChange={(event) => setOutputFolder(event.target.value)} placeholder="Đường dẫn output từ tool resize" disabled={!permissions.canWriteWorkflow} />
                  </div>
                </div>
              </div>
            </details>

            <details className="tool-accordion drive-accordion" open={selectedAppNames.length > 0}>
              <summary>
                <div>
                  <span className="action-label">Bước 3</span>
                  <strong>App UNC/NMS</strong>
                  <small>Chọn app đích để đẩy output sang Meta, YouTube hoặc UNC nội bộ.</small>
                </div>
                <span>{selectedAppNames.length ? `${selectedAppNames.length} app đã chọn` : "Chưa chọn app đích"}</span>
              </summary>
              <div className="accordion-body drive-accordion-body">
                <div className="app-manager-tools">
                  <input value={appSearch} onChange={(event) => setAppSearch(event.target.value)} placeholder="Tìm app hoặc thư mục..." disabled={!permissions.canWriteWorkflow} />
                  <button type="button" onClick={selectConfiguredApps} disabled={!permissions.canWriteWorkflow}>Theo config</button>
                  <button type="button" onClick={selectVisibleApps} disabled={!permissions.canWriteWorkflow}>Chọn hết</button>
                  <button type="button" onClick={clearApps} disabled={!permissions.canWriteWorkflow}>Bỏ hết</button>
                </div>
                <div className="app-target-grid compact drive-app-grid">
                  {visibleApps.map((app) => (
                    <label key={app.name} className={`check-option app-target ${selectedAppNames.includes(app.name) ? "is-active" : ""}`}>
                      <input type="checkbox" checked={selectedAppNames.includes(app.name)} onChange={() => toggleApp(app.name)} disabled={!permissions.canWriteWorkflow} />
                      <span>{app.name}{app.pinned ? " *" : ""}</span>
                    </label>
                  ))}
                  {!visibleApps.length ? <span className="muted">Chưa có app trong tool config.</span> : null}
                </div>
                <span className="stream-status">{selectedAppSummary}</span>
              </div>
            </details>
          </form>

          {message ? <p className={`message drive-message ${message.toLowerCase().includes("không thể") || message.toLowerCase().includes("lỗi") ? "error" : ""}`}>{message}</p> : null}

          {lastProject ? (
            <section className="section drive-result">
              <div className="section-head">
                <div>
                  <h2>Batch gần nhất</h2>
                  <p>{lastProject.name}</p>
                </div>
                <Link href={`/projects/${lastProject.id}`} className="open-button">Mở batch</Link>
              </div>
            </section>
          ) : null}

          <section className="section drive-history">
            <div className="section-head">
              <div>
                <h2>Lịch sử import gần đây</h2>
                <p>Các folder vừa tải về local, đã đổi tên và sẵn sàng resize/upload.</p>
              </div>
            </div>

            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Folder</th>
                    <th>Project</th>
                    <th>Nguồn</th>
                    <th>Ngày / Tuần</th>
                    <th>Trạng thái</th>
                    <th>Video</th>
                    <th>Approved</th>
                    <th>Lỗi</th>
                  </tr>
                </thead>
                <tbody>
                  {recentFolders.map((folder) => (
                    <tr key={folder.id}>
                      <td>
                        <strong>{folder.name ?? folder.drive_folder_id}</strong>
                        <div className="muted">{folder.drive_folder_id}</div>
                      </td>
                      <td>{folder.project ? <Link href={`/projects/${folder.project.id}`}>{folder.project.name}</Link> : "-"}</td>
                      <td><StatusPill value={folder.source_type ?? "drive"} /></td>
                      <td>{formatDate(folder.period_date)}<div className="muted">{folder.period_week ?? "-"}</div></td>
                      <td><StatusPill value={folder.status} /></td>
                      <td>{folder.video_count}</td>
                      <td>{folder.approved_count}</td>
                      <td>{folder.failed_count}</td>
                    </tr>
                  ))}
                  {!recentFolders.length ? (
                    <tr>
                      <td colSpan={8} className="muted">Chưa có batch import nào.</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <aside className="drive-inspector">
          <div className="nms-card drive-inspector-card">
            <strong>Luồng thực thi</strong>
            <div className="workflow-steps drive-flow">
              <div className={`workflow-step ${parsedItems.length ? "is-ready" : ""}`}>
                <span>1</span>
                <strong>Nhập Drive</strong>
                <small>{parsedItems.length ? `${parsedItems.length} nội dung đã nhận` : "Dán danh sách folder"}</small>
              </div>
              <div className={`workflow-step ${presets.length ? "is-ready" : ""}`}>
                <span>2</span>
                <strong>Preset & period</strong>
                <small>{presetLabelCount(presets)} · {periodScope === "day" ? "theo ngày" : "theo tuần"}</small>
              </div>
              <div className={`workflow-step ${copyToUnc || uploadMetaGcs || uploadGoogleGcs ? "is-ready" : ""}`}>
                <span>3</span>
                <strong>Xuất file</strong>
                <small>{copyToUnc ? "UNC bật" : "UNC tắt"} · {uploadMetaGcs || uploadGoogleGcs ? "Upload bật" : "Upload tắt"}</small>
              </div>
              <div className={`workflow-step ${selectedAppNames.length ? "is-ready" : ""}`}>
                <span>4</span>
                <strong>Đẩy NMS / YouTube</strong>
                <small>{selectedAppNames.length ? `${selectedAppNames.length} app đích` : "Chưa chọn app"}</small>
              </div>
            </div>
          </div>

          <div className="nms-card drive-inspector-card">
            <strong>Thông tin tool hiện tại</strong>
            <span>Tool dir: {toolDir || "-"}</span>
            <span>Output default: {toolConfig?.output_folder || "-"}</span>
            <span>Mode: {toolConfig?.mode || "-"} / Background: {toolConfig?.bg_style || "-"}</span>
            <span>Core user: {toolConfig?.core_user || "-"}</span>
            <span>Meta: {metaBucket || "-"}</span>
            <span>YouTube: {youtubeBucket || "-"}</span>
            <div className="selected-app-chips">
              {selectedAppPreview.length ? selectedAppPreview.map((app) => <span key={app}>{app}</span>) : <span>Chưa chọn app đích.</span>}
              {selectedAppNames.length > selectedAppPreview.length ? <span>+{selectedAppNames.length - selectedAppPreview.length}</span> : null}
            </div>
            {lastProject ? <Link className="open-button" href={`/projects/${lastProject.id}`}>Mở batch gần nhất</Link> : null}
          </div>
        </aside>
      </div>
    </>
  );
}

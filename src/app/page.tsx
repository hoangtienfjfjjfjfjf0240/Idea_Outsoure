"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { StatusPill } from "@/components/StatusPill";
import { isoDate, isoWeek } from "@/lib/period";

type Project = {
  id: string;
  name: string;
  slug: string;
  subtitle?: string | null;
  theme_color?: string | null;
  nms_path?: string | null;
  baseline_created_date?: string | null;
  folder_count: number;
  today_folder_count: number;
  week_folder_count: number;
  video_count: number;
  passed_count: number;
  approved_count: number;
  failed_count: number;
  success_rate: number;
};

type Folder = {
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
  input_folders?: string[];
  output_folder?: string;
  mode?: string;
  bg_style?: string;
  move_destination?: string;
  selected_apps?: string[];
  use_gcs?: boolean;
  use_meta?: boolean;
  use_google?: boolean;
  gcs_bucket_global?: string;
  gcs_streams?: Record<string, string>;
  gcs_google_parent_folder?: string;
  gcs_google_channels_list?: string[];
};

function formatDate(value?: string | null) {
  if (!value) return "-";
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

export default function DashboardPage() {
  const [projectName, setProjectName] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [periodFilter, setPeriodFilter] = useState<"all" | "today" | "week">("all");
  const [projects, setProjects] = useState<Project[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [toolApps, setToolApps] = useState<ToolApp[]>([]);
  const [toolConfig, setToolConfig] = useState<ToolConfig | null>(null);
  const [toolDir, setToolDir] = useState("");
  const [selectedToolApp, setSelectedToolApp] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();
  const currentPeriod = useMemo(() => ({ today: isoDate(), week: isoWeek() }), []);

  async function loadAll() {
    const [projectRes, folderRes] = await Promise.all([
      fetch("/api/projects", { cache: "no-store" }),
      fetch("/api/folders", { cache: "no-store" })
    ]);
    const projectJson = await projectRes.json();
    const folderJson = await folderRes.json();
    if (!projectRes.ok) throw new Error(projectJson.error ?? "Không thể tải danh sách dự án");
    if (!folderRes.ok) throw new Error(folderJson.error ?? "Không thể tải danh sách batch");
    setProjects(projectJson.projects);
    setFolders(folderJson.folders);
  }

  async function loadToolSettings() {
    const res = await fetch("/api/tool-resize-settings", { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) return;
    setToolApps(json.apps ?? []);
    setToolConfig(json.config ?? null);
    setToolDir(json.toolDir ?? "");
    const defaultApp = json.config?.selected_apps?.[0] ?? json.config?.move_destination ?? json.selectedApp?.name ?? "";
    setSelectedToolApp(defaultApp);
    if (!projectName && defaultApp) setProjectName(defaultApp);
  }

  useEffect(() => {
    loadAll().catch((error) => setMessage(error.message));
    loadToolSettings().catch(() => undefined);
  }, []);

  const selectedApp = useMemo(
    () => toolApps.find((app) => app.name === selectedToolApp) ?? null,
    [selectedToolApp, toolApps]
  );
  const configuredApps = useMemo(() => {
    const names = toolConfig?.selected_apps?.length ? toolConfig.selected_apps : selectedToolApp ? [selectedToolApp] : [];
    return toolApps.filter((app) => names.includes(app.name));
  }, [selectedToolApp, toolApps, toolConfig?.selected_apps]);
  const metaBucket = toolConfig?.gcs_streams?.Meta || toolConfig?.gcs_bucket_global || "";
  const youtubeBucket = toolConfig?.gcs_streams?.Google || "";

  const visibleProjects = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return projects.filter((project) => {
      const matchesPeriod =
        periodFilter === "today"
          ? project.today_folder_count > 0 || project.baseline_created_date === currentPeriod.today
          : periodFilter === "week"
            ? project.week_folder_count > 0
            : true;
      const searchable = [project.name, project.slug, project.subtitle, project.nms_path].filter(Boolean).join(" ").toLowerCase();
      return matchesPeriod && (!query || searchable.includes(query));
    });
  }, [currentPeriod.today, periodFilter, projects, searchTerm]);

  const visibleFolders = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return folders.filter((folder) => {
      const matchesPeriod =
        periodFilter === "today"
          ? folder.period_date === currentPeriod.today
          : periodFilter === "week"
            ? folder.period_week === currentPeriod.week
            : true;
      const searchable = [folder.name, folder.drive_folder_id, folder.project?.name, folder.project?.slug].filter(Boolean).join(" ").toLowerCase();
      return matchesPeriod && (!query || searchable.includes(query));
    });
  }, [currentPeriod.today, currentPeriod.week, folders, periodFilter, searchTerm]);

  const totals = useMemo(() => {
    const totalVideos = visibleProjects.reduce((sum, project) => sum + project.video_count, 0);
    const passed = visibleProjects.reduce((sum, project) => sum + project.passed_count, 0);
    const failed = visibleProjects.reduce((sum, project) => sum + project.failed_count, 0);
    return {
      projects: visibleProjects.length,
      totalVideos,
      processing: Math.max(totalVideos - passed - failed, 0),
      successRate: totalVideos ? Math.round((passed / totalVideos) * 100) : 0
    };
  }, [visibleProjects]);

  async function createProject(event: FormEvent) {
    event.preventDefault();
    if (!projectName.trim()) return;
    setLoading(true);
    setMessage("");
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: projectName.trim(),
          nmsPath: selectedApp?.folder ?? null,
          subtitle: selectedToolApp ? `Ứng dụng: ${selectedToolApp}` : null
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Không thể tạo dự án");
      setProjectName("");
      await loadAll();
      router.push(`/projects/${json.project.id}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể tạo dự án");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <section className="filter-bar">
        <button className={periodFilter === "all" ? "is-active" : ""} onClick={() => setPeriodFilter("all")}>Tất cả</button>
        <button className={periodFilter === "today" ? "is-active" : ""} onClick={() => setPeriodFilter("today")}>Hôm nay</button>
        <button className={periodFilter === "week" ? "is-active" : ""} onClick={() => setPeriodFilter("week")}>Tuần này</button>
        <input
          aria-label="Tìm kiếm"
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          placeholder="Tìm app, batch, nguồn upload..."
        />
      </section>

      <section className="hero-panel dashboard-control-panel">
        <form className="create-inline" onSubmit={createProject}>
          <div className="create-inline-row">
            <label>
              Tên dự án/app
              <input value={projectName} onChange={(event) => setProjectName(event.target.value)} placeholder="Ví dụ: iOS_Heart_Rate" />
            </label>
            <label>
              App trong tool resize
              <select
                aria-label="App trong tool resize"
                value={selectedToolApp}
                onChange={(event) => {
                  setSelectedToolApp(event.target.value);
                  if (event.target.value) setProjectName(event.target.value);
                }}
              >
                <option value="">Chọn app UNC/NMS</option>
                {toolApps.map((app) => (
                  <option key={app.name} value={app.name}>{app.name}{app.pinned ? " *" : ""}</option>
                ))}
              </select>
            </label>
            <button className="primary" disabled={loading || !projectName.trim()}>Tạo dự án</button>
          </div>
        </form>

        <div className="metric-row">
          <div className="metric neutral"><span>Dự án</span><strong>{totals.projects}</strong></div>
          <div className="metric info"><span>Video</span><strong>{totals.totalVideos}</strong></div>
          <div className="metric warn"><span>Chờ xử lý</span><strong>{totals.processing}</strong></div>
          <div className="metric ok"><span>Tỉ lệ pass</span><strong>{totals.successRate}%</strong></div>
        </div>
      </section>

      {message ? <p className={`message ${message.toLowerCase().includes("không thể") ? "error" : ""}`}>{message}</p> : null}

      <section className="section tool-manager-panel">
        <div className="section-head">
          <div>
            <h2>Quản lý app từ tool Python</h2>
            <p>Đọc trực tiếp `config.json` và `custom_links.json` của tool resize để chọn app UNC/NMS và luồng cloud.</p>
          </div>
          <span className="open-button">{toolApps.length} app đã lưu</span>
        </div>
        <div className="tool-manager-grid">
          <div className="nms-card">
            <strong>JSON đang đọc</strong>
            <span>Thư mục tool: {toolDir || "-"}</span>
            <span>Output mặc định: {toolConfig?.output_folder || "-"}</span>
            <span>Mode: {toolConfig?.mode || "-"} / Background: {toolConfig?.bg_style || "-"}</span>
            <span>Input folders: {toolConfig?.input_folders?.length ?? 0}</span>
          </div>
          <div className="gcs-stream-grid compact">
            <div className={`gcs-stream-card ${toolConfig?.use_meta !== false && metaBucket ? "is-active" : ""}`}>
              <div className="gcs-stream-head">
                <div>
                  <span className="action-label">Meta NMS</span>
                  <strong>{metaBucket || "Chưa cấu hình"}</strong>
                </div>
                <StatusPill value={toolConfig?.use_meta !== false && metaBucket ? "enabled" : "disabled"} />
              </div>
              <p>Upload theo prefix app đang chọn trong custom_links.json.</p>
            </div>
            <div className={`gcs-stream-card ${toolConfig?.use_google && youtubeBucket ? "is-active" : ""}`}>
              <div className="gcs-stream-head">
                <div>
                  <span className="action-label">YouTube NMS</span>
                  <strong>{youtubeBucket || "Chưa cấu hình"}</strong>
                </div>
                <StatusPill value={toolConfig?.use_google && youtubeBucket ? "enabled" : "disabled"} />
              </div>
              <p>Folder cha: {toolConfig?.gcs_google_parent_folder || "-"}</p>
            </div>
          </div>
          <div className="tool-app-preview">
            <div className="app-manager-head">
              <span className="action-label">App trong config</span>
              <strong>{configuredApps.length || 0} app</strong>
            </div>
            <div className="app-target-grid compact">
              {(configuredApps.length ? configuredApps : toolApps.slice(0, 12)).map((app) => (
                <div key={app.name} className="app-target">
                  <span>{app.name}</span>
                  {app.hasAsanaPat ? <StatusPill value="enabled" /> : null}
                </div>
              ))}
            </div>
            <span className="small-note">{selectedApp?.folder || "Chọn app để xem đường dẫn UNC/NMS"}</span>
          </div>
        </div>
      </section>

      <section className="project-grid">
        {visibleProjects.map((project) => {
          const color = project.theme_color ?? "#2563eb";
          const progress = project.video_count ? Math.round((project.passed_count / project.video_count) * 100) : 0;
          return (
            <Link className="project-card" key={project.id} href={`/projects/${project.id}`} style={{ "--card-accent": color } as CSSProperties}>
              <div className="card-topline" />
              <div className="card-head">
                <div>
                  <h2>{project.name}</h2>
                  <p>{project.subtitle ?? project.nms_path ?? "Chưa có đường dẫn NMS"}</p>
                </div>
              </div>
              <div className="mini-stats">
                <span><strong>{project.video_count}</strong><small>Tổng</small></span>
                <span className="success"><strong>{project.passed_count}</strong><small>Pass</small></span>
                <span className="danger"><strong>{project.failed_count}</strong><small>Lỗi</small></span>
              </div>
              <div className="progress-label"><span>Tiến độ QC</span><b>{progress}%</b></div>
              <div className="progress"><span style={{ width: `${progress}%`, background: color }} /></div>
              <div className="card-footer">
                <span>Tạo ngày {formatDate(project.baseline_created_date)}</span>
                <span className="open-button">Mở dự án</span>
              </div>
            </Link>
          );
        })}
        {!visibleProjects.length ? (
          <div className="section empty-state" style={{ gridColumn: "1 / -1" }}>
            <strong>Chưa có dự án phù hợp</strong>
            <p>Tạo dự án theo app trong tool resize, sau đó upload video để bắt đầu QC.</p>
          </div>
        ) : null}
      </section>

      <section className="section">
        <div className="page-title">
          <div>
            <h1>Batch gần đây</h1>
            <p>Các batch upload/import dùng để quét checklist, duyệt video và chạy resize hàng loạt.</p>
          </div>
          <Link href="/jobs" className="open-button">Xem tiến trình</Link>
        </div>
        <table>
          <thead>
            <tr>
              <th>Batch</th>
              <th>App</th>
              <th>Nguồn</th>
              <th>Ngày / Tuần</th>
              <th>Trạng thái</th>
              <th>Video</th>
              <th>Đã quét</th>
              <th>Đã duyệt</th>
              <th>Lỗi</th>
            </tr>
          </thead>
          <tbody>
            {visibleFolders.map((folder) => (
              <tr key={folder.id}>
                <td>
                  <Link href={`/folders/${folder.id}`}><strong>{folder.name ?? folder.drive_folder_id}</strong></Link>
                  <div className="muted">{folder.drive_folder_id}</div>
                </td>
                <td>{folder.project?.name ?? "-"}</td>
                <td><StatusPill value={folder.source_type ?? "drive"} /></td>
                <td>{folder.period_date ?? "-"}<div className="muted">{folder.period_week}</div></td>
                <td><StatusPill value={folder.status} /></td>
                <td>{folder.video_count}</td>
                <td>{folder.scanned_count}</td>
                <td>{folder.approved_count}</td>
                <td>{folder.failed_count}</td>
              </tr>
            ))}
            {!visibleFolders.length ? (
              <tr>
                <td colSpan={9} className="muted">Chưa có batch video.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>
    </>
  );
}

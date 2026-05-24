"use client";

import { useEffect, useState } from "react";
import { StatusPill } from "@/components/StatusPill";

type Job = {
  id: string;
  type: string;
  status: string;
  progress: number;
  total_items: number;
  processed_items: number;
  error_message: string | null;
  created_at: string;
};

type JobDetail = {
  job: Job;
  items: Array<{ id: string; status: string; progress: number; error_message: string | null; videos: { name: string } | null }>;
  outputs: Array<{ id: string; preset: string; destination: string | null; output_url: string | null; output_drive_file_id: string | null; output_name: string | null; videos: { name: string } | null }>;
};

function formatDate(value?: string | null) {
  if (!value) return "-";
  return new Date(value).toLocaleString("vi-VN");
}

export default function JobsPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [detail, setDetail] = useState<JobDetail | null>(null);
  const [message, setMessage] = useState("");
  const [localMode, setLocalMode] = useState(false);

  async function loadJobs() {
    const res = await fetch("/api/jobs", { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? "Không thể tải tiến trình");
    setJobs(json.jobs ?? []);
    setLocalMode(Boolean(json.localFallback));
    if (json.localFallback) setMessage("Đang chạy chế độ local: tác vụ scan/resize hoàn tất trực tiếp trong màn Dự án hoặc Batch.");
  }

  async function loadDetail(id: string) {
    const res = await fetch(`/api/jobs/${id}`, { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? "Không thể tải chi tiết tiến trình");
    setDetail(json);
  }

  useEffect(() => {
    loadJobs().catch((error) => setMessage(error.message));
    const timer = window.setInterval(() => {
      loadJobs().catch(() => undefined);
      if (detail?.job.id) loadDetail(detail.job.id).catch(() => undefined);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [detail?.job.id]);

  return (
    <>
      <div className="project-header">
        <div>
          <h1>Tiến trình xử lý</h1>
          <p>Theo dõi job chạy nền khi dùng Supabase/worker. Với dữ liệu local, scan và resize trả kết quả ngay tại màn Dự án hoặc Batch.</p>
        </div>
      </div>

      {message ? <p className={`message ${message.toLowerCase().includes("không thể") ? "error" : ""}`}>{message}</p> : null}

      <div className={`jobs-layout ${detail ? "has-detail" : ""}`}>
        <section className="section">
          <div className="section-head">
            <div>
              <h2>Hàng đợi</h2>
              <p>{localMode ? "Không có hàng đợi nền trong chế độ local." : "Chọn một job để xem lỗi, item con và output."}</p>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Mã job</th>
                <th>Loại</th>
                <th>Trạng thái</th>
                <th>Tiến độ</th>
                <th>Items</th>
                <th>Thời gian</th>
                <th>Lỗi</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => (
                <tr key={job.id} onClick={() => loadDetail(job.id)} className={detail?.job.id === job.id ? "selected-row" : ""} style={{ cursor: "pointer" }}>
                  <td className="nowrap"><strong>{job.id.slice(0, 8).toUpperCase()}</strong></td>
                  <td>{job.type}</td>
                  <td><StatusPill value={job.status} /></td>
                  <td>
                    <div className="progress"><span style={{ width: `${job.progress ?? 0}%`, background: job.status === "failed" ? "var(--rose)" : "var(--primary)" }} /></div>
                    <div className="muted">{job.progress ?? 0}%</div>
                  </td>
                  <td>{job.processed_items}/{job.total_items}</td>
                  <td>{formatDate(job.created_at)}</td>
                  <td className="error">{job.error_message ?? "-"}</td>
                </tr>
              ))}
              {!jobs.length ? (
                <tr>
                  <td colSpan={7} className="muted">Chưa có job nền. Hãy dùng Dự án/Batch để scan checklist hoặc render resize.</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </section>

        {detail ? (
          <section className="section">
            <div className="section-head">
              <div>
                <h2>{detail.job.type.toUpperCase()} {detail.job.id.slice(0, 8).toUpperCase()}</h2>
                <p>{detail.items.length} item, {detail.outputs.length} output.</p>
              </div>
              <StatusPill value={detail.job.status} />
            </div>

            <h3 className="rule-section-title">Item xử lý</h3>
            <table>
              <thead>
                <tr>
                  <th>Video</th>
                  <th>Trạng thái</th>
                  <th>Tiến độ</th>
                  <th>Lỗi</th>
                </tr>
              </thead>
              <tbody>
                {detail.items.map((item) => (
                  <tr key={item.id}>
                    <td>{item.videos?.name ?? item.id}</td>
                    <td><StatusPill value={item.status} /></td>
                    <td>{item.progress}%</td>
                    <td className="error">{item.error_message ?? "-"}</td>
                  </tr>
                ))}
                {!detail.items.length ? <tr><td colSpan={4} className="muted">Không có item.</td></tr> : null}
              </tbody>
            </table>

            <h3 className="rule-section-title">Output</h3>
            <table>
              <thead>
                <tr>
                  <th>Preset</th>
                  <th>Đích</th>
                  <th>Link</th>
                </tr>
              </thead>
              <tbody>
                {detail.outputs.map((output) => (
                  <tr key={output.id}>
                    <td>{output.preset}</td>
                    <td>{output.destination ?? "-"}</td>
                    <td>
                      {output.output_url ? (
                        <a href={output.output_url} target="_blank">{output.output_name ?? "Mở output"}</a>
                      ) : output.output_drive_file_id ? (
                        <a href={`https://drive.google.com/file/d/${output.output_drive_file_id}/view`} target="_blank">Mở Drive</a>
                      ) : "-"}
                    </td>
                  </tr>
                ))}
                {!detail.outputs.length ? <tr><td colSpan={3} className="muted">Chưa có output.</td></tr> : null}
              </tbody>
            </table>
          </section>
        ) : null}
      </div>
    </>
  );
}

export function StatusPill({ value }: { value?: string | null }) {
  const normalized = value ?? "unknown";
  const className =
    normalized === "passed" || normalized === "approved" || normalized === "done" || normalized === "win" || normalized === "enabled" || normalized === "admin"
      ? "ok"
      : normalized === "failed" || normalized === "rejected" || normalized === "fail" || normalized === "disabled"
        ? "fail"
      : normalized === "queued" || normalized === "running" || normalized === "pending" || normalized === "needs_fix"
        ? "wait"
        : "neutral";

  const labels: Record<string, string> = {
    admin: "Admin",
    approved: "Đã duyệt",
    disabled: "Tắt",
    done: "Xong",
    editor: "Editor",
    enabled: "Bật",
    fail: "Lỗi",
    failed: "Lỗi",
    needs_fix: "Cần sửa",
    not_scanned: "Chưa quét",
    passed: "Pass",
    pending: "Chờ",
    queued: "Đang chờ",
    rejected: "Từ chối",
    running: "Đang chạy",
    viewer: "Viewer",
    unknown: "Không rõ",
    win: "Win"
  };

  return <span className={`pill ${className}`}>{labels[normalized] ?? normalized.replace("_", " ")}</span>;
}

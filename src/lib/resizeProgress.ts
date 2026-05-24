export type ResizeProgressStatus = "queued" | "running" | "done" | "failed";

export type ResizeProgress = {
  id: string;
  status: ResizeProgressStatus;
  percent: number;
  label: string;
  detail?: string;
  current?: string;
  total?: number;
  completed?: number;
  updatedAt: string;
  createdAt: string;
};

type ProgressStore = Map<string, ResizeProgress>;

const globalProgress = globalThis as typeof globalThis & {
  __quetResizeProgress?: ProgressStore;
};

function store() {
  if (!globalProgress.__quetResizeProgress) {
    globalProgress.__quetResizeProgress = new Map();
  }
  return globalProgress.__quetResizeProgress;
}

function clampPercent(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function createResizeProgress(id: string, label = "Đang chuẩn bị xử lý") {
  const now = new Date().toISOString();
  const row: ResizeProgress = {
    id,
    status: "running",
    percent: 1,
    label,
    createdAt: now,
    updatedAt: now
  };
  store().set(id, row);
  return row;
}

export function getResizeProgress(id: string) {
  return store().get(id) ?? null;
}

export function updateResizeProgress(id: string | undefined, patch: Partial<Omit<ResizeProgress, "id" | "createdAt">>) {
  if (!id) return null;
  const current = store().get(id) ?? createResizeProgress(id);
  const next: ResizeProgress = {
    ...current,
    ...patch,
    percent: patch.percent === undefined ? current.percent : clampPercent(patch.percent),
    updatedAt: new Date().toISOString()
  };
  store().set(id, next);
  return next;
}

export function finishResizeProgress(id: string | undefined, label = "Hoàn tất xử lý") {
  return updateResizeProgress(id, { status: "done", percent: 100, label });
}

export function failResizeProgress(id: string | undefined, error: string) {
  return updateResizeProgress(id, {
    status: "failed",
    percent: 100,
    label: "Xử lý thất bại",
    detail: error
  });
}

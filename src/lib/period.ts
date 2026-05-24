const DEFAULT_TIME_ZONE = "Asia/Bangkok";

function zonedParts(input = new Date(), timeZone = DEFAULT_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(input);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    year: Number(value.year),
    month: Number(value.month),
    day: Number(value.day)
  };
}

export function isoDate(input = new Date()) {
  const { year, month, day } = zonedParts(input);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function isoWeek(input = new Date()) {
  const { year, month, day: monthDay } = zonedParts(input);
  return isoWeekFromParts(year, month, monthDay);
}

function isoWeekFromParts(year: number, month: number, monthDay: number) {
  const date = new Date(Date.UTC(year, month - 1, monthDay));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export function isoWeekFromDateString(value?: string | null) {
  if (!value) return isoWeek();
  const [year, month, monthDay] = value.split("-").map(Number);
  if (!year || !month || !monthDay) return isoWeek();
  return isoWeekFromParts(year, month, monthDay);
}

export function slugify(value: string) {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Pure report helpers shared by the reports panel and the Next.js reports route.
// Contract: docs/API_CONTRACT.md (GET /api/reports). Mirrors php-backend/src/reports.php.
import { roles, type Role } from "@/types/crm";

export const REPORT_TZ = "Asia/Tehran";
export const REPORT_MAX_DAYS = 366;
const TEHRAN_OFFSET_MS = 210 * 60 * 1000; // Asia/Tehran is UTC+03:30 with no DST since 2022.
const DAY_MS = 86_400_000;

export type ReportStatus = "all" | "active" | "won" | "lost";
export type ReportFilters = { from: string; to: string; assignedTo: string; status: ReportStatus };
export class ReportInputError extends Error {}

export type ReportMember = { userId: string | null; name: string; role: Role | null; leads: number; won: number; lost: number; reports: number; closeRate: number | null };
export type ReportData = {
  range: { from: string; to: string; timezone: string };
  filters: { assignedTo: string; status: string };
  empty: boolean;
  totals: { leads: number; active: number; won: number; lost: number; unassigned: number; assigned?: number; overdue?: number; converted?: number; reports: number; closeRate: number | null; conversionRate?: number | null };
  funnel: { stage: string | null; count: number }[];
  sources?: { source: string; count: number }[];
  transitions?: { fromStage: string | null; toStage: string | null; count: number }[];
  outcomes: { outcome: string; count: number }[];
  series: { day: string; count: number }[];
  members: ReportMember[];
  definitions: Record<string, string>;
};

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const statuses: ReportStatus[] = ["all", "active", "won", "lost"];

export function tehranToday(now = new Date()): string {
  return new Date(now.getTime() + TEHRAN_OFFSET_MS).toISOString().slice(0, 10);
}

// Returns UTC midnight of a Gregorian YYYY-MM-DD calendar day, after strict validation.
function parseDay(value: string): number {
  if (!dayPattern.test(value)) throw new ReportInputError("تاریخ باید به صورت YYYY-MM-DD (میلادی) باشد.");
  const [year, month, day] = value.split("-").map(Number);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new ReportInputError("تاریخ گزارش نامعتبر است.");
  }
  return ms;
}

const addDays = (value: string, days: number) => new Date(parseDay(value) + days * DAY_MS).toISOString().slice(0, 10);

export function parseReportFilters(params: URLSearchParams, today = tehranToday()): ReportFilters {
  const to = params.get("to") ?? today;
  const from = params.get("from") ?? addDays(today, -29);
  const status = (params.get("status") ?? "all") as ReportStatus;
  const rawAssignee = params.get("assignedTo") ?? "all";
  const fromMs = parseDay(from);
  const toMs = parseDay(to);
  if (fromMs > toMs) throw new ReportInputError("تاریخ شروع نباید بعد از تاریخ پایان باشد.");
  if ((toMs - fromMs) / DAY_MS >= REPORT_MAX_DAYS) throw new ReportInputError("بازه گزارش حداکثر ۳۶۶ روز است.");
  if (!statuses.includes(status)) throw new ReportInputError("وضعیت انتخاب‌شده معتبر نیست.");
  let assignedTo = rawAssignee;
  if (rawAssignee !== "all" && rawAssignee !== "unassigned") {
    if (!uuidPattern.test(rawAssignee)) throw new ReportInputError("مسئول انتخاب‌شده معتبر نیست.");
    assignedTo = rawAssignee.toLowerCase();
  }
  return { from, to, assignedTo, status };
}

// UTC bounds [start, stop) for the Tehran calendar range, formatted as stored in MariaDB/PostgreSQL.
export function reportWindow(filters: ReportFilters) {
  const utcText = (ms: number) => new Date(ms - TEHRAN_OFFSET_MS).toISOString().slice(0, 19).replace("T", " ");
  return {
    start: utcText(parseDay(filters.from)),
    stop: utcText(parseDay(filters.to) + DAY_MS),
  };
}

export function reportQuery(filters: ReportFilters): string {
  return new URLSearchParams({ from: filters.from, to: filters.to, assignedTo: filters.assignedTo, status: filters.status }).toString();
}

export const closeRate = (won: number, lost: number) => (won + lost > 0 ? Math.round((won / (won + lost)) * 10000) / 10000 : null);

// Protects spreadsheet consumers: values starting with a formula trigger are prefixed with an apostrophe,
// and every cell is quoted when it contains a delimiter, quote, or line break.
export function safeCsvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function reportToCsv(report: ReportData): string {
  const t = report.totals;
  const rows: unknown[][] = [
    ["گزارش", "SAZA CRM"],
    ["از تاریخ (میلادی)", report.range.from],
    ["تا تاریخ (میلادی)", report.range.to],
    ["منطقه زمانی", report.range.timezone],
    [],
    ["شاخص", "مقدار"],
    ["پرونده‌های ایجادشده", t.leads],
    ["پرونده‌های فعال", t.active],
    ["عقد قرارداد", t.won],
    ["از دست رفته", t.lost],
    ["بدون مسئول", t.unassigned],
    ["گزارش‌های پیگیری", t.reports],
    ["نرخ عقد", t.closeRate === null ? "" : `${Math.round(t.closeRate * 100)}%`],
    [],
    ["مرحله ارتباط", "تعداد"],
    ...report.funnel.map((row) => [row.stage ?? "ثبت نشده", row.count]),
    [],
    ["نتیجه تماس", "تعداد"],
    ...report.outcomes.map((row) => [row.outcome, row.count]),
    [],
    ["کارشناس", "نقش", "پرونده‌های بازه", "عقد قرارداد", "از دست رفته", "گزارش‌های ثبت‌شده", "نرخ عقد"],
    ...report.members.map((m) => [m.name, m.role ? roles[m.role] : "", m.leads, m.won, m.lost, m.reports, m.closeRate === null ? "" : `${Math.round(m.closeRate * 100)}%`]),
  ];
  return "\uFEFF" + rows.map((row) => row.map(safeCsvCell).join(",")).join("\r\n");
}

const digits = "۰۱۲۳۴۵۶۷۸۹";
const latn = "0123456789";
const arab = "٠١٢٣٤٥٦٧٨٩";
const persian = new Intl.DateTimeFormat("en-US-u-ca-persian-nu-latn", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" });
const tehran = new Intl.DateTimeFormat("en-CA-u-ca-gregory-nu-latn", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" });
const pretty = new Intl.DateTimeFormat("fa-IR", { timeZone: "Asia/Tehran", day: "numeric", month: "long", year: "numeric" });
const long = new Intl.DateTimeFormat("fa-IR", { timeZone: "Asia/Tehran", weekday: "long", month: "long", day: "numeric" });
const dayName = new Intl.DateTimeFormat("fa-IR", { timeZone: "UTC", weekday: "short" });
const number = new Intl.NumberFormat("fa-IR");
const dayMs = 86_400_000;
const parts = (date: Date, format: Intl.DateTimeFormat) => Object.fromEntries(format.formatToParts(date).map(({ type, value }) => [type, value]));
const gregDay = (date: Date) => { const p = parts(date, tehran); return `${p.year}-${p.month}-${p.day}`; };
const jalaliDay = (date: Date) => { const p = parts(date, persian); return `${p.year}/${p.month}/${p.day}`; };
export const toLatin = (s: string) => s.replace(/[۰-۹٠-٩]/g, (d) => latn[digits.indexOf(d) < 0 ? arab.indexOf(d) : digits.indexOf(d)]);
export const toPersianDigits = (input: string | number | null | undefined) => String(input ?? "").replace(/[0-9]/g, (d) => digits[Number(d)]);
export const faNumber = (value: number) => number.format(value);
export const tehranDay = (offset = 0, now = new Date()) => new Date(Date.parse(gregDay(now)) + offset * dayMs).toISOString().slice(0, 10);
export const dateOffset = (offset = 0) => jalaliDay(new Date(tehranDay(offset)));
export const getTodayJalali = () => dateOffset();
export const fullToday = (iso: string) => long.format(new Date(`${iso}T12:00:00Z`));
export const weekday = (iso: string) => dayName.format(new Date(`${iso}T12:00:00Z`));
const dayCache = new Map<string, string>();

// Find a Tehran calendar date by searching the corresponding Gregorian year in UTC.
export function isoFromDay(value: string): string | null {
  const text = toLatin(value.trim());
  const m = text.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?:[T ]\d{1,2}:\d{2}.*)?$/) ?? text.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]), month = Number(m[2]), d = Number(m[3]);
  if (month < 1 || month > 12 || d < 1 || d > 31) return null;
  const canonical = `${y}/${String(month).padStart(2, "0")}/${String(d).padStart(2, "0")}`;
  const cached = dayCache.get(canonical);
  if (cached) return cached;
  let result: string | null = null;
  if (y >= 1300 && y <= 1599) {
    let first = Math.floor(Date.UTC(y + 621, 2, 17) / dayMs);
    let last = first + 372;
    while (first <= last) {
      const mid = Math.floor((first + last) / 2);
      const date = new Date(mid * dayMs);
      const key = jalaliDay(date);
      if (key === canonical) { result = date.toISOString().slice(0, 10); break; }
      if (key < canonical) first = mid + 1; else last = mid - 1;
    }
  } else if (y >= 1900 && y <= 2200) {
    const iso = new Date(Date.UTC(y, month - 1, d)).toISOString().slice(0, 10);
    if (iso === canonical.replaceAll("/", "-")) result = iso;
  }
  if (result) {
    if (dayCache.size > 4096) dayCache.clear();
    dayCache.set(canonical, result);
  }
  return result;
}
export function normalizeDay(value: string): string | null {
  const iso = isoFromDay(value);
  return iso ? jalaliDay(new Date(iso)) : null;
}
export function formatJalaliDate(value: string | Date | null | undefined) {
  if (!value) return "—";
  if (typeof value === "string" && /^1[345]/.test(toLatin(value))) return toPersianDigits(normalizeDay(value) || value);
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "—" : toPersianDigits(jalaliDay(new Date(gregDay(date))));
}
export function displayDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "—" : pretty.format(date);
}
export function formatRelativeJalali(value?: string | null, today?: string): { text: string; status: "today" | "overdue" | "upcoming" | "none" } {
  if (!value) return { status: "none", text: "بدون موعد" };
  const iso = isoFromDay(value);
  if (!iso) return { status: "none", text: "تاریخ نامعتبر" };
  const diff = Math.round((Date.parse(iso) - Date.parse(today ?? tehranDay())) / dayMs);
  if (diff < 0) return { status: "overdue", text: `${faNumber(-diff)} روز تأخیر` };
  if (diff === 0) return { status: "today", text: "امروز" };
  if (diff === 1) return { status: "upcoming", text: "فردا" };
  return { status: "upcoming", text: toPersianDigits(normalizeDay(value) || value) };
}

export function mobileKey(value?: string | null) {
  if (!value) return null;
  const canonical = toLatin(value).replace(/[^0-9]/g, "").replace(/^(0098|98|0)?(9[0-9]{9})$/, "0$2");
  return /^09\d{9}$/.test(canonical) ? canonical : null;
}
export function dialPhone(value?: string | null) {
  if (!value) return null;
  const normalized = toLatin(value).trim().replace(/[()\s-]/g, "");
  return /^\+?\d{6,15}$/.test(normalized) ? mobileKey(normalized) || normalized : null;
}
export const jalaliMonths = [
  "فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور",
  "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند",
] as const;

export const jalaliWeekdaysShort = ["ش", "ی", "د", "س", "چ", "پ", "ج"] as const;

export function parseJalaliParts(value?: string | null): { year: number; month: number; day: number } | null {
  if (!value) return null;
  const normalized = normalizeDay(value);
  if (!normalized) return null;
  const [y, m, d] = normalized.split("/").map(Number);
  return { year: y, month: m, day: d };
}

export function formatJalaliParts(year: number, month: number, day: number): string {
  return `${year}/${String(month).padStart(2, "0")}/${String(day).padStart(2, "0")}`;
}

export function isJalaliLeapYear(year: number): boolean {
  return isoFromDay(`${year}/12/30`) !== null;
}

export function jalaliMonthLength(year: number, month: number): number {
  if (month <= 6) return 31;
  if (month <= 11) return 30;
  return isJalaliLeapYear(year) ? 30 : 29;
}

// Returns 0 for شنبه (Saturday) through 6 for جمعه (Friday)
export function jalaliWeekdayIndex(year: number, month: number, day: number): number {
  const iso = isoFromDay(formatJalaliParts(year, month, day));
  if (!iso) return 0;
  const gDay = new Date(`${iso}T12:00:00Z`).getUTCDay(); // 0=Sun..6=Sat
  return (gDay + 1) % 7;
}

export function jalaliToGregorianText(value?: string | null): string | null {
  if (!value) return null;
  const iso = isoFromDay(value);
  if (!iso) return null;
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" }).format(new Date(`${iso}T12:00:00Z`));
}

export const trackingKey = (value?: string | null) => toLatin(value ?? "").trim().toUpperCase() || null;
export const isUuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

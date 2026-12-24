/**
 * SAZA CRM — Communications Center: pure logic (no React, no fetch)
 * Reference commit: 4b1f10061bb3571853527a8e692003d48c616216
 *
 * Where a function mirrors reference behaviour, the source is quoted so reviewers can diff it.
 */
import type {
  CommLead,
  CommunicationEvent,
  ConsentMap,
  EventVerification,
  HandoffOutcome,
  HandoffStep,
  HistoryFilters,
  PreparedRecipient,
  QueueRecipient,
  QueueStatus,
  RecipientStatus,
  SkipReason,
  SmsQueue,
  SmsTemplate,
  TemplateVariable,
} from "./communications.types";

/* ---------------------------------------------------------------------------------------- */
/* Digits & numbers (mirrors toLatin / toPersianDigits / faNumber in src/lib/jalali.ts)       */
/* ---------------------------------------------------------------------------------------- */

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";

export const toLatinDigits = (value: string): string =>
  value.replace(/[۰-۹٠-٩]/g, (d) => {
    const fa = FA_DIGITS.indexOf(d);
    return String(fa >= 0 ? fa : AR_DIGITS.indexOf(d));
  });

export const toPersianDigits = (value: string | number | null | undefined): string =>
  String(value ?? "").replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)]);

const faFormatter = typeof Intl !== "undefined" ? new Intl.NumberFormat("fa-IR") : null;
export const faNumber = (value: number): string => (faFormatter ? faFormatter.format(value) : toPersianDigits(value));

/* ---------------------------------------------------------------------------------------- */
/* Phone numbers                                                                              */
/* ---------------------------------------------------------------------------------------- */

/**
 * Canonical Iranian mobile (09xxxxxxxxx) or null.
 * VERIFIED equivalent of `mobileKey` in src/lib/jalali.ts and `smsMobile()` in sms.php.
 */
export function normalizeMobile(value?: string | null): string | null {
  if (!value) return null;
  const canonical = toLatinDigits(value).replace(/[^0-9]/g, "").replace(/^(0098|98|0)?(9[0-9]{9})$/, "0$2");
  return /^09\d{9}$/.test(canonical) ? canonical : null;
}

/**
 * A number that can be handed to the device dialer (mobile or landline), or null.
 * VERIFIED equivalent of `dialPhone` in src/lib/jalali.ts.
 */
export function dialablePhone(value?: string | null): string | null {
  if (!value) return null;
  const normalized = toLatinDigits(value).trim().replace(/[()\s-]/g, "");
  return /^\+?\d{6,15}$/.test(normalized) ? normalizeMobile(normalized) || normalized : null;
}

/** Preferred number for a call: mobile first, then landline (same priority as LeadDialogs.detailPhone usage). */
export function callablePhone(lead: Pick<CommLead, "mobilePhone" | "landlinePhone">): string | null {
  return dialablePhone(lead.mobilePhone) || dialablePhone(lead.landlinePhone);
}

/* ---------------------------------------------------------------------------------------- */
/* Template variables                                                                         */
/* ---------------------------------------------------------------------------------------- */

/**
 * Catalog of variables. Every `field` is a real Lead column (src/types/crm.ts `columns`).
 * Only `name` and `company` are accepted by smsValidateBody() at the reference commit.
 */
export const TEMPLATE_VARIABLES: readonly TemplateVariable[] = [
  { key: "name", field: "fullName", label: "نام و نام خانوادگی", serverAccepted: true },
  { key: "company", field: "companyName", label: "نام شرکت", serverAccepted: true },
  { key: "trackingCode", field: "trackingCode", label: "کد پیگیری", serverAccepted: false },
  { key: "city", field: "city", label: "شهر", serverAccepted: false },
  { key: "province", field: "province", label: "استان", serverAccepted: false },
  { key: "neededProduct", field: "neededProduct", label: "محصول مورد نیاز", serverAccepted: false },
  { key: "projectUsage", field: "projectUsage", label: "کاربری", serverAccepted: false },
  { key: "assignee", field: "assigneeName", label: "کارشناس مسئول", serverAccepted: false },
];

export const DEFAULT_ALLOWED_VARIABLES: readonly string[] = TEMPLATE_VARIABLES.filter((v) => v.serverAccepted).map((v) => v.key);

export const TEMPLATE_BODY_MAX = 2000; // VERIFIED: sms.php smsValidateBody
export const TEMPLATE_TITLE_MAX = 150; // VERIFIED: sms_templates.title VARCHAR(150)
export const QUEUE_MAX_RECIPIENTS = 1000; // VERIFIED: sms.php campaign creation

const VARIABLE_RE = /\{\{([^{}]+)\}\}/g;

/** Distinct variable names used in a body, in order of first appearance. */
export function extractVariables(body: string): string[] {
  const found: string[] = [];
  for (const match of body.matchAll(VARIABLE_RE)) {
    const name = match[1].trim();
    if (!found.includes(name)) found.push(name);
  }
  return found;
}

export type TemplateValidation = {
  ok: boolean;
  /** Blocking problems (mirrors server rejections). */
  errors: string[];
  /** Variables that are not in the catalog at all. */
  unknown: string[];
  /** Catalog variables that the server does not accept yet (PROPOSED). */
  notAccepted: string[];
  length: number;
};

/**
 * Mirrors smsValidateBody() in php-backend/src/sms.php:
 *  - 1..2000 chars after trim
 *  - every {{var}} must be allowed
 *  - no stray "{{" / "}}" left after removing allowed variables
 */
export function validateTemplateBody(body: string, allowed: readonly string[] = DEFAULT_ALLOWED_VARIABLES): TemplateValidation {
  const text = body.trim();
  const errors: string[] = [];
  const length = Array.from(text).length;
  if (length === 0) errors.push("متن پیام خالی است.");
  if (length > TEMPLATE_BODY_MAX) errors.push(`متن پیام نباید بیش از ${faNumber(TEMPLATE_BODY_MAX)} نویسه باشد.`);
  const used = extractVariables(text);
  const catalog = new Set(TEMPLATE_VARIABLES.map((v) => v.key));
  const unknown = used.filter((v) => !catalog.has(v));
  const notAccepted = used.filter((v) => catalog.has(v) && !allowed.includes(v));
  if (unknown.length) errors.push(`متغیر ناشناخته: ${unknown.map((v) => `{{${v}}}`).join("، ")}. پیش از استفاده باید مشخص شود.`);
  if (notAccepted.length) errors.push(`متغیر ${notAccepted.map((v) => `{{${v}}}`).join("، ")} هنوز در سرور فعال نیست (پیشنهادی).`);
  const remaining = text.replace(VARIABLE_RE, "");
  if (remaining.includes("{{") || remaining.includes("}}")) errors.push("ساختار متغیر قالب معتبر نیست؛ آکولاد باز یا بسته اضافه دارد.");
  return { ok: errors.length === 0, errors, unknown, notAccepted, length };
}

export function validateTemplateTitle(title: string): string | null {
  const text = title.trim();
  if (!text) return "عنوان قالب الزامی است.";
  if (Array.from(text).length > TEMPLATE_TITLE_MAX) return `عنوان قالب نباید بیش از ${faNumber(TEMPLATE_TITLE_MAX)} نویسه باشد.`;
  return null;
}

/**
 * Personalise a body for a lead. Allowed variables are replaced with the real field value;
 * anything else is left untouched and reported in `unresolved` so the UI can block it.
 * (The server does the same replacement for name/company in the draft endpoint.)
 */
export function renderTemplate(body: string, lead: CommLead | null, allowed: readonly string[] = DEFAULT_ALLOWED_VARIABLES): { text: string; unresolved: string[] } {
  const unresolved: string[] = [];
  const text = body.replace(VARIABLE_RE, (whole, raw: string) => {
    const key = raw.trim();
    const variable = TEMPLATE_VARIABLES.find((v) => v.key === key);
    if (!variable || !allowed.includes(key)) {
      if (!unresolved.includes(key)) unresolved.push(key);
      return whole;
    }
    if (!lead) return `‹${variable.label}›`;
    const value = lead[variable.field];
    return value == null ? "" : String(value);
  });
  return { text, unresolved };
}

/**
 * Informational SMS segment estimate. Persian text is UCS-2: 70 chars single, 67 per part when
 * concatenated. Pure GSM-7 text: 160 / 153. This is an estimate for the operator, not a billing fact.
 */
export function smsSegments(text: string): { chars: number; segments: number; encoding: "gsm" | "ucs2" } {
  const chars = Array.from(text).length;
  const gsm = /^[\x00-\x7F€£¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉÄÖÑÜ§¿äöñüà]*$/.test(text);
  const single = gsm ? 160 : 70;
  const multi = gsm ? 153 : 67;
  const segments = chars === 0 ? 0 : chars <= single ? 1 : Math.ceil(chars / multi);
  return { chars, segments, encoding: gsm ? "gsm" : "ucs2" };
}

/* ---------------------------------------------------------------------------------------- */
/* Recipient preparation — same rule order as POST /api/sms/campaigns in sms.php:             */
/*   invalid_phone → duplicate_phone → consent (revoked | unknown) → pending                   */
/* ---------------------------------------------------------------------------------------- */

export type PrepareOptions = {
  consents?: ConsentMap;
  /** When false (host has no consent data at all) consent is still reported as unknown — never assumed granted. */
  allowedVariables?: readonly string[];
};

export function prepareRecipients(leads: CommLead[], body: string, options: PrepareOptions = {}): PreparedRecipient[] {
  const allowed = options.allowedVariables ?? DEFAULT_ALLOWED_VARIABLES;
  const phones = leads.map((lead) => normalizeMobile(lead.mobilePhone));
  const counts = new Map<string, number>();
  for (const phone of phones) if (phone) counts.set(phone, (counts.get(phone) || 0) + 1);
  return leads.map((lead, index) => {
    const phone = phones[index];
    const consent = options.consents?.[lead.id];
    let decision: PreparedRecipient["decision"] = "pending";
    let skipReason: SkipReason | null = null;
    if (!phone) { decision = "skipped"; skipReason = "invalid_phone"; }
    else if ((counts.get(phone) || 0) > 1) { decision = "skipped"; skipReason = "duplicate_phone"; }
    else if (consent?.status !== "granted") { decision = "skipped"; skipReason = consent?.status === "revoked" ? "consent_revoked" : "consent_unknown"; }
    const rendered = renderTemplate(body, lead, allowed);
    return { lead, phone, decision, skipReason, preview: rendered.text, unresolved: rendered.unresolved, removed: false };
  });
}

export function summarizeRecipients(rows: PreparedRecipient[]) {
  const kept = rows.filter((r) => !r.removed);
  const by = (reason: SkipReason) => kept.filter((r) => r.skipReason === reason).length;
  return {
    selected: rows.length,
    removed: rows.length - kept.length,
    kept: kept.length,
    pending: kept.filter((r) => r.decision === "pending").length,
    skipped: kept.filter((r) => r.decision === "skipped").length,
    invalidPhone: by("invalid_phone"),
    duplicatePhone: by("duplicate_phone"),
    consentUnknown: by("consent_unknown"),
    consentRevoked: by("consent_revoked"),
    unresolved: kept.filter((r) => r.unresolved.length > 0).length,
    overLimit: kept.length > QUEUE_MAX_RECIPIENTS,
  };
}

/* ---------------------------------------------------------------------------------------- */
/* Device links                                                                               */
/* ---------------------------------------------------------------------------------------- */

/** VERIFIED format used by SmsCenter.tsx: `sms:${phone}?body=${encodeURIComponent(message)}` */
export function buildSmsLink(phone: string, body: string, separator: "?" | "&" = "?"): string {
  return `sms:${phone}${separator}body=${encodeURIComponent(body)}`;
}

/** VERIFIED format used by LeadDialogs.tsx / LeadWorkspace.tsx: `tel:${phone}` */
export function buildTelLink(phone: string): string {
  return `tel:${phone}`;
}

export type HandoffEnvironment = {
  navigate: (url: string) => void;
  /** Subscribe to "page became hidden/blurred" signals; return an unsubscribe. */
  onHidden: (callback: () => void) => () => void;
  now?: () => number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
};

/** Browser-backed environment. Injected so tests can simulate both outcomes. */
export function browserHandoffEnvironment(): HandoffEnvironment | null {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  return {
    navigate: (url) => { window.location.href = url; },
    onHidden: (callback) => {
      const onVisibility = () => { if (document.visibilityState === "hidden") callback(); };
      document.addEventListener("visibilitychange", onVisibility);
      window.addEventListener("pagehide", callback);
      window.addEventListener("blur", callback);
      return () => {
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("pagehide", callback);
        window.removeEventListener("blur", callback);
      };
    },
  };
}

/**
 * Open a device link and watch whether the page lost focus/visibility within `timeoutMs`.
 * "opened_likely" is still NOT a delivery/call confirmation — the UI must say so.
 */
export function attemptDeviceHandoff(url: string, env: HandoffEnvironment | null, timeoutMs = 2500): Promise<HandoffOutcome> {
  if (!env) return Promise.resolve("unsupported");
  const setT = env.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
  const clearT = env.clearTimeout ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  return new Promise((resolve) => {
    let settled = false;
    const unsubscribe = env.onHidden(() => finish("opened_likely"));
    const timer = setT(() => finish("open_unconfirmed"), timeoutMs);
    function finish(outcome: HandoffOutcome) {
      if (settled) return;
      settled = true;
      unsubscribe();
      clearT(timer);
      resolve(outcome);
    }
    try { env.navigate(url); } catch { finish("unsupported"); }
  });
}

/** Heuristic: are we most likely on a phone where sms:/tel: handlers exist? */
export function detectDeviceLinkSupport(ua: string, hasTouch: boolean): { likely: boolean; reason: string } {
  const mobile = /Android|iPhone|iPad|iPod|Windows Phone|Mobile/i.test(ua);
  if (mobile) return { likely: true, reason: "دستگاه همراه شناسایی شد." };
  if (hasTouch) return { likely: true, reason: "دستگاه لمسی شناسایی شد؛ ممکن است برنامهٔ پیامک در دسترس نباشد." };
  return { likely: false, reason: "در دسکتاپ معمولاً برنامهٔ پیامک یا شماره‌گیر باز نمی‌شود؛ شماره و متن را کپی کنید." };
}

/* ---------------------------------------------------------------------------------------- */
/* Queue helpers                                                                              */
/* ---------------------------------------------------------------------------------------- */

export function nextPendingRecipient(recipients: QueueRecipient[], afterId?: string | null): QueueRecipient | null {
  const start = afterId ? recipients.findIndex((r) => r.recipientId === afterId) + 1 : 0;
  for (let i = 0; i < recipients.length; i += 1) {
    const candidate = recipients[(start + i) % recipients.length];
    if (candidate.status === "pending") return candidate;
  }
  return null;
}

export function queueProgress(queue: Pick<SmsQueue, "pending" | "sentReported" | "skipped">) {
  const total = queue.pending + queue.sentReported + queue.skipped;
  const done = queue.sentReported + queue.skipped;
  return { total, done, percent: total ? Math.round((done / total) * 100) : 0 };
}

/* ---------------------------------------------------------------------------------------- */
/* Filtering                                                                                  */
/* ---------------------------------------------------------------------------------------- */

export type TemplateFilters = { query: string; category: string; active: "" | "active" | "inactive" };

export function filterTemplates(templates: SmsTemplate[], filters: TemplateFilters): SmsTemplate[] {
  const needle = filters.query.trim().toLocaleLowerCase("fa");
  return templates.filter((t) => {
    if (filters.active === "active" && !t.active) return false;
    if (filters.active === "inactive" && t.active) return false;
    if (filters.category && (t.category || "") !== filters.category) return false;
    if (!needle) return true;
    return [t.title, t.body, t.category || ""].some((v) => v.toLocaleLowerCase("fa").includes(needle));
  });
}

export function templateCategories(templates: SmsTemplate[]): string[] {
  return [...new Set(templates.map((t) => t.category).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, "fa"));
}

export function filterLeads(leads: CommLead[], query: string): CommLead[] {
  const needle = query.trim().toLocaleLowerCase("fa");
  const digits = toLatinDigits(needle).replace(/\D/g, "");
  if (!needle) return leads;
  return leads.filter((lead) => {
    const text = [lead.fullName, lead.companyName, lead.trackingCode, lead.city, lead.assigneeName].filter(Boolean).join(" ").toLocaleLowerCase("fa");
    if (text.includes(needle)) return true;
    if (digits.length >= 3) {
      const phone = toLatinDigits(`${lead.mobilePhone || ""} ${lead.landlinePhone || ""}`).replace(/\D/g, "");
      return phone.includes(digits);
    }
    return false;
  });
}

export const EMPTY_HISTORY_FILTERS: HistoryFilters = { from: "", to: "", actorId: "", leadId: "", channel: "", templateId: "", outcome: "", verification: "", query: "" };

export function filterHistory(events: CommunicationEvent[], filters: HistoryFilters): CommunicationEvent[] {
  const needle = filters.query.trim().toLocaleLowerCase("fa");
  return events
    .filter((e) => {
      const day = tehranDateKey(e.occurredAt);
      if (filters.from && day < filters.from) return false;
      if (filters.to && day > filters.to) return false;
      if (filters.actorId && e.actorId !== filters.actorId) return false;
      if (filters.leadId && e.leadId !== filters.leadId) return false;
      if (filters.channel && e.channel !== filters.channel) return false;
      if (filters.templateId && e.templateId !== filters.templateId) return false;
      if (filters.outcome && (e.outcome || "") !== filters.outcome) return false;
      if (filters.verification && e.verification !== filters.verification) return false;
      if (!needle) return true;
      return [e.leadName, e.actorName, e.templateTitle, e.queueTitle, e.outcome, e.note].filter(Boolean).join(" ").toLocaleLowerCase("fa").includes(needle);
    })
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
}

/* ---------------------------------------------------------------------------------------- */
/* Durations (PROPOSED field)                                                                 */
/* ---------------------------------------------------------------------------------------- */

/** Accepts "3:20", "03:20", "200" (seconds), "۳:۲۰". Returns seconds or null. */
export function parseDuration(value: string): number | null {
  const text = toLatinDigits(value).trim();
  if (!text) return null;
  const mmss = text.match(/^(\d{1,3}):(\d{1,2})$/);
  if (mmss) {
    const seconds = Number(mmss[2]);
    if (seconds > 59) return null;
    return Number(mmss[1]) * 60 + seconds;
  }
  if (/^\d{1,5}$/.test(text)) return Number(text);
  return null;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${toPersianDigits(m)}:${toPersianDigits(String(s).padStart(2, "0"))}`;
}

/* ---------------------------------------------------------------------------------------- */
/* Labels (Persian). Texts for verified statuses are kept identical to SmsCenter.tsx where     */
/* one exists, so the two surfaces never disagree.                                            */
/* ---------------------------------------------------------------------------------------- */

export const QUEUE_STATUS_LABEL: Record<QueueStatus, string> = { active: "در حال اجرا", paused: "متوقف", completed: "پایان‌یافته", cancelled: "لغوشده" };

export const SKIP_REASON_LABEL: Record<SkipReason, string> = {
  consent_unknown: "رضایت ثبت نشده",
  consent_revoked: "رضایت لغو شده",
  invalid_phone: "شماره همراه نامعتبر",
  duplicate_phone: "شماره تکراری",
  operator_skipped: "کنارگذاشته‌شده توسط اپراتور",
};

export const RECIPIENT_STATUS_LABEL: Record<RecipientStatus, string> = {
  pending: "در انتظار بررسی",
  sent_reported: "کاربر ارسال را دستی تأیید کرد",
  skipped: "کنارگذاشته‌شده",
};

export const HANDOFF_STEP_LABEL: Record<HandoffStep, string> = {
  ready: "آماده",
  app_opened: "احتمال بازشدن برنامهٔ پیامک — تحویل تأیید نشده",
  open_unconfirmed: "بازشدن تأیید نشده",
  sent_reported: "کاربر ارسال را دستی تأیید کرد",
  skipped: "رد شد",
};

export const VERIFICATION_LABEL: Record<EventVerification, string> = {
  device_handoff_only: "فقط بازشدن برنامه — تأیید نشده",
  operator_reported: "تأیید دستی کاربر",
  server_record: "رکورد سامانه",
};

export const EVENT_KIND_LABEL: Record<CommunicationEvent["kind"], string> = {
  sms_app_opened: "احتمال بازشدن برنامهٔ پیامک",
  sms_open_unconfirmed: "تلاش برای بازکردن پیامک (تأیید نشده)",
  sms_sent_reported: "ارسال پیامک — ثبت دستی کاربر",
  sms_skipped: "گیرنده کنار گذاشته شد",
  queue_created: "صف پیامک ساخته شد",
  dialer_opened: "احتمال بازشدن شماره‌گیر",
  dialer_open_unconfirmed: "تلاش برای تماس (تأیید نشده)",
  call_logged: "نتیجهٔ تماس ثبت شد",
  consent_updated: "وضعیت رضایت ثبت شد",
};

export const CONSENT_LABEL = { unknown: "رضایت نامشخص", granted: "رضایت فعال", revoked: "رضایت لغو شده" } as const;
export const CONSENT_SOURCE_LABEL = { written: "مکتوب", phone: "تلفنی", in_person: "حضوری", existing_record: "سابقهٔ مستند" } as const;

/* ---------------------------------------------------------------------------------------- */
/* Misc                                                                                       */
/* ---------------------------------------------------------------------------------------- */

export function makeRequestId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function defaultFormatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short" }).format(date);
  } catch {
    return iso;
  }
}

export function leadTitle(lead: Pick<CommLead, "fullName" | "companyName">): string {
  return lead.fullName?.trim() || lead.companyName?.trim() || "بدون نام";
}

/* ---------------------------------------------------------------------------------------- */
/* Host capability policy — explicit flags only; no role-name inference.                      */
/* ---------------------------------------------------------------------------------------- */
import type { CommunicationsCapabilities, HostResult } from "./communications.types";

export const CAPABILITY_LABELS: Record<keyof CommunicationsCapabilities, string> = {
  viewLeads: "مشاهدهٔ لیدها", viewTemplates: "مشاهدهٔ قالب‌ها", manageTemplates: "ساخت و مدیریت قالب",
  prepareSingle: "آماده‌سازی پیام تکی", prepareGroup: "ساخت صف گروهی", openDialer: "بازکردن شماره‌گیر",
  logCall: "ثبت نتیجهٔ تماس", viewHistory: "مشاهدهٔ تاریخچه", viewReports: "مشاهدهٔ گزارش‌ها", manageQueues: "مدیریت صف‌ها",
};
export const CAPABILITY_REASONS: Record<keyof CommunicationsCapabilities, string> = {
  viewLeads: "فهرست لیدها از میزبان نیامده یا هنوز بارگذاری نشده است.",
  viewTemplates: "مرکز پیامک (sms) برای این نشست فعال نیست؛ /api/sms/templates به حق sms نیاز دارد.",
  manageTemplates: "ساخت و ویرایش قالب به حق sms به‌همراه sms_templates یا manage نیاز دارد.",
  prepareSingle: "آماده‌سازی پیامک به حق sms نیاز دارد؛ سرور محدودهٔ لید را هم کنترل می‌کند.",
  prepareGroup: "صف گروهی به حق sms نیاز دارد؛ سرور تعداد، شماره، رضایت و محدودهٔ هر لید را دوباره بررسی می‌کند.",
  openDialer: "این نشست از میزبان اجازهٔ شماره‌گیر ندارد. لینک tel: فقط برای پرونده‌ای نمایش داده می‌شود که برای شما قابل‌مشاهده است.",
  logCall: "ثبت نتیجه فقط برای پروندهٔ قابل‌دسترسی و غیربایگانی ممکن است؛ سرور همین را بررسی می‌کند.",
  viewHistory: "تاریخچهٔ پیامک و ثبت‌ها از GET /api/activity خوانده می‌شود و نیازمند حق reports است.",
  viewReports: "گزارش‌ها نیازمند حق reports یا personal_reports است.",
  manageQueues: "توقف، ادامه یا لغو صف فقط برای سازندهٔ صف یا مدیر سیستم (manage) مجاز است؛ سرور مالکیت را کنترل می‌کند.",
};
export function can(capabilities: CommunicationsCapabilities | undefined, key: keyof CommunicationsCapabilities): boolean {
  return capabilities?.[key] === true;
}
export const ok = <T,>(data: T): HostResult<T> => ({ status: "success", data });
export const failed = (message: string, retryable = true, code?: string): HostResult<never> => ({ status: "error", message, retryable, code });
export const uncertain = (message: string, requestId?: string): HostResult<never> => ({ status: "uncertain", message, requestId });
export function normalizeResult<T>(value: HostResult<T> | unknown): HostResult<T> {
  if (value && typeof value === "object" && "status" in value) {
    if (value.status === "success" && "data" in value) return value as HostResult<T>;
    if ((value.status === "error" || value.status === "uncertain") && "message" in value && typeof value.message === "string") return value as HostResult<T>;
  }
  return failed("پاسخ میزبان معتبر نیست؛ نتیجهٔ ثبت مشخص نشد.", false, "invalid_host_result");
}

/** Stable request id for retry. The reference uses requestId as the id of the created row. */
export function requestKey(prefix: string, value: string): string { return `${prefix}:${value}`; }

/** Mirrors normalizeDay/isoFromDay in src/lib/jalali.ts (Intl Persian calendar, binary search). */
export function normalizeJalaliDay(value: string): string | null {
  const text = toLatinDigits(value).trim().replace(/-/g, "/");
  if (!text) return "";
  const m = text.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!m) return null;
  const y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3]);
  if (y < 1300 || y > 1599 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const canonical = `${y}/${String(mo).padStart(2, "0")}/${String(d).padStart(2, "0")}`;
  const fmt = new Intl.DateTimeFormat("en-US-u-ca-persian-nu-latn", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" });
  const key = (date: Date) => { const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value])); return `${p.year}/${p.month}/${p.day}`; };
  const dayMs = 86_400_000; let first = Math.floor(Date.UTC(y + 621, 2, 17) / dayMs); let last = first + 372;
  while (first <= last) { const mid = Math.floor((first + last) / 2); const k = key(new Date(mid * dayMs)); if (k === canonical) return canonical; if (k < canonical) first = mid + 1; else last = mid - 1; }
  return null;
}
export function todayJalali(): string {
  const parts = new Intl.DateTimeFormat("en-US-u-ca-persian", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Tehran" }).formatToParts(new Date());
  const p = (key: string) => parts.find((x) => x.type === key)?.value ?? "";
  return `${p("year")}/${p("month")}/${p("day")}`;
}
export function initials(name: string): string { return name.trim().split(/[\s\u200c]+/).filter(Boolean).slice(0, 2).map((s) => Array.from(s)[0]).join(" ") || "؟"; }
export function relativeTime(iso: string): string {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "همین حالا";
  if (mins < 60) return `${faNumber(mins)} دقیقه پیش`;
  if (mins < 1440) return `${faNumber(Math.floor(mins / 60))} ساعت پیش`;
  return `${faNumber(Math.floor(mins / 1440))} روز پیش`;
}

/** Pure single-flight runner used by useOperation. No automatic retry. */
export function createSingleFlight<T>() {
  let locked = false;
  return async (fn: () => Promise<HostResult<T>>): Promise<HostResult<T> | null> => {
    if (locked) return null;
    locked = true;
    try { return normalizeResult<T>(await fn()); }
    catch (error) { return failed(error instanceof Error ? error.message : "عملیات انجام نشد."); }
    finally { locked = false; }
  };
}
export function tehranDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return new Date(d.getTime() + 210 * 60_000).toISOString().slice(0, 10);
}

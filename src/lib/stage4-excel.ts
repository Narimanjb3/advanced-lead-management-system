// Stage 4 Excel helpers:
// 1) Integrated Lead + Assignee + Follow-up sample template (RTL XLSX & UTF-8 BOM CSV) with 100% synthetic data
//    and text-typed identifier/phone columns so leading zeroes (0912..., 001001) are never dropped.
// 2) Safe RTL XLSX & UTF-8 BOM CSV export for detailed personal & management reports with spreadsheet formula neutralization.
import * as XLSX from "@e965/xlsx";
import { safeCsvCell } from "@/lib/reports";
import { roleLabel } from "@/types/crm";

export function safeExcelCell(value: unknown): string | number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const text = value === null || value === undefined ? "" : String(value);
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

export const integratedHeaders = [
  "کد پیگیری",
  "نام و نام خانوادگی",
  "تلفن همراه",
  "نام شرکت",
  "منبع ورودی",
  "مرحله ارتباط",
  "اولویت",
  "نوع شخصیت",
  "ایمیل کارشناس مسئول",
  "عنوان پیگیری",
  "نوع پیگیری",
  "تاریخ سررسید پیگیری",
  "اولویت پیگیری",
  "توضیح پیگیری",
] as const;

export const integratedSampleRows: string[][] = [
  ["002001", "مشتری آزمایشی اول", "09120002001", "شرکت آزمایشی یک", "وب‌سایت", "تماس اولیه", "بالا", "حقوقی", "rep1@example.test", "تماس معرفی محصول", "call", "1405/03/15", "بالا", "ردیف نمونه کاملاً ساختگی با صفر ابتدایی"],
  ["002002", "مشتری آزمایشی دوم", "09120002002", "", "معرفی مشتری", "نیازسنجی شده", "متوسط", "حقیقی", "rep2@example.test", "ارسال پیش‌فاکتور اولیه", "quote", "1405/03/20", "متوسط", "بدون اطلاعات واقعی مشتری"],
  ["002003", "مشتری آزمایشی سوم", "09120002003", "گروه نمونه سه", "نمایشگاه", "مذاکره و چانه‌زنی", "فوری", "حقوقی", "rep1@example.test", "هماهنگی جلسه حضوری", "meeting", "1405/04/01", "فوری", "تاریخ شمسی استاندارد YYYY/MM/DD"],
];

const integratedGuideRows: string[][] = [
  ["ستون", "دسته", "الزام و مقادیر مجاز"],
  ["کد پیگیری", "پرونده لید", "اختیاری؛ کلید تطبیق یکتا. به‌صورت متن ذخیره کنید تا صفر ابتدایی مثل 002001 حفظ شود."],
  ["نام و نام خانوادگی", "پرونده لید", "اجباری برای ایجاد پرونده جدید."],
  ["تلفن همراه", "پرونده لید", "۱۱ رقم با 09؛ به‌صورت متن. ارقام فارسی/عربی و پیش‌شماره +98/0098 نرمال می‌شوند."],
  ["نام شرکت", "پرونده لید", "اختیاری؛ در صورت پر بودن و خالی بودن نوع شخصیت، پرونده «حقوقی» تشخیص داده می‌شود."],
  ["منبع ورودی", "پرونده لید", "اختیاری؛ در گزارش تحلیل منابع جذب استفاده می‌شود."],
  ["مرحله ارتباط", "پرونده لید", "تماس اولیه | نیازسنجی شده | صدور پیش‌فاکتور | مذاکره و چانه‌زنی | جلسه حضوری | تایید نهایی و عقد قرارداد | از دست رفته"],
  ["اولویت", "پرونده لید", "فوری | بالا | متوسط | پایین"],
  ["نوع شخصیت", "پرونده لید", "حقیقی | حقوقی"],
  ["ایمیل کارشناس مسئول", "تخصیص", "کلید پایدار و بدون ابهام برای شناسایی کارشناس (یا شناسه UUID). از نام تکراری خودداری کنید؛ موارد مبهم به بررسی دستی می‌روند."],
  ["عنوان پیگیری", "پیگیری", "اگر می‌خواهید برای این ردیف پیگیری ثبت شود، حداقل ۲ نویسه وارد کنید."],
  ["نوع پیگیری", "پیگیری", "call | message | meeting | quote | visit | other"],
  ["تاریخ سررسید پیگیری", "پیگیری", "قالب شمسی YYYY/MM/DD با منطقه زمانی Asia/Tehran (مثال: 1405/03/15)."],
  ["اولویت پیگیری", "پیگیری", "فوری | بالا | متوسط | پایین"],
  ["سیاست تکرار", "اکسل", "بارگذاری مجدد همان فایل، پیگیری تکراری (پرونده+سررسید+نوع+عنوان) را بدون ثبت دوباره رد (dedupe) می‌کند."],
];

export function integratedSampleWorkbookBlob(): Blob {
  const sheet = XLSX.utils.aoa_to_sheet([[...integratedHeaders], ...integratedSampleRows]);
  // Explicitly mark identifier & phone cells as text so Excel preserves leading zeroes.
  for (let r = 1; r <= integratedSampleRows.length; r++) {
    for (const c of [0, 2, 11]) {
      const addr = XLSX.utils.encode_cell({ r, c });
      if (sheet[addr]) { sheet[addr].t = "s"; sheet[addr].z = "@"; }
    }
  }
  sheet["!cols"] = integratedHeaders.map((h) => ({ wch: Math.max(15, Math.min(34, h.length + 6)) }));
  const guide = XLSX.utils.aoa_to_sheet(integratedGuideRows);
  guide["!cols"] = [{ wch: 24 }, { wch: 16 }, { wch: 95 }];
  const book = XLSX.utils.book_new();
  book.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(book, sheet, "ورود یکپارچه");
  XLSX.utils.book_append_sheet(book, guide, "راهنما");
  const out = XLSX.write(book, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  return new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export function integratedSampleCsv(): string {
  const rows = [[...integratedHeaders], ...integratedSampleRows];
  return "\uFEFF" + rows.map((r) => r.map(safeCsvCell).join(",")).join("\r\n");
}

export type DetailedReport = {
  mode: "personal" | "management";
  actorScope: string;
  range: { from: string; to: string; timezone: string; todayJalali: string };
  filters: { userId: string; teamId: string; role: string; status: string; activityType: string };
  empty: boolean;
  leads: { total: number; assigned: number; unassigned: number; active: number; converted: number; lost: number; conversionRate: number | null; closeRate: number | null };
  activities: { computedTotal: number; legacyCallReports: number; submittedDailyReports: number; byType: { activityType: string; count: number }[] };
  followups: { total: number; scheduled: number; done: number; cancelled: number; overdue: number };
  avgFirstFollowup: { valueHours: number | null; sampleSize: number; excludedCount: number; unit: string; formula: string; reason: string | null };
  dataQuality: { unassignedLeads: number; leadsWithoutFollowup: number; missingSourceLeads: number };
  teams: { teamId: string; name: string; unitName: string | null; managerName: string | null; leads: number; active: number; converted: number; lost: number; activities: number; followupsDone: number; followupsOverdue: number; conversionRate: number | null; closeRate: number | null }[];
  people: { userId: string; name: string; role: string; teamName: string | null; leads: number; active: number; converted: number; lost: number; activitiesCount: number; submittedDailyReports: number; followups: { scheduled: number; overdue: number; done: number; cancelled: number }; conversionRate: number | null; closeRate: number | null }[];
  drilldownLeads: { id: string; fullName: string; trackingCode: string | null; status: string; contactStage: string | null; leadSource: string | null; assigneeName: string | null; nextActionDate: string | null; createdAt: string }[];
  timeSemantics: Record<string, string>;
  formulas: Record<string, { formula: string; unit: string; denominator: number; whenZero: string }>;
};

export function detailedReportToCsv(report: DetailedReport): string {
  const rows: unknown[][] = [
    ["نوع گزارش", report.mode === "personal" ? "گزارش فردی" : "گزارش مدیریتی", "دامنه دسترسی", report.actorScope],
    ["از تاریخ", report.range.from, "تا تاریخ", report.range.to, "منطقه زمانی", report.range.timezone],
    [],
    ["شاخص کلیدی", "مقدار"],
    ["کل لیدهای بازه", report.leads.total],
    ["تخصیص‌یافته", report.leads.assigned],
    ["بدون مسئول", report.leads.unassigned],
    ["فعال", report.leads.active],
    ["تبدیل‌شده (عقد قرارداد)", report.leads.converted],
    ["ازدست‌رفته", report.leads.lost],
    ["نرخ تبدیل", report.leads.conversionRate === null ? "" : `${Math.round(report.leads.conversionRate * 10000) / 100}%`],
    ["نرخ عقد", report.leads.closeRate === null ? "" : `${Math.round(report.leads.closeRate * 10000) / 100}%`],
    ["میانگین زمان اولین پیگیری (ساعت)", report.avgFirstFollowup.valueHours === null ? (report.avgFirstFollowup.reason ?? "") : report.avgFirstFollowup.valueHours],
    ["فعالیت‌های ثبت‌شده (آمار محاسبه‌شده)", report.activities.computedTotal],
    ["گزارش‌های روزانه ثبت‌شده توسط شخص", report.activities.submittedDailyReports],
    ["پیگیری برنامه‌ریزی‌شده", report.followups.scheduled],
    ["پیگیری انجام‌شده", report.followups.done],
    ["پیگیری لغوشده", report.followups.cancelled],
    ["پیگیری معوق", report.followups.overdue],
    [],
    ["عملکرد افراد", "نقش", "تیم", "لیدها", "تبدیل", "ازدست‌رفته", "فعالیت‌ها", "گزارش روزانه", "پیگیری انجام‌شده", "پیگیری معوق"],
    ...report.people.map((p) => [p.name, roleLabel(p.role), p.teamName ?? "—", p.leads, p.converted, p.lost, p.activitiesCount, p.submittedDailyReports, p.followups.done, p.followups.overdue]),
  ];
  if (report.teams.length) {
    rows.push([], ["عملکرد تیم‌ها", "واحد", "مدیر", "لیدها", "تبدیل", "فعالیت‌ها", "پیگیری انجام‌شده", "معوق"]);
    for (const t of report.teams) {
      rows.push([t.name, t.unitName ?? "—", t.managerName ?? "—", t.leads, t.converted, t.activities, t.followupsDone, t.followupsOverdue]);
    }
  }
  return "\uFEFF" + rows.map((row) => row.map(safeCsvCell).join(",")).join("\r\n");
}

export function detailedReportWorkbookBlob(report: DetailedReport): Blob {
  const summaryAoa: (string | number)[][] = [
    [safeExcelCell(report.mode === "personal" ? "گزارش عملکرد فردی" : "گزارش عملکرد مدیریتی")],
    ["بازه زمانی", `${report.range.from} تا ${report.range.to}`, "منطقه زمانی", report.range.timezone],
    [],
    ["شاخص", "مقدار", "واحد/توضیح"],
    ["کل لیدهای ایجادشده", report.leads.total, "پرونده"],
    ["تخصیص‌یافته", report.leads.assigned, "پرونده"],
    ["بدون مسئول", report.leads.unassigned, "کیفیت داده"],
    ["فعال", report.leads.active, "پرونده"],
    ["تبدیل‌شده", report.leads.converted, "پرونده"],
    ["ازدست‌رفته", report.leads.lost, "پرونده"],
    ["نرخ تبدیل", report.leads.conversionRate === null ? "" : Math.round(report.leads.conversionRate * 10000) / 100, "درصد"],
    ["میانگین اولین پیگیری", report.avgFirstFollowup.valueHours === null ? safeExcelCell(report.avgFirstFollowup.reason) : report.avgFirstFollowup.valueHours, `ساعت (نمونه: ${report.avgFirstFollowup.sampleSize})`],
    ["فعالیت‌ها (محاسبه‌شده)", report.activities.computedTotal, "رکورد"],
    ["گزارش‌های روزانه ثبت‌شده", report.activities.submittedDailyReports, "گزارش فردی"],
    ["پیگیری برنامه‌ریزی‌شده", report.followups.scheduled, "پیگیری"],
    ["پیگیری انجام‌شده", report.followups.done, "پیگیری"],
    ["پیگیری لغوشده", report.followups.cancelled, "پیگیری"],
    ["پیگیری معوق", report.followups.overdue, "پیگیری"],
  ];
  const peopleAoa: (string | number)[][] = [
    ["نام", "نقش", "تیم", "لیدها", "فعال", "تبدیل", "ازدست‌رفته", "فعالیت‌ها", "گزارش روزانه", "پیگیری انجام‌شده", "معوق"],
    ...report.people.map((p) => [
      safeExcelCell(p.name), safeExcelCell(roleLabel(p.role)), safeExcelCell(p.teamName ?? "—"),
      p.leads, p.active, p.converted, p.lost, p.activitiesCount, p.submittedDailyReports, p.followups.done, p.followups.overdue,
    ]),
  ];
  const book = XLSX.utils.book_new();
  book.Workbook = { Views: [{ RTL: true }] };
  const s1 = XLSX.utils.aoa_to_sheet(summaryAoa);
  s1["!cols"] = [{ wch: 30 }, { wch: 24 }, { wch: 34 }];
  const s2 = XLSX.utils.aoa_to_sheet(peopleAoa);
  s2["!cols"] = [{ wch: 24 }, { wch: 16 }, { wch: 18 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 16 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(book, s1, "خلاصه شاخص‌ها");
  XLSX.utils.book_append_sheet(book, s2, "عملکرد افراد");
  if (report.teams.length) {
    const tAoa: (string | number)[][] = [
      ["تیم", "واحد", "مدیر", "لیدها", "فعال", "تبدیل", "ازدست‌رفته", "فعالیت‌ها", "پیگیری انجام‌شده", "معوق"],
      ...report.teams.map((t) => [safeExcelCell(t.name), safeExcelCell(t.unitName ?? "—"), safeExcelCell(t.managerName ?? "—"), t.leads, t.active, t.converted, t.lost, t.activities, t.followupsDone, t.followupsOverdue]),
    ];
    const s3 = XLSX.utils.aoa_to_sheet(tAoa);
    s3["!cols"] = [{ wch: 22 }, { wch: 18 }, { wch: 20 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 16 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(book, s3, "عملکرد تیم‌ها");
  }
  const out = XLSX.write(book, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  return new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

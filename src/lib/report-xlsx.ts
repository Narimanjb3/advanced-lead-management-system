import * as XLSX from "@e965/xlsx";
import type { ReportData } from "@/lib/reports";

// Client-side XLSX export for reports. CSV export remains available without this module.
export function reportWorkbookBlob(report: ReportData): Blob {
  const t = report.totals;
  const aoa: (string | number)[][] = [
    ["گزارش عملکرد فروش"],
    ["از", report.range.from, "تا", report.range.to, "منطقه زمانی", report.range.timezone],
    [],
    ["شاخص", "مقدار"],
    ["پرونده‌های ایجادشده", t.leads], ["تخصیص‌یافته", t.assigned ?? 0], ["بدون مسئول", t.unassigned],
    ["فعال", t.active], ["عقد قرارداد / تبدیل‌شده", t.converted ?? t.won], ["از دست رفته", t.lost],
    ["عقب‌افتاده", t.overdue ?? 0], ["گزارش‌های پیگیری", t.reports],
    ["نرخ عقد", t.closeRate === null ? "" : Math.round(t.closeRate * 10000) / 100],
    ["نرخ تبدیل از کل لید", t.conversionRate == null ? "" : Math.round(t.conversionRate * 10000) / 100],
    [], ["قیف مراحل"], ["مرحله", "تعداد"], ...report.funnel.map((r) => [r.stage ?? "ثبت نشده", r.count] as (string | number)[]),
    [], ["منابع جذب"], ["منبع", "تعداد"], ...(report.sources ?? []).map((r) => [r.source, r.count] as (string | number)[]),
    [], ["عملکرد کارشناسان"], ["نام", "نقش", "پرونده‌ها", "عقد", "از دست رفته", "گزارش‌ها", "نرخ عقد"],
    ...report.members.map((m) => [m.name, m.role ?? "", m.leads, m.won, m.lost, m.reports, m.closeRate === null ? "" : Math.round(m.closeRate * 10000) / 100] as (string | number)[]),
  ];
  const sheet = XLSX.utils.aoa_to_sheet(aoa);
  sheet["!cols"] = [{ wch: 34 }, { wch: 18 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 14 }];
  const book = XLSX.utils.book_new();
  book.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(book, sheet, "گزارش");
  const out = XLSX.write(book, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  return new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

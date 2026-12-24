import * as XLSX from "@e965/xlsx";
import { exportColumns as columns, type ExcelPreview } from "@/types/crm";
type Field = typeof columns[number][0];
import { isUuid, mobileKey, normalizeDay, toLatin, trackingKey } from "@/lib/jalali";
import { UserError } from "./user-error";
import type { LeadChanges } from "@/lib/server-crm";
import { assertImportRowLimit, importRowLimitMessage, MAX_IMPORT_ROWS } from "@/lib/import-limits";

export const maxFile = 40 * 1024 * 1024;
const maxRows = MAX_IMPORT_ROWS;
export const idLabel = "شناسه پرونده";
const normalize = (text: string) => toLatin(text).normalize("NFKC").toLowerCase().replace(/ي|ى/g, "ی").replace(/ك/g, "ک").replace(/[\u064b-\u065f\u0670]/g, "").replace(/[\s_\-./،:()ـ\u200b-\u200f\ufeff]+/g, "");
const extras: Partial<Record<Field | "id", string[]>> = {
  id: ["uuid", "id", "شناسه یکتای پرونده", "شناسه یکتا"], trackingCode: ["کد", "شناسه پیگیری", "کد پرونده"], fullName: ["نام", "name", "نام کامل", "نام و نام خانوادگي"],
  mobilePhone: ["موبایل", "شماره همراه", "شماره موبایل", "mobile", "تلفن تماس"], position: ["عنوان شغلی"], companyName: ["شرکت", "company"], companyAddress: ["نشانی شرکت", "آدرس دفتر", "آدرس / نشانی شرکت"],
  landlinePhone: ["تلفن ثابت"], leadSource: ["منبع", "منبع ورود", "source"], projectAddress: ["نشانی پروژه"], projectStage: ["مرحله ساخت"], projectUsage: ["نوع کاربری"],
  floorsCount: ["تعداد طبقه", "طبقات", "تعداد ط", "تعداد طب"], unitsCount: ["تعداد واحدها"], areaSqm: ["مساحت", "زیربنا"],
  neededProduct: ["محصول", "متریال مورد نیاز"], paymentTerms: ["شرایط پرداخت", "شرایط پرداخت مورد نیا"], contactStage: ["مرحله ارتباطی"],
  nextActionDate: ["تاریخ پیگیری", "موعد پیگیری"], notes: ["یادداشت ها", "یادداشت"], lostReason: ["دلیل از دست رفتن", "علت از دست رفتن مشتری"],
};
const aliases = new Map<string, Field | "id">();
for (const [key, label] of [...columns, ["id", idLabel] as const]) {
  for (const text of [key, label, ...(extras[key] || [])]) aliases.set(normalize(text), key);
}
function xlsxSize(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); --i) {
    if (view.getUint32(i,true) === 0x06054b50 && i + 22 + view.getUint16(i + 20,true) === bytes.length) { eocd = i; break; }
  }
  if (eocd === -1) throw new UserError("ساختار فایل اکسل سالم نیست.");
  const count = view.getUint16(eocd + 10,true);
  let position = view.getUint32(eocd + 16,true), total = 0;
  if (count > 1500) throw new UserError("تعداد بخش‌های فایل بیش از حد مجاز است.");
  for (let i = 0; i < count; ++i) {
    if (position + 46 > eocd || view.getUint32(position,true) !== 0x02014b50) throw new UserError("ساختار فایل اکسل سالم نیست.");
    total += view.getUint32(position + 24,true);
    if (total > 285 * 1024 * 1024) throw new UserError("دادهٔ بازشدهٔ فایل بیش از حد حجیم است. فایل را به چند بخش تقسیم کنید.", 413);
    position += 46 + view.getUint16(position + 28,true) + view.getUint16(position + 30,true) + view.getUint16(position + 32,true);
  }
}

export type ExcelRow = { row: number; id?: string; fields: LeadChanges; error?: string; field?: string };
export async function parseSpreadsheet(file: File) {
  const ext = file.name.split(".").at(-1)?.toLowerCase();
  if (!ext || !["xls", "xlsx", "csv"].includes(ext)) throw new UserError("فرمت فایل باید XLSX، XLS یا CSV باشد.");
  if (!file.size || file.size > maxFile) throw new UserError("فایل خالی است یا از سقف ۴۰ مگابایت عبور کرده است.", 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (ext === "xlsx") xlsxSize(bytes);
  if (ext === "xls" && bytes.slice(0,4).join() !== "208,207,17,224") throw new UserError("ساختار فایل XLS قابل خواندن نیست؛ آن را به XLSX تبدیل کنید.");
  let book: XLSX.WorkBook;
  try {
    const options: XLSX.ParsingOptions = { dense: true, raw: true, cellText: false, cellNF: true, cellHTML: false, cellFormula: false, sheetRows: maxRows + 18, sheets: 0 };
    if (ext === "csv") {
      let text: string;
      if (bytes[0] === 0xff && bytes[1] === 0xfe) text = new TextDecoder("utf-16le").decode(bytes);
      else if (bytes[0] === 0xfe && bytes[1] === 0xff) text = new TextDecoder("utf-16be").decode(bytes);
      else {
        try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
        catch { text = new TextDecoder("windows-1256").decode(bytes); }
      }
      book = XLSX.read(text, { ...options, type: "string" });
    } else book = XLSX.read(bytes, { ...options, type: "array" });
  } catch { throw new UserError("فایل قابل خواندن نیست. فایل سالم و بدون رمز انتخاب کنید."); }
  const name = book.SheetNames[0], sheet = book.Sheets[name];
  if (!sheet?.["!ref"]) throw new UserError("برگه اول فایل خالی است.");
  const range = XLSX.utils.decode_range(sheet["!ref"]);
  const sourceRange = sheet["!fullref"] ? XLSX.utils.decode_range(sheet["!fullref"]) : range;
  if (sourceRange.e.r >= maxRows + 16) throw new UserError(importRowLimitMessage(maxRows + 1), 413);
  const dense: XLSX.CellObject[][] | undefined = sheet["!data"];
  const cell = (r: number, c: number): XLSX.CellObject | undefined => dense ? dense[r]?.[c] : sheet[XLSX.utils.encode_cell({ r, c })];
  const toText = (data?: XLSX.CellObject) => data && data.v != null && data.t !== "e" ? String(data.v).replace(/\x00/g, "").trim() : "";
  const labels = new Map<Field | "id", string>([...columns, ["id", idLabel]]);
  const maxCol = Math.min(range.e.c, range.s.c + 160);
  function describe(r: number) {
    const result: { column: number; header: string; field: Field | "id" | undefined }[] = [];
    for (let c = range.s.c; c <= maxCol; ++c) {
      const header = toText(cell(r, c));
      if (header) result.push({ column: c, header, field: aliases.get(normalize(header)) });
    }
    const letterMode = result.length >= 5 && result.every((d) => /^[A-Y]$/i.test(d.header)) && new Set(result.map(({ header }) => header.toUpperCase())).size === result.length;
    if (letterMode) for (const d of result) d.field = columns[d.header.toUpperCase().charCodeAt(0) - 65]?.[0];
    return result;
  }
  let headerRow = range.s.r;
  let headers = describe(headerRow), best = new Set(headers.flatMap((d) => d.field ? [d.field] : [])).size;
  for (let r = range.s.r + 1; r <= Math.min(range.e.r, range.s.r + 14); ++r) {
    const possible = describe(r), size = new Set(possible.flatMap((d) => d.field ? [d.field] : [])).size;
    if (size > best) { headerRow = r; headers = possible; best = size; }
  }
  if (!best) throw new UserError("سرستون‌های پرونده در برگه اول شناسایی نشدند. از قالب استاندارد استفاده کنید.");
  if (range.e.r - headerRow > maxRows) throw new UserError(importRowLimitMessage(maxRows + 1), 413);
  const mapped = new Set<Field | "id">();
  for (const h of headers) if (h.field) {
    if (mapped.has(h.field)) throw new UserError(`ستون «${labels.get(h.field)}» بیش از یک بار در فایل تکرار شده است.`);
    mapped.add(h.field);
  }
  const usable = headers.filter((h): h is typeof h & { field: Field | "id" } => !!h.field);
  const uses1904 = !!book.Workbook?.WBProps?.date1904;
  function* rows(): Generator<ExcelRow> {
    for (let r = headerRow + 1; r <= range.e.r; ++r) {
      const fields: LeadChanges = {};
      let id: string | undefined, error: string | undefined, errorField: string | undefined, present = false;
      for (const { field, column } of usable) {
        const data = cell(r, column);
        let text = toText(data);
        if (data?.t === "e") { present = true; error ||= `سلول «${labels.get(field)}» خطای اکسل دارد.`; errorField ||= field; continue; }
        if (!text) continue;
        present = true;
        if (field === "id") {
          if (isUuid(text)) id = text.toLowerCase(); else error ||= "شناسه پرونده UUID معتبر نیست.";
          continue;
        }
        if (field === "nextActionDate") {
          if (data?.t === "n" && typeof data.v === "number" && data.v >= 1 && data.v < 110_000) {
            const parsed = XLSX.SSF.parse_date_code(data.v, { date1904: uses1904 });
            if (parsed) text = `${parsed.y}-${parsed.m}-${parsed.d}`;
          }
          const date = normalizeDay(text);
          if (!date) { error ||= "تاریخ اقدام بعدی معتبر نیست."; continue; }
          text = date;
        }
        if (["trackingCode", "mobilePhone", "landlinePhone"].includes(field)) {
          if (data?.t === "n" && typeof data.v === "number" && typeof data.z === "string" && /^0{2,}$/.test(data.z)) text = String(data.v).padStart(data.z.length, "0");
          text = field === "mobilePhone" ? (mobileKey(text) || toLatin(text)) : toLatin(text);
        }
        if (text.length > (field === "trackingCode" ? 120 : 8000)) { error ||= `مقدار «${labels.get(field)}» بیش از حد طولانی است.`; errorField ||= field; continue; }
        fields[field] = text;
      }
      if (present) yield { row: r + 1, id, fields, error, field: errorField };
    }
  }
  let total = 0, unkeyed = 0;
  const sample: ExcelPreview["sample"] = [];
  for (const entry of rows()) {
    total++;
    const key = entry.id || trackingKey(entry.fields.trackingCode) || mobileKey(entry.fields.mobilePhone);
    if (!key) unkeyed++;
    if (sample.length < 4) sample.push({ row: entry.row, name: entry.fields.fullName || "", company: entry.fields.companyName || "", key: entry.fields.trackingCode || entry.fields.mobilePhone || entry.id || "" });
  }
  try { assertImportRowLimit(total); }
  catch (error) { throw new UserError(error instanceof Error ? error.message : importRowLimitMessage(total), 413); }
  if (!total) throw new UserError("هیچ ردیف داده‌ای زیر سرستون‌ها پیدا نشد.");
  const preview: ExcelPreview = { filename: file.name.slice(0, 250), sheet: name, total, unkeyed, headerRow: headerRow + 1, columns: headers.map((h) => ({ letter: XLSX.utils.encode_col(h.column), header: h.header.slice(0, 120), label: h.field ? labels.get(h.field)! : null })), sample };
  return { preview, rows };
}

export const csvCell = (value: unknown) => {
  const text = String(value ?? "");
  return `"${(/^[\s\x00-\x1f]*[=+\-@]/.test(text) ? "'" + text : text).replaceAll('"', '""')}"`;
};

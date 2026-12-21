import { NextRequest } from "next/server";
import { inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { importLogs, leads, mobileIdentity, trackingIdentity } from "@/db/schema";
import { mobileKey, trackingKey } from "@/lib/jalali";
import { assert, dataLock, entityOf, getActor, logEvent, projectFields, rejected, stageStatus, UserError, type Actor, type LeadChanges, type Tx } from "@/lib/server-crm";
import { maxFile, parseSpreadsheet, type ExcelRow } from "@/lib/spreadsheet";
import { columns, entityField, type ImportIssue, type ImportMode, type ImportReason, type ImportResult } from "@/types/crm";

export const runtime = "nodejs";
export const maxDuration = 180;
const chunkSize = 480;
type State = { id: string; status: string } & LeadChanges;
type Patch = LeadChanges & { status?: string };

const reasonCatalog: Record<ImportIssue["category"], { label: string; hint: string }> = {
  invalid: { label: "مقدار نامعتبر", hint: "قالب مقدار درست نیست. تاریخ را ۱۴۰۵/۰۱/۱۵ و شماره همراه را ۱۱ رقمی وارد کنید؛ سپس فایل را دوباره بفرستید." },
  duplicate: { label: "پرونده تکراری", hint: "این ردیف در حالت ورود بود، اما کد پیگیری یا شماره همراه آن از قبل ثبت شده است. برای تغییر آن از صفحه «به‌روزرسانی اکسل» استفاده کنید." },
  conflict: { label: "تطبیق مبهم", hint: "شناسه، کد پیگیری و شماره همراه این ردیف به پرونده‌های متفاوتی اشاره می‌کند. مقادیر را در فایل اصلاح کنید تا تطبیق یکتا شود." },
  archived: { label: "پرونده بایگانی‌شده", hint: "پرونده منطبق بایگانی شده است. ابتدا از تب بایگانی آن را بازیابی کنید، سپس به‌روزرسانی را اجرا کنید." },
  missing: { label: "پرونده منطبق نبود", hint: "در به‌روزرسانی، ردیفی که هیچ کلید یکتایی ندارد قابل تغییر نیست. گزینهٔ ثبت ردیف‌های جدید را فعال کنید یا شناسه پرونده را در فایل بگنجانید." },
  empty: { label: "ردیف بی‌محتوا", hint: "این ردیف هیچ مقدار قابل ذخیره‌ای ندارد. ستون‌های اضافه یا ردیف‌های خالی فایل را حذف کنید." },
};
const reasonSummary = (issues: ImportIssue[]): ImportReason[] => {
  const counts = new Map<ImportIssue["category"], number>();
  for (const issue of issues) counts.set(issue.category, (counts.get(issue.category) || 0) + 1);
  return [...counts.entries()].map(([category, count]) => ({ category, count, ...reasonCatalog[category] })).sort((a, b) => b.count - a.count);
};
const addIssue = (stats: ImportResult, row: number, reason: string, category: ImportIssue["category"], field?: string) => {
  if (category === "missing" || category === "empty" || category === "duplicate" || category === "archived") stats.skipped++; else stats.errors++;
  if (stats.issues.length < 250) stats.issues.push({ row, reason, category, field });
};
function indexKey(map: Map<string, Set<string>>, key: string | null, id: string, remove = false) {
  if (!key) return;
  if (remove) { const ids = map.get(key); ids?.delete(id); if (!ids?.size) map.delete(key); }
  else { const ids = map.get(key) || new Set<string>(); ids.add(id); map.set(key, ids); }
}
function matchedIds(map: Map<string, Set<string>>, key: string | null) { return key ? Array.from(map.get(key) || []) : []; }

async function applyChunk(tx: Tx, rows: ExcelRow[], mode: ImportMode, fill: boolean, addNew: boolean, stats: ImportResult) {
  const ids = [...new Set(rows.flatMap((r) => r.id ? [r.id] : []))];
  const codes = [...new Set(rows.map((r) => trackingKey(r.fields.trackingCode)).filter((v): v is string => !!v))];
  const mobiles = [...new Set(rows.map((r) => mobileKey(r.fields.mobilePhone)).filter((v): v is string => !!v))];
  const conditions = [ids.length ? inArray(leads.id, ids) : undefined, codes.length ? inArray(trackingIdentity, codes) : undefined, mobiles.length ? inArray(mobileIdentity, mobiles) : undefined];
  const candidates = conditions.some(Boolean) ? await tx.select().from(leads).where(or(...conditions)).orderBy(leads.id).for("update") : [];
  const visited = new Map<string, State>();
  const codeMap = new Map<string, Set<string>>(), phoneMap = new Map<string, Set<string>>();
  function remember(entry: State, previous?: State) {
    if (previous) { indexKey(codeMap, trackingKey(previous.trackingCode), entry.id, true); indexKey(phoneMap, mobileKey(previous.mobilePhone), entry.id, true); }
    indexKey(codeMap, trackingKey(entry.trackingCode), entry.id); indexKey(phoneMap, mobileKey(entry.mobilePhone), entry.id);
    visited.set(entry.id, entry);
  }
  candidates.forEach((entry) => remember(entry));
  const inserts = new Set<string>();
  const patches = new Map<string, Patch>();
  for (const row of rows) {
    if (row.error) { addIssue(stats, row.row, row.error, "invalid", row.field); continue; }
    const code = trackingKey(row.fields.trackingCode), phone = mobileKey(row.fields.mobilePhone);
    const codeMatches = matchedIds(codeMap, code), phoneMatches = matchedIds(phoneMap, phone);
    const idMatch = row.id && visited.has(row.id) ? row.id : null;
    if (codeMatches.length > 1 || (!idMatch && !codeMatches.length && phoneMatches.length > 1)) {
      const keys = [code && "کد پیگیری", phone && "شماره همراه"].filter(Boolean).join(" و ");
      addIssue(stats, row.row, `${keys} این ردیف در پرونده‌های مختلف تکرار شده و مشخص نیست کدام پرونده باید تغییر کند.`, "conflict");
      continue;
    }
    const matched = idMatch || codeMatches[0] || phoneMatches[0];
    if (matched && ((row.id && matched !== row.id) || codeMatches.some((key) => key !== matched) || (phoneMatches.length > 0 && !phoneMatches.includes(matched)))) {
      const parts: string[] = [];
      if (row.id && matched !== row.id) parts.push("شناسه پرونده به رکورد دیگری تعلق دارد");
      if (codeMatches.length && !codeMatches.includes(matched)) parts.push("کد پیگیری به پرونده دیگری تعلق دارد");
      if (phoneMatches.length && !phoneMatches.includes(matched)) parts.push("شماره همراه به پرونده دیگری تعلق دارد");
      addIssue(stats, row.row, `${parts.join(" و ")}؛ برای جلوگیری از تغییر اشتباه، این ردیف اعمال نشد.`, "conflict");
      continue;
    }
    if (matched) {
      const previous = visited.get(matched)!;
      if (mode === "import" || previous.status === "archived") {
        addIssue(stats, row.row, previous.status === "archived"
          ? "پرونده منطبق بایگانی شده و در حالت فعلی قابل تغییر نیست."
          : `پرونده‌ای با همین ${code ? "کد پیگیری" : "شماره همراه"} از قبل ثبت شده و در حالت «ورود» فقط پرونده‌های تازه ساخته می‌شود.`, previous.status === "archived" ? "archived" : "duplicate");
        continue;
      }
      const patch: Patch = {};
      for (const [field] of columns) {
        const value = row.fields[field];
        if (value && previous[field] !== value && (!fill || !previous[field])) patch[field] = value;
      }
      const entity = entityOf(row.fields.accountType, patch.companyName ?? previous.companyName);
      if (previous.accountType !== entity) patch.accountType = entity;
      if (!Object.keys(patch).length) { stats.unchanged++; continue; }
      if (patch.contactStage) patch.status = stageStatus(patch.contactStage);
      remember({ ...previous, ...patch }, previous);
      if (!inserts.has(matched)) patches.set(matched, { ...patches.get(matched), ...patch });
      stats.updated++;
    } else {
      if (mode === "sync" && (!addNew || row.id)) {
        addIssue(stats, row.row, row.id
          ? "شناسه پرونده‌ای با این UUID در این فضای کاری وجود ندارد."
          : "هیچ پرونده‌ای با این کد پیگیری یا شماره همراه یافت نشد و افزودن ردیف‌های جدید فعال نیست.", "missing");
        continue;
      }
      if (!Object.values(row.fields).some(Boolean)) { addIssue(stats, row.row, "هیچ مقداری در ستون‌های شناخته‌شده این ردیف ثبت نشده است.", "empty"); continue; }
      const id = crypto.randomUUID();
      inserts.add(id);
      remember({ ...row.fields, id, accountType: entityOf(row.fields.accountType, row.fields.companyName) as string, status: stageStatus(row.fields.contactStage) });
      stats.inserted++;
    }
  }
  if (inserts.size) await tx.insert(leads).values(Array.from(inserts, (id) => ({ ...visited.get(id)!, fullName: visited.get(id)?.fullName || "" })));
  if (patches.size) {
    const keys = [...columns.map(([key]) => key), "accountType", "status"] as const;
    const updates = keys.filter((key) => Array.from(patches.values()).some((patch) => key in patch)).map((key) => {
      const col = sql.identifier(projectFields[key].name);
      return sql`${col} = case when delta.patch ? ${key} then delta.patch ->> ${key} else item.${col} end`;
    });
    const json = JSON.stringify(Array.from(patches, ([id, patch]) => ({ id, patch })));
    await tx.execute(sql`update ${leads} as item set ${sql.join(updates, sql`, `)}, updated_at = now() from jsonb_to_recordset(${json}::jsonb) as delta(id uuid, patch jsonb) where item.id = delta.id`);
  }
}

async function save(actor: Actor, file: File, mode: ImportMode, options: { fill: boolean; addNew: boolean }, emit: (payload: Record<string, unknown>) => void) {
  const parsed = await parseSpreadsheet(file);
  const total = parsed.preview.total;
  const stats: ImportResult = { total, inserted: 0, updated: 0, unchanged: 0, errors: 0, skipped: 0, issues: [], reasons: [] };
  const stride = Math.max(chunkSize, Math.floor(total / 24));
  emit({ type: "progress", processed: 0, total });
  return db.transaction(async (tx) => {
    await dataLock(tx);
    let batch: ExcelRow[] = [], processed = 0, lastProgress = 0;
    for (const row of parsed.rows()) {
      batch.push(row);
      if (batch.length === chunkSize) {
        await applyChunk(tx, batch, mode, options.fill, options.addNew, stats);
        processed += batch.length; batch = [];
        if (processed - lastProgress >= stride) { lastProgress = processed; emit({ type: "progress", processed, total }); }
      }
    }
    if (batch.length) await applyChunk(tx, batch, mode, options.fill, options.addNew, stats);
    stats.reasons = reasonSummary(stats.issues);
    if (stats.issues.length >= 250) stats.issues.push({ row: 0, reason: "فهرست کامل دلایل در فایل گزارش ردیف‌ها موجود است.", category: "empty" });
    await tx.insert(importLogs).values({ filename: parsed.preview.filename, totalRows: total, insertedCount: stats.inserted, updatedCount: stats.updated, errorCount: stats.errors, importedBy: actor.user.id });
    await logEvent(tx, actor, mode === "import" ? "excel.import" : "excel.sync", mode === "import" ? "ورود فایل اکسل" : "به‌روزرسانی با اکسل", {
      detail: parsed.preview.filename,
      meta: { ...stats, issues: stats.issues.slice(0, 80), state: stats.errors || stats.skipped ? "review" : "done", policy: options.fill ? "fill" : "apply" },
    });
    return stats;
  });
}

export async function POST(req: NextRequest) {
  try {
    const actor = await getActor(req);
    if (Number(req.headers.get("content-length")) > maxFile + 512 * 1024) throw new UserError("حداکثر حجم فایل ۴۰ مگابایت است.", 413);
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw new UserError("ابتدا فایل اکسل را انتخاب کنید.");
    const mode = form?.get("mode") === "sync" ? "sync" : "import";
    assert(mode === "sync" ? actor.rights.sync : actor.rights.import);
    if (form?.get("action") === "preview") return Response.json({ preview: (await parseSpreadsheet(file)).preview });
    const options = { fill: form?.get("policy") === "fill", addNew: mode === "sync" && form?.get("addNew") === "true" };
    assert(!options.addNew || actor.rights.import, "افزودن ردیف جدید در به‌روزرسانی به مجوز ورود اکسل نیاز دارد.");
    if (!req.headers.get("accept")?.includes("application/x-ndjson")) return Response.json({ stats: await save(actor, file, mode, options, () => undefined) });
    const encoder = new TextEncoder();
    let open = true;
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const emit = (data: Record<string, unknown>) => { if (open) controller.enqueue(encoder.encode(JSON.stringify(data) + "\n")); };
        try {
          emit({ type: "starting" });
          const stats = await save(actor, file, mode, options, emit);
          emit({ type: "result", stats });
        } catch (err) {
          const message = err instanceof UserError ? err.message : "پردازش فایل کامل نشد؛ هیچ تغییری از این عملیات ذخیره نشده است.";
          if (!(err instanceof UserError)) console.error("SAZA CRM Excel import failed:", err instanceof Error ? err.name : "error");
          await logEvent(db, actor, mode === "import" ? "excel.import" : "excel.sync", "پردازش فایل ناموفق بود", { detail: file.name.slice(0, 250), meta: { state: "failed", reason: message } }).catch(() => undefined);
          emit({ type: "error", error: message });
        } finally { if (open) controller.close(); }
      },
      cancel() { open = false; },
    });
    return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
  } catch (err) { return rejected(err); }
}

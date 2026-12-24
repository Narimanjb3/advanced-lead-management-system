"use client";

import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Play, SearchCheck } from "lucide-react";
import { useRef, useState } from "react";
import * as XLSX from "@e965/xlsx";
import { Badge, Button, PanelHead, json, reason, request, saveBlob, type OnToast } from "@/components/dot/ui";
import { faNumber } from "@/lib/jalali";
import { assertImportRowLimit, countNonEmptyRows, jsonRowBatches, MAX_IMPORT_BATCH_BYTES, MAX_IMPORT_BATCH_ROWS } from "@/lib/import-limits";
import { integratedSampleCsv, integratedSampleWorkbookBlob } from "@/lib/stage4-excel";
import "./Stage4Panels.css";

const phpMode = process.env.NEXT_PUBLIC_PHP === "1";

type PreviewResponse = {
  preview: boolean;
  batchId?: string | null;
  replay?: boolean;
  summary: { totalRows: number; ready: number; leadsCreated: number; leadsUpdated: number; followupsCreated: number; followupsDeduped: number; needsReview: number; invalid: number };
  reportImpact: { affectedReports: string[]; leadsDelta: number; leadsUpdated: number; followupsAdded: number; followupsDeduped: number; overdueFollowupsAdded: number; affectedAssignees: string[]; preservesExistingHistory: boolean };
  rows: { row: number; status: string; leadAction?: string; followupAction?: string; assigneeName?: string | null; field?: string; reason?: string }[];
};

const headerMap: Record<string, { target: "field" | "meta" | "followup"; key: string }> = {
  "کد پیگیری": { target: "field", key: "trackingCode" },
  "نام و نام خانوادگی": { target: "field", key: "fullName" },
  "تلفن همراه": { target: "field", key: "mobilePhone" },
  "نام شرکت": { target: "field", key: "companyName" },
  "منبع ورودی": { target: "field", key: "leadSource" },
  "مرحله ارتباط": { target: "field", key: "contactStage" },
  "اولویت": { target: "field", key: "priority" },
  "نوع شخصیت": { target: "field", key: "accountType" },
  "شناسه پرونده": { target: "meta", key: "id" },
  "ایمیل کارشناس مسئول": { target: "meta", key: "assigneeEmail" },
  "شناسه کارشناس مسئول": { target: "meta", key: "assigneeId" },
  "نام کارشناس مسئول": { target: "meta", key: "assigneeName" },
  "عنوان پیگیری": { target: "followup", key: "title" },
  "نوع پیگیری": { target: "followup", key: "followupType" },
  "تاریخ سررسید پیگیری": { target: "followup", key: "dueDate" },
  "اولویت پیگیری": { target: "followup", key: "priority" },
  "توضیح پیگیری": { target: "followup", key: "description" },
};

async function parseIntegratedFile(file: File) {
  const buf = await file.arrayBuffer();
  const book = XLSX.read(buf, { type: "array", raw: false, cellText: true });
  const sheet = book.Sheets[book.SheetNames[0]];
  const matrix = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, defval: "" });
  const headers = (matrix[0] || []).map((h) => String(h).trim());
  const totalRows = countNonEmptyRows(matrix.slice(1));
  assertImportRowLimit(totalRows);
  const rows: Record<string, unknown>[] = [];
  for (let i = 1; i < matrix.length; i++) {
    const line = matrix[i];
    if (!line || !line.some((cell) => String(cell).trim() !== "")) continue;
    const fields: Record<string, string> = {};
    const followup: Record<string, string> = {};
    const item: Record<string, unknown> = { row: i + 1, fields };
    headers.forEach((h, colIdx) => {
      const map = headerMap[h];
      const val = String(line[colIdx] ?? "").trim();
      if (!map || val === "") return;
      if (map.target === "field") fields[map.key] = val;
      else if (map.target === "meta") item[map.key] = val;
      else followup[map.key] = val;
    });
    if (Object.keys(followup).length) item.followup = followup;
    rows.push(item);
  }
  return { headers, rows, totalRows };
}

export function IntegratedExcelStudio({ refresh, toast }: { refresh: () => void; toast: OnToast }) {
  const [mode, setMode] = useState<"create_only" | "update_only" | "upsert">("upsert");
  const [rowScope, setRowScope] = useState<"lead_only" | "followup_only" | "combined">("combined");
  const [emptyPolicy, setEmptyPolicy] = useState<"ignore_empty" | "fill_empty" | "overwrite_empty">("ignore_empty");
  const [confirmDestructive, setConfirmDestructive] = useState(false);
  const [fileName, setFileName] = useState("");
  const [parsedRows, setParsedRows] = useState<Record<string, unknown>[]>([]);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [fileError, setFileError] = useState("");
  const batchRequestIds = useRef<string[]>([]);
  const [progress, setProgress] = useState<{ phase: "preview" | "commit"; processed: number; total: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const pickFile = async (file: File | null) => {
    if (!file) return;
    setFileName("");
    setParsedRows([]);
    setPreview(null);
    setFileError("");
    batchRequestIds.current = [];
    setProgress(null);
    if (file.size > 40 * 1024 * 1024) {
      const message = "حداکثر حجم فایل ۴۰ مگابایت است.";
      setFileError(message);
      return toast(message, "error");
    }
    try {
      const { rows, totalRows } = await parseIntegratedFile(file);
      if (!rows.length) return toast("ردیف قابل خواندنی در فایل یافت نشد.", "error");
      setFileName(file.name);
      setParsedRows(rows);
      toast(`${faNumber(totalRows)} ردیف خوانده شد. اکنون پیش‌نمایش را اجرا کنید.`);
    } catch (err) {
      const message = reason(err);
      setFileError(message);
      toast(message, "error");
    }
  };

  const runPreview = async () => {
    if (!parsedRows.length || busy) return;
    setBusy(true);
    try {
      const aggregate: PreviewResponse = { preview: true, summary: { totalRows: 0, ready: 0, leadsCreated: 0, leadsUpdated: 0, followupsCreated: 0, followupsDeduped: 0, needsReview: 0, invalid: 0 }, reportImpact: { affectedReports: [], leadsDelta: 0, leadsUpdated: 0, followupsAdded: 0, followupsDeduped: 0, overdueFollowupsAdded: 0, affectedAssignees: [], preservesExistingHistory: true }, rows: [] };
      let processed = 0;
      for (const rows of jsonRowBatches(parsedRows, chunk => ({ filename: fileName, mode, rowScope, emptyPolicy, rows: chunk }), MAX_IMPORT_BATCH_ROWS, MAX_IMPORT_BATCH_BYTES)) {
        const res = await request<PreviewResponse>("/api/excel/preview", json("POST", { filename: fileName, mode, rowScope, emptyPolicy, rows }));
        for (const key of Object.keys(aggregate.summary) as (keyof PreviewResponse["summary"])[]) aggregate.summary[key] += Number(res.summary[key] ?? 0);
        aggregate.reportImpact.leadsDelta += res.reportImpact.leadsDelta;
        aggregate.reportImpact.leadsUpdated += res.reportImpact.leadsUpdated;
        aggregate.reportImpact.followupsAdded += res.reportImpact.followupsAdded;
        aggregate.reportImpact.followupsDeduped += res.reportImpact.followupsDeduped;
        aggregate.reportImpact.overdueFollowupsAdded += res.reportImpact.overdueFollowupsAdded;
        aggregate.reportImpact.affectedReports = [...new Set([...aggregate.reportImpact.affectedReports, ...res.reportImpact.affectedReports])];
        aggregate.reportImpact.affectedAssignees = [...new Set([...aggregate.reportImpact.affectedAssignees, ...res.reportImpact.affectedAssignees])];
        aggregate.rows.push(...res.rows.slice(0, Math.max(0, 250 - aggregate.rows.length)));
        processed += rows.length;
        setProgress({ phase: "preview", processed, total: parsedRows.length });
      }
      setPreview(aggregate);
    } catch (err) { toast(reason(err), "error"); }
    finally { setBusy(false); }
  };

  const runCommit = async () => {
    if (!parsedRows.length || !preview || busy) return;
    if (emptyPolicy === "overwrite_empty" && !confirmDestructive) {
      toast("برای بازنویسی مقادیر موجود با خانه‌های خالی، تأیید صریح را علامت بزنید.", "error");
      return;
    }
    setBusy(true);
    let processed = 0;
    try {
      const aggregate: PreviewResponse = { preview: false, replay: false, summary: { totalRows: 0, ready: 0, leadsCreated: 0, leadsUpdated: 0, followupsCreated: 0, followupsDeduped: 0, needsReview: 0, invalid: 0 }, reportImpact: { affectedReports: [], leadsDelta: 0, leadsUpdated: 0, followupsAdded: 0, followupsDeduped: 0, overdueFollowupsAdded: 0, affectedAssignees: [], preservesExistingHistory: true }, rows: [] };
      let batchIndex = 0;
      for (const rows of jsonRowBatches(parsedRows, chunk => ({ requestId: "00000000-0000-4000-8000-000000000000", filename: fileName, mode, rowScope, emptyPolicy, confirmDestructive, rows: chunk }), MAX_IMPORT_BATCH_ROWS, MAX_IMPORT_BATCH_BYTES)) {
        const requestId = batchRequestIds.current[batchIndex] || (batchRequestIds.current[batchIndex] = crypto.randomUUID());
        const res = await request<PreviewResponse>("/api/excel/commit", json("POST", { requestId, filename: fileName, mode, rowScope, emptyPolicy, confirmDestructive, rows }));
        aggregate.replay = aggregate.replay || Boolean(res.replay);
        for (const key of Object.keys(aggregate.summary) as (keyof PreviewResponse["summary"])[]) aggregate.summary[key] += Number(res.summary[key] ?? 0);
        aggregate.reportImpact.leadsDelta += res.reportImpact.leadsDelta;
        aggregate.reportImpact.leadsUpdated += res.reportImpact.leadsUpdated;
        aggregate.reportImpact.followupsAdded += res.reportImpact.followupsAdded;
        aggregate.reportImpact.followupsDeduped += res.reportImpact.followupsDeduped;
        aggregate.reportImpact.overdueFollowupsAdded += res.reportImpact.overdueFollowupsAdded;
        aggregate.reportImpact.affectedReports = [...new Set([...aggregate.reportImpact.affectedReports, ...res.reportImpact.affectedReports])];
        aggregate.reportImpact.affectedAssignees = [...new Set([...aggregate.reportImpact.affectedAssignees, ...res.reportImpact.affectedAssignees])];
        aggregate.rows.push(...res.rows.slice(0, Math.max(0, 250 - aggregate.rows.length)));
        processed += rows.length;
        batchIndex++;
        setProgress({ phase: "commit", processed, total: parsedRows.length });
      }
      setPreview(aggregate);
      refresh();
      toast(aggregate.replay ? "دسته‌های ثبت‌شده بازیابی شدند؛ از ثبت دوباره جلوگیری شد." : "ثبت دسته‌های اکسل با موفقیت انجام شد.");
    } catch (err) { if (processed) refresh(); toast(processed ? `${faNumber(processed)} ردیف پردازش شد؛ اجرای دوباره با همین فایل از تکرار دسته‌های کامل‌شده جلوگیری می‌کند. ${reason(err)}` : reason(err), "error"); }
    finally { setBusy(false); }
  };

  return <section className="panel s4-panel" aria-label="ورود یکپارچه پرونده، مسئول و پیگیری از اکسل">
    <PanelHead title="ورود یکپارچه اکسل (پرونده + کارشناس مسئول + پیگیری)" subtitle="پیش‌نمایش تغییرات، تشخیص تطبیق مبهم، اثر بر گزارش‌ها و جلوگیری از ثبت تکراری پیگیری‌ها" icon={<FileSpreadsheet size={19}/>}
      action={<div className="s4-row">
        <Button size="small" onClick={() => saveBlob(integratedSampleWorkbookBlob(), "integrated-lead-followup-sample.xlsx")}><Download size={14}/> قالب نمونه XLSX</Button>
        <Button size="small" kind="quiet" onClick={() => saveBlob(new Blob([integratedSampleCsv()], { type: "text/csv;charset=utf-8" }), "integrated-lead-followup-sample.csv")}><Download size={14}/> نمونه CSV</Button>
      </div>}/>

    {!phpMode ? <div className="s4-notice">مسیرهای <code>POST /api/excel/preview</code> و <code>POST /api/excel/commit</code> در بک‌اند PHP (مهاجرت ۰۰۶) پیاده‌سازی و آزمون شده‌اند. دانلود قالب نمونه بالا در همه حالت‌ها فعال است؛ اجرای پیش‌نمایش و ثبت نیازمند اتصال به بک‌اند PHP است.</div> : <>
      <div className="s4-grid">
        <label className="field">نوع داده فایل<select className="input" disabled={busy || Boolean(preview)} value={rowScope} onChange={(e) => setRowScope(e.target.value as typeof rowScope)}><option value="combined">ترکیبی (لید + مسئول + پیگیری)</option><option value="lead_only">فقط پرونده لید</option><option value="followup_only">فقط پیگیری (متصل به لید موجود)</option></select></label>
        <label className="field">حالت ثبت<select className="input" disabled={busy || Boolean(preview)} value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}><option value="upsert">ایجاد و به‌روزرسانی</option><option value="create_only">فقط ایجاد</option><option value="update_only">فقط به‌روزرسانی</option></select></label>
        <label className="field">رفتار خانه‌های خالی<select className="input" disabled={busy || Boolean(preview)} value={emptyPolicy} onChange={(e) => setEmptyPolicy(e.target.value as typeof emptyPolicy)}><option value="ignore_empty">نادیده‌گرفتن خانه‌های خالی</option><option value="fill_empty">فقط تکمیل فیلدهای خالی</option><option value="overwrite_empty">بازنویسی با مقدار خالی (نیازمند تأیید)</option></select></label>
        <label className="field">انتخاب فایل XLSX/CSV<input className="input" type="file" accept=".xlsx,.xls,.csv" onChange={(e) => { void pickFile(e.target.files?.[0] ?? null); e.target.value = ""; }}/></label>
      </div>

      {fileError && <div className="s4-notice" role="alert">{fileError}</div>}

      {busy && progress && <div className="s4-notice" role="status"><strong>{progress.phase === "preview" ? "پیش‌نمایش" : "ثبت"} مرحله‌ای:</strong> {faNumber(progress.processed)} از {faNumber(progress.total)} ردیف<progress style={{ width: "100%" }} value={Math.floor(progress.processed * 100 / Math.max(1, progress.total))} max={100}/></div>}

      {emptyPolicy === "overwrite_empty" && <label className="s4-warn" style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={confirmDestructive} onChange={(e) => setConfirmDestructive(e.target.checked)}/> تأیید می‌کنم که خانه‌های خالی فایل می‌توانند مقادیر موجود پرونده را پاک کنند (تاریخچه حذف نمی‌شود).</label>}

      <div className="s4-row">
        <Button kind="soft" disabled={!parsedRows.length || busy} onClick={() => void runPreview()}><SearchCheck size={16}/> اجرای پیش‌نمایش و بررسی تطبیق ({faNumber(parsedRows.length)} ردیف)</Button>
        {preview && preview.preview && <Button kind="primary" disabled={busy || preview.summary.ready === 0} onClick={() => void runCommit()}><Play size={16}/> تأیید و ثبت نهایی ردیف‌های معتبر</Button>}
      </div>

      {preview && <>
        <div className="s4-kpi-grid">
          <div className="s4-kpi"><span>پرونده جدید</span><strong>{faNumber(preview.summary.leadsCreated)}</strong></div>
          <div className="s4-kpi"><span>پرونده به‌روزرسانی</span><strong>{faNumber(preview.summary.leadsUpdated)}</strong></div>
          <div className="s4-kpi"><span>پیگیری جدید / تکراری ردشده</span><strong>{faNumber(preview.summary.followupsCreated)} / {faNumber(preview.summary.followupsDeduped)}</strong></div>
          <div className="s4-kpi"><span>نیازمند بررسی دستی</span><strong>{faNumber(preview.summary.needsReview)}</strong></div>
          <div className="s4-kpi"><span>نامعتبر</span><strong>{faNumber(preview.summary.invalid)}</strong></div>
        </div>
        <div className="s4-notice">
          <strong>پیش‌نمایش اثر بر گزارش‌ها:</strong> {preview.reportImpact.affectedReports.join(" · ") || "تغییری در گزارش‌ها ایجاد نمی‌شود."}
          {preview.reportImpact.overdueFollowupsAdded > 0 && ` · توجه: ${faNumber(preview.reportImpact.overdueFollowupsAdded)} پیگیری معوق به کارتابل اضافه می‌شود.`}
          {" · تاریخچه موجود پرونده‌ها حفظ می‌شود."}
        </div>
        <div className="table-scroll"><table className="report-table"><thead><tr><th>ردیف</th><th>وضعیت</th><th>عملیات لید</th><th>عملیات پیگیری</th><th>مسئول / توضیح</th></tr></thead>
          <tbody>{preview.rows.slice(0, 50).map((r) => <tr key={`${r.row}-${r.status}`}>
            <td>{faNumber(r.row)}</td>
            <td>{r.status === "ready" || r.status === "committed" ? <Badge tone="teal"><CheckCircle2 size={12}/> {r.status === "committed" ? "ثبت شد" : "آماده"}</Badge> : r.status === "needs_review" ? <Badge tone="orange"><AlertTriangle size={12}/> بررسی دستی</Badge> : <Badge tone="slate">نامعتبر</Badge>}</td>
            <td>{r.leadAction || "—"}</td>
            <td>{r.followupAction || "—"}</td>
            <td>{r.reason || r.assigneeName || "—"}</td>
          </tr>)}</tbody></table></div>
      </>}
    </>}
  </section>;
}

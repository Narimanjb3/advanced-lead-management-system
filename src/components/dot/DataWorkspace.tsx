"use client";

import { ArrowLeft, Check, CircleAlert, CircleCheck, CloudUpload, Download, FileDown, FileSpreadsheet, FileUp, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { faNumber } from "@/lib/jalali";
import { cleanName, columns, entityField, entityTypes, type ExcelPreview, type ImportIssue, type ImportMode, type ImportResult, type User } from "@/types/crm";
import { ActivityPanel } from "./Management";
import { Badge, Button, Empty, Failure, Heading, Hint, IconButton, PanelHead, fileDownload, reason, request, saveBlob, useRemote, type OnToast } from "./ui";
import { sampleWorkbookBlob } from "@/lib/excel-template";
import { IntegratedExcelStudio } from "@/components/dot/IntegratedExcelStudio";
import { jsonRowBatches, MAX_IMPORT_BATCH_BYTES, MAX_IMPORT_BATCH_ROWS } from "@/lib/import-limits";

const copy = {
  import: { title: "ورود اکسل", subtitle: "سرنخ‌های جدید را از فایل به بانک پرونده‌ها اضافه کنید.", run: "ثبت پرونده‌های جدید", done: "نتیجه ورود اکسل", icon: FileUp, how: "پرونده‌های موجود بدون تغییر می‌مانند. سطر دارای اطلاعات ناقص هم پرونده می‌گیرد و بعداً قابل تکمیل است." },
  sync: { title: "به‌روزرسانی اکسل", subtitle: "تغییرات فایل تازه را با پرونده‌های موجود همگام کنید.", run: "اجرای به‌روزرسانی", done: "نتیجه به‌روزرسانی", icon: RefreshCw, how: "تطبیق با شناسه پرونده، کد پیگیری یا شماره همراه یکتا انجام می‌شود. داده‌های خالی فایل، مقادیر قبلی را پاک نمی‌کنند." },
};
const englishSize = (bytes: number) => bytes > 1048576 ? `${faNumber(Math.round(bytes * 10 / 1048576) / 10)} مگابایت` : `${faNumber(Math.max(1, Math.round(bytes / 1024)))} کیلوبایت`;

export function DataUpload({ mode, revision, refresh, toast, canInsert }: { mode: ImportMode; revision: number; refresh: () => void; toast: OnToast; canInsert: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ExcelPreview | null>(null);
  const [stage, setStage] = useState(0);
  const [policy, setPolicy] = useState("apply");
  const [addNew, setAddNew] = useState(false);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [progress, setProgress] = useState<{ processed: number; total: number } | null>(null);
  const importBatchIds = useRef<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const t = copy[mode];
  const matchCount = preview?.columns.filter(({ label }) => label).length ?? 0;
  const percent = progress ? Math.min(99, Math.floor(100 * progress.processed / Math.max(1, progress.total))) : 0;
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);
  const choose = (chosen: File | null) => {
    if (busy) return;
    setError(""); setPreview(null); setResult(null); setStage(0); setFile(null); importBatchIds.current=[]; setProgress(null);
    if (!chosen) return;
    if (!/\.(xlsx|xls|csv)$/i.test(chosen.name)) { setError("فایل XLSX، XLS یا CSV انتخاب کنید."); return; }
    if (!chosen.size || chosen.size > 40 * 1024 * 1024) { setError("اندازه فایل باید بیشتر از صفر و کمتر از ۴۰ مگابایت باشد."); return; }
    setFile(chosen);
  };
  const form = (action: string) => {
    const fd = new FormData();
    if (file) fd.set("file", file);
    fd.set("mode", mode); fd.set("action", action); fd.set("policy", policy); fd.set("addNew", String(canInsert && addNew));
    return fd;
  };
  const inspect = async () => {
    if (!file || busy) return;
    setBusy(true); setError("");
    try {
      if (process.env.NEXT_PUBLIC_PHP === "1") {
        const parsed = await (await import("@/lib/spreadsheet")).parseSpreadsheet(file);
        setPreview(parsed.preview);
        setStage(1);
      } else {
        const res = await request<{ preview: ExcelPreview }>("/api/leads/import", { method: "POST", body: form("preview") });
        setPreview(res.preview);
        setStage(1);
      }
    }
    catch (err) { setError(reason(err)); } finally { setBusy(false); }
  };
  const execute = async () => {
    if (!file || !preview || busy) return;
    setBusy(true); setError(""); setProgress(null);
    let finished = false;
    let confirmedRows = 0;
    try {
      if(process.env.NEXT_PUBLIC_PHP==="1"){
        const parsed=await (await import("@/lib/spreadsheet")).parseSpreadsheet(file);
        const aggregate:ImportResult={total:0,inserted:0,updated:0,unchanged:0,skipped:0,errors:0,issues:[],reasons:[]};
        const reasonMap=new Map<ImportResult["reasons"][number]["category"],ImportResult["reasons"][number]>();
        const batches=jsonRowBatches(parsed.rows(),rows=>({mode,policy,addNew:canInsert && addNew,filename:file.name,requestId:"",rows}),MAX_IMPORT_BATCH_ROWS,MAX_IMPORT_BATCH_BYTES);
        let batchIndex=0;
        for(const rows of batches){
          const requestId=importBatchIds.current[batchIndex] || (importBatchIds.current[batchIndex]=crypto.randomUUID());
          const res=await request<{stats:ImportResult}>("/api/leads/import",{method:"POST",body:JSON.stringify({mode,policy,addNew:canInsert && addNew,filename:file.name,requestId,rows})});
          const stats=res.stats;
          for(const key of ["total","inserted","updated","unchanged","skipped","errors"] as const) aggregate[key]+=stats[key];
          aggregate.issues.push(...stats.issues);
          for(const item of stats.reasons){const existing=reasonMap.get(item.category);if(existing) existing.count+=item.count;else reasonMap.set(item.category,{...item});}
          batchIndex++;
          confirmedRows+=rows.length;
          setProgress({processed:confirmedRows,total:parsed.preview.total});
        }
        aggregate.reasons=[...reasonMap.values()];
        setResult(aggregate); setStage(2); refresh(); return;
      }
      const res = await fetch("/api/leads/import", { method: "POST", headers: { Accept: "application/x-ndjson" }, body: form("commit") });
      if (!res.ok || !res.body) { const body = await res.json().catch(() => null); throw new Error(body?.error || "پردازش فایل شروع نشد."); }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const read = await reader.read();
        if (read.done) break;
        buffer += decoder.decode(read.value, { stream: true });
        const lines = buffer.split("\n"); buffer = lines.pop() || "";
        for (const line of lines) if (line) {
          const packet = JSON.parse(line);
          if (packet.type === "error") throw new Error(packet.error);
          if (packet.type === "progress") setProgress(packet);
          if (packet.type === "result") { finished = true; setResult(packet.stats); setStage(2); toast("عملیات ثبت شد؛ نتیجه آماده بررسی است."); refresh(); }
        }
      }
      if (!finished) throw new Error("ارتباط قطع شد. پیش از تلاش دوباره، سابقه عملیات را بررسی کنید.");
    } catch (err) { setError(confirmedRows ? `${faNumber(confirmedRows)} ردیف در دسته‌های کامل‌شده پردازش شد؛ با تکرار همین اجرا از ثبت دوبارهٔ آن‌ها جلوگیری می‌شود. ${reason(err)}` : reason(err)); refresh(); } finally { setBusy(false); }
  };
  const template = async () => { try { await fileDownload("/api/leads/export?template=true", "dot-crm-template.xlsx"); } catch (err) { toast(reason(err), "error"); } };
  const sample = () => { try { saveBlob(sampleWorkbookBlob(), "dot-crm-sample-with-guide.xlsx"); toast("قالب نمونه با دو ردیف داده ساختگی و راهنما دانلود شد."); } catch (err) { toast(reason(err), "error"); } };
  const issueDownload = () => {
    const labels: Record<ImportIssue["category"], string> = { invalid: "مقدار نامعتبر", duplicate: "پرونده تکراری", conflict: "تطبیق مبهم", archived: "پرونده بایگانی‌شده", missing: "پرونده منطبق نبود", empty: "ردیف بی‌محتوا" };
    const source = "\ufeffردیف,دسته,دلیل,ستون\r\n" + (result?.issues || []).map(({ row, reason, category, field }) => `${row},"${labels[category]}","${reason.replaceAll('"', '""')}","${field ?? ""}"`).join("\r\n");
    saveBlob(new Blob([source], { type: "text/csv;charset=utf-8" }), "dot-crm-row-review.csv");
  };
  return <div className="view-stack"><Heading title={t.title} subtitle={t.subtitle} actions={<><Button onClick={sample}><FileSpreadsheet size={17}/> قالب نمونه + راهنما</Button><Button kind="primary" onClick={template}><Download size={17}/> دریافت قالب استاندارد</Button></>}/>
    <IntegratedExcelStudio refresh={refresh} toast={toast}/>
    <div className="work-grid data-grid">
      <section className="panel data-panel"><PanelHead title={stage === 2 ? t.done : "پردازش فایل"} subtitle="بررسی و ثبت با امکان مشاهده نتیجه هر مرحله" icon={<t.icon size={20}/>}/>
        <div className="data-content dialog-stack"><div className="step-strip report-steps">{["انتخاب فایل", "بررسی و تطبیق", "نتیجه عملیات"].map((step, i) => <span key={step} className={i === stage ? "step-active" : i < stage ? "step-done" : ""}><i>{i < stage ? <Check size={13}/> : faNumber(i + 1)}</i>{step}</span>)}</div>
          {error && <Failure message={error}/>}
          {stage === 0 && <>
            <input type="file" className="sr-only" tabIndex={-1} aria-label="انتخاب فایل اکسل" accept=".xlsx,.xls,.csv" ref={input} disabled={busy} onChange={(e) => { choose(e.target.files?.[0] || null); e.target.value = ""; }}/>
            <button type="button" className={`drop-zone${drag ? " drag-active" : ""}`} disabled={busy} onClick={() => input.current?.click()} onDragOver={(event) => { event.preventDefault(); if (!busy) setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(event) => { event.preventDefault(); setDrag(false); choose(event.dataTransfer.files[0] || null); }}>
              <span className="upload-icon"><CloudUpload size={28}/></span><strong>فایل را بکشید و اینجا رها کنید</strong><span>یا برای انتخاب فایل کلیک کنید</span><small dir="ltr">XLSX · XLS · CSV</small>
            </button>
            {file && <div className="selected-file"><span className="mini-icon tone-teal"><FileSpreadsheet size={20}/></span><span><strong dir="auto">{file.name}</strong><small>{englishSize(file.size)}</small></span><IconButton label="حذف فایل انتخاب‌شده" onClick={() => choose(null)} disabled={busy}><Trash2 size={16}/></IconButton></div>}
            <div className="data-actions"><Button kind="primary" disabled={!file || busy} onClick={inspect}>{busy ? "در حال بررسی…" : "بررسی و پیش‌نمایش"}<ArrowLeft size={16}/></Button></div>
          </>}
          {stage === 1 && preview && <>
            <div className="preview-facts"><Badge tone="teal" dot>{faNumber(preview.total)} ردیف داده</Badge><Badge tone="violet">{faNumber(matchCount)} ستون شناسایی‌شده</Badge><Badge tone="slate">سرستون در ردیف {faNumber(preview.headerRow)}</Badge><Badge tone={entityTypes[1]} dot={false}>{entityField[1]}</Badge></div>
            <div className="table-scroll preview-table"><table className="data-table"><thead><tr><th>ردیف</th><th>نام فرد</th><th>شرکت</th><th>کلید تطبیق</th></tr></thead><tbody>{preview.sample.map((sample) => <tr key={sample.row}><td>{faNumber(sample.row)}</td><td>{sample.name || "—"}</td><td>{sample.company || "—"}</td><td><bdi dir="ltr">{sample.key || "—"}</bdi></td></tr>)}</tbody></table></div>
            <details className="mapping"><summary>مشاهده تطبیق سرستون‌ها <Badge tone="slate">{faNumber(preview.columns.length)}</Badge></summary><div>{preview.columns.map((item) => <p key={item.letter}><bdi>{item.letter}</bdi><span>{item.header}</span><Badge tone={item.label ? "teal" : "orange"}>{item.label || "نادیده گرفته می‌شود"}</Badge></p>)}</div></details>
            {!!preview.unkeyed && <Hint>{faNumber(preview.unkeyed)} ردیف کلید تطبیق ندارد؛ {mode === "sync" && !addNew ? "در به‌روزرسانی، این ردیف‌ها رد می‌شوند. برای ثبت یا تکمیل آن‌ها گزینهٔ ثبت ردیف‌های جدید را فعال کنید یا شناسه پرونده را در فایل بگنجانید." : "در ثبت جدید هر ردیف پرونده جداگانه می‌گیرد."}</Hint>}
            {mode === "sync" && <div className="sync-policy"><fieldset><legend>رفتار در برابر پرونده موجود</legend>{[["apply", "اعمال داده‌های جدید", "مقدارهای غیرخالی فایل روی پرونده اعمال می‌شوند."], ["fill", "فقط تکمیل موارد خالی", "مقادیر ثبت‌شده قبلی تغییر نمی‌کنند."]].map(([value, title, text]) => <label className={`option-card${policy === value ? " option-selected" : ""}`} key={value}><input type="radio" name="merge" value={value} checked={policy === value} disabled={busy} onChange={() => setPolicy(value)}/><span><strong>{title}</strong><small>{text}</small></span></label>)}</fieldset><label className="toggle-row"><span><strong>ثبت ردیف‌های جدیدِ بدون تطبیق</strong><small>{canInsert ? "در حالت پیش‌فرض فقط پرونده‌های موجود تغییر می‌کنند." : "این گزینه به مجوز ورود اکسل نیاز دارد."}</small></span><input type="checkbox" role="switch" checked={canInsert && addNew} disabled={busy || !canInsert} onChange={(e) => setAddNew(e.target.checked)}/></label></div>}
            {busy && <div className="import-progress" role="status"><strong>{progress ? `پردازش ${faNumber(progress.processed)} از ${faNumber(progress.total)} ردیف` : "در حال خواندن فایل…"}</strong><progress value={progress ? percent : undefined} max={100}/><small>نتیجه پس از ثبت کامل داده‌ها نمایش داده می‌شود.</small></div>}
            <div className="data-actions"><Button onClick={() => { setStage(0); setError(""); }} disabled={busy}>تغییر فایل</Button><Button kind="primary" onClick={execute} disabled={busy}><Check size={17}/>{busy ? "در حال پردازش…" : t.run}</Button></div>
          </>}
          {stage === 2 && result && <>
            <div className="import-success"><CircleCheck size={24}/><span><strong>پردازش فایل کامل شد</strong><small>{faNumber(result.total)} ردیف بررسی شد. نتیجه در سوابق عملیات ثبت شده است.</small></span></div>
            <div className="import-results">{[["جدید", result.inserted], ["به‌روز", result.updated], ["بدون تغییر", result.unchanged], ["رد شده", result.skipped], ["خطا", result.errors]].map(([label, n]) => <div key={label}><strong>{faNumber(Number(n))}</strong><span>{label}</span></div>)}</div>
            {!!result.reasons.length && <div className="reason-report">
              <h4><CircleAlert size={17}/> دلیل رد شدن ردیف‌ها</h4>
              <p>هر دسته را بررسی کنید تا به‌صورت آگاهانه اقدام شود؛ این عملیات هیچ تغییری در ردیف‌های ردشده اعمال نکرده است.</p>
              {result.reasons.map((item) => <div className="reason-row" key={item.category}>
                <span className={`reason-count tone-${item.category === "conflict" || item.category === "invalid" ? "orange" : item.category === "empty" ? "slate" : "violet"}`}>{faNumber(item.count)}</span>
                <span className="reason-text"><strong>{item.label}</strong><small>{item.hint}</small></span>
              </div>)}
            </div>}
            {!!result.issues.length && <IssueList result={result} download={issueDownload}/>}
            <div className="data-actions"><Button kind="primary" onClick={() => choose(null)}><FileUp size={17}/> پردازش فایل دیگر</Button></div>
          </>}
        </div>
      </section>
      <section className="panel excel-guide"><PanelHead title={mode === "sync" ? "قواعد همگام‌سازی" : "راهنمای ورود اطلاعات"} subtitle="قبل از پردازش فایل" icon={<FileSpreadsheet size={19}/>}/><div className="guide-content"><p>{t.how}</p><ul><li><span>۱</span><div><strong>ساختار استاندارد</strong><p>۲۵ ستون اصلی پرونده پشتیبانی می‌شود. ستون «{entityField[1]}» هم اختیاری است؛ اگر خالی باشد از وجود نام شرکت تشخیص داده می‌شود.</p></div></li><li><span>۲</span><div><strong>{mode === "sync" ? "شناسه پرونده را نگه دارید" : "فیلدهای ناقص مجازند"}</strong><p>{mode === "sync" ? "خروجی اکسل شامل ستون شناسه است. آن را برای به‌روزرسانی دقیق در فایل حفظ کنید." : "فیلدهای ثبت‌نشده خالی می‌مانند. برای جلوگیری از تکرار کد پیگیری یا شماره همراه را وارد کنید."}</p></div></li><li><span>۳</span><div><strong>کنترل حجم فایل</strong><p>فایل تا ۲۰۰٬۰۰۰ ردیف پشتیبانی می‌شود. سامانه آن را خودکار به دسته‌های حداکثر ۲٬۰۰۰ ردیفی تقسیم می‌کند و حجم هر درخواست را جداگانه کنترل می‌کند.</p></div></li></ul><hr/><button type="button" className="text-btn" onClick={template}><Download size={16}/> دریافت قالب ۲۵ ستونه <ArrowLeft size={15}/></button></div></section>
    </div>
    <ActivityPanel revision={revision} kind={mode === "import" ? "excel.import" : "excel.sync"} title="تاریخچه این عملیات" compact/>
  </div>;
}

const exportScopes = [["all", "همه پرونده‌های جاری"], ["won", "قراردادهای موفق"], ["lost", "پرونده‌های از دست رفته"], ["unassigned", "پرونده‌های بدون مسئول"], ["today", "پیگیری‌های امروز"], ["overdue", "پیگیری‌های معوق"], ["archive", "پرونده‌های بایگانی‌شده"]];
export function DataExport({ team, revision, refresh, toast }: { team: User[]; revision: number; refresh: () => void; toast: OnToast }) {
  const [scope, setScope] = useState("all");
  const [assigned, setAssigned] = useState("");
  const [format, setFormat] = useState("xlsx");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const query = new URLSearchParams({ format });
  if (scope === "today" || scope === "overdue") query.set("queue", scope); else query.set("scope", scope);
  if (assigned) query.set("assignedTo", assigned);
  const preview = useRemote<{ total: number }>(`/api/leads/export?preview=true&${query}`, revision);
  const large = format === "xlsx" && !!preview.data && preview.data.total > 120000;
  const download = async () => {
    if (!preview.data?.total || busy) return;
    setBusy(true); setError("");
    try { await fileDownload(`/api/leads/export?${query}`, `dot-crm.${format}`); toast("فایل خروجی آماده شد."); refresh(); }
    catch (err) { setError(reason(err)); } finally { setBusy(false); }
  };
  return <div className="view-stack"><Heading title="خروجی اکسل" subtitle="محدوده داده و قالب فایل را مشخص کنید و یک خروجی قابل بازخوانی بگیرید."/>
    <div className="work-grid data-grid"><section className="panel data-panel"><PanelHead title="تنظیم خروجی پرونده‌ها" subtitle="خروجی شامل ستون‌های استاندارد و شناسه یکتای پرونده است." icon={<FileDown size={21}/>}/><div className="data-content dialog-stack">
      {error && <Failure message={error}/>}{preview.error && <Failure message={preview.error} retry={preview.reload}/>}
      <div className="field-grid"><label className="field">محدوده پرونده‌ها<select className="input" disabled={busy} value={scope} onChange={(e) => setScope(e.target.value)}>{exportScopes.map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select></label><label className="field">مسئول پیگیری<select className="input" disabled={busy || scope === "unassigned"} value={scope === "unassigned" ? "" : assigned} onChange={(e) => setAssigned(e.target.value)}><option value="">همه اعضا</option>{team.map((user) => <option key={user.id} value={user.id}>{cleanName(user.name)}</option>)}</select></label></div>
      <fieldset className="export-formats"><legend>قالب فایل</legend>{[["xlsx", "فایل اکسل", "مناسب بازخوانی، ویرایش و همگام‌سازی"], ["csv", "فایل CSV", "مناسب خروجی حجیم و انتقال بین سامانه‌ها"]].map(([value, label, text]) => <label key={value} className={`option-card${format === value ? " option-selected" : ""}`}><input type="radio" name="export-format" checked={format === value} disabled={busy} onChange={() => setFormat(value)}/><span><strong>{label} <bdi dir="ltr">.{value}</bdi></strong><small>{text}</small></span></label>)}</fieldset>
      <div className="export-preview"><span className="mini-icon tone-violet"><FileSpreadsheet size={20}/></span><span><strong>{preview.loading ? "در حال شمارش…" : `${faNumber(preview.data?.total ?? 0)} پرونده برای خروجی`}</strong><small>۲۵ ستون اطلاعاتی + شناسه پرونده</small></span></div>
      {large && <Hint>برای بیش از ۱۲۰٬۰۰۰ پرونده، قالب CSV را انتخاب کنید.</Hint>}
      <div className="data-actions"><Button kind="primary" disabled={busy || preview.loading || !preview.data?.total || large} onClick={download}><Download size={17}/>{busy ? "در حال تهیه فایل…" : "دریافت فایل خروجی"}</Button></div>
    </div></section><section className="panel excel-guide"><PanelHead title="ساختار فایل خروجی" subtitle="همان ساختار بانک اطلاعات شما" icon={<FileSpreadsheet size={20}/>}/><div className="guide-content"><p>برای بازگرداندن تغییرات به سامانه، ستون «شناسه پرونده» را در فایل نگه دارید و از صفحه به‌روزرسانی اکسل استفاده کنید.</p><div className="column-tags">{columns.map(([key, label]) => <Badge tone="slate" key={key}>{label}</Badge>)}</div></div></section></div>
    <ActivityPanel revision={revision} kind="excel.export" title="تاریخچه فایل‌های خروجی" compact/>
  </div>;
}


function IssueList({ result, download }: { result: ImportResult; download: () => void }) {
  const [open, setOpen] = useState(false);
  return <div className="issue-block">
    <div className="issue-head"><strong>{faNumber(result.issues.length)} مورد برای بررسی</strong><Button size="small" kind="secondary" onClick={download}><Download size={15}/> دریافت گزارش کامل ردیف‌ها</Button></div>
    <div className="issue-list">{(open ? result.issues : result.issues.slice(0, 5)).map((issue, index) => <p key={`${issue.row}-${index}`}><strong>ردیف {faNumber(issue.row)}</strong> {issue.reason}</p>)}</div>
    {result.issues.length > 5 && <Button size="small" kind="quiet" onClick={() => setOpen(!open)}>{open ? "نمایش کمتر" : `مشاهده همه ${faNumber(result.issues.length)} مورد`}</Button>}
  </div>;
}

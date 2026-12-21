"use client";

import { FileText, History, Paperclip, Plus, Save, Tag, Trash2, UploadCloud, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, Failure, IconButton, Loading, request, useRemote, type OnToast } from "@/components/dot/ui";
import { faNumber } from "@/lib/jalali";
import type { Lead, Session } from "@/types/crm";
import "./CaseExtras.css";

const phpMode = process.env.NEXT_PUBLIC_PHP === "1";

type Attachment = { id: string; originalName: string; mimeType: string; sizeBytes: number; uploadedByName?: string | null; createdAt: string };
type HistoryItem = { id: string; type: "stage" | "assignment" | "activity"; createdAt: string; actorName?: string | null; fromStage?: string | null; toStage?: string | null; fromStatus?: string | null; toStatus?: string | null; fromUser?: string | null; toUser?: string | null; kind?: string; label?: string; detail?: string | null };

export function useUnsavedGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
}

const sizeLabel = (bytes: number) => bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${faNumber(Math.max(1, Math.round(bytes / 1024)))} KB`;

function historyText(item: HistoryItem): string {
  if (item.type === "stage") return `تغییر مرحله/وضعیت: ${item.fromStage || item.fromStatus || "—"} ← ${item.toStage || item.toStatus || "—"}`;
  if (item.type === "assignment") return `تغییر مسئول: ${item.fromUser || "بدون مسئول"} ← ${item.toUser || "بدون مسئول"}`;
  return item.label || item.kind || "فعالیت ثبت شد";
}

export function CaseExtras({ lead, session, revision, onChanged, toast }: { lead: Lead; session: Session; revision: number; onChanged?: () => void; toast: OnToast }) {
  const initialTags = Array.isArray(lead.tags) ? lead.tags : lead.tags ? String(lead.tags).split(",").filter(Boolean) : [];
  const [tags, setTags] = useState<string[]>(initialTags);
  const [tagDraft, setTagDraft] = useState("");
  const [savingTags, setSavingTags] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [bump, setBump] = useState(0);
  const attachments = useRemote<{ data: Attachment[] }>(phpMode ? `/api/leads/${lead.id}/attachments` : null, revision + bump);
  const history = useRemote<{ data: HistoryItem[] }>(phpMode ? `/api/leads/${lead.id}/history` : null, revision + bump);

  const addTag = () => {
    const value = tagDraft.trim().replace(/\s+/g, " ");
    if (!value || tags.includes(value)) return setTagDraft("");
    if (tags.length >= 20) return toast("حداکثر ۲۰ برچسب مجاز است.", "error");
    setTags([...tags, value.slice(0, 30)]);
    setTagDraft("");
  };
  const saveTags = async () => {
    setSavingTags(true);
    try {
      await request(`/api/leads/${lead.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version: lead.updatedAt, tags }) });
      toast("برچسب‌های پرونده ذخیره شد.");
      setBump((n) => n + 1);
      onChanged?.();
    } catch (err) { toast(err instanceof Error ? err.message : "ذخیره برچسب انجام نشد.", "error"); }
    finally { setSavingTags(false); }
  };
  const upload = async (file: File | null) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return toast("حداکثر حجم پیوست ۵ مگابایت است.", "error");
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      await request(`/api/leads/${lead.id}/attachments`, { method: "POST", body: form });
      toast("پیوست با رعایت دسترسی پرونده بارگذاری شد.");
      setBump((n) => n + 1);
      onChanged?.();
    } catch (err) { toast(err instanceof Error ? err.message : "بارگذاری پیوست انجام نشد.", "error"); }
    finally { setUploading(false); }
  };
  const removeAttachment = async (id: string) => {
    if (!window.confirm("این پیوست حذف شود؟")) return;
    try {
      await request(`/api/leads/${lead.id}/attachments/${id}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: "{}" });
      toast("پیوست حذف شد.");
      setBump((n) => n + 1);
    } catch (err) { toast(err instanceof Error ? err.message : "حذف پیوست انجام نشد.", "error"); }
  };

  if (!phpMode) {
    return <section className="case-extras" aria-label="امکانات تکمیلی پرونده">
      <div className="case-extra-block"><div className="case-extra-head"><h4><Paperclip size={16}/> برچسب، پیوست و تاریخچه تغییرات</h4></div>
        <p className="report-muted">این بخش به جدول‌های مهاجرت <code>005_case_management.sql</code> و API نسخه PHP/MariaDB متصل است. در حالت توسعه Next.js بدون بک‌اند PHP، به‌عنوان قابلیت عملیاتی نمایش داده نمی‌شود.</p>
      </div>
    </section>;
  }

  return <section className="case-extras" aria-label="برچسب‌ها، پیوست‌ها و تاریخچه تغییرات">
    <div className="case-extra-block">
      <div className="case-extra-head"><h4><Tag size={16}/> برچسب‌های پرونده</h4><Button size="small" kind="primary" onClick={saveTags} disabled={savingTags}><Save size={15}/>{savingTags ? "در حال ذخیره…" : "ذخیره برچسب‌ها"}</Button></div>
      <div className="tag-list">{tags.map((tag) => <span className="case-tag" key={tag}>{tag}<button type="button" aria-label={`حذف برچسب ${tag}`} onClick={() => setTags(tags.filter((item) => item !== tag))}><X size={12}/></button></span>)}</div>
      <div className="tag-add"><input className="input" value={tagDraft} maxLength={30} placeholder="برچسب تازه؛ Enter برای افزودن" onChange={(e) => setTagDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTag(); } }}/><Button size="small" onClick={addTag}><Plus size={15}/>افزودن</Button></div>
    </div>

    <div className="case-extra-block">
      <div className="case-extra-head"><h4><Paperclip size={16}/> فایل‌ها و پیوست‌های مرتبط</h4><label className="btn btn-secondary btn-small" style={{ cursor: "pointer" }}><UploadCloud size={15}/>{uploading ? "در حال بارگذاری…" : "انتخاب فایل"}<input type="file" className="sr-only" accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv,.txt,.docx" disabled={uploading} onChange={(e) => { void upload(e.target.files?.[0] ?? null); e.target.value = ""; }}/></label></div>
      <small className="report-muted">حداکثر ۵ مگابایت؛ نوعهای مجاز: PDF، تصویر، XLSX/XLS/CSV، TXT و DOCX. دسترسی به هر پیوست از روی دسترسی پرونده کنترل می‌شود.</small>
      {attachments.loading && <Loading label="دریافت پیوست‌ها…"/>}
      {attachments.error && <Failure message={attachments.error} retry={attachments.reload}/>}
      {attachments.data?.data.length ? <ul className="attachment-list">{attachments.data.data.map((file) => <li className="attachment-item" key={file.id}>
        <a href={`${process.env.NEXT_PUBLIC_CRM_BASE_PATH || ""}/api/leads/${lead.id}/attachments/${file.id}/download`}><FileText size={15} style={{ display: "inline", verticalAlign: "-2px", marginInlineEnd: 6 }}/>{file.originalName}</a>
        <span className="attachment-meta">{sizeLabel(file.sizeBytes)} · {file.uploadedByName || "سامانه"}</span>
        {(file.uploadedByName ? session.user.name === file.uploadedByName : false) || session.rights.manage ? <IconButton label="حذف پیوست" onClick={() => void removeAttachment(file.id)}><Trash2 size={15}/></IconButton> : null}
      </li>)}</ul> : !attachments.loading && !attachments.error && <p className="report-muted">پیوستی ثبت نشده است.</p>}
    </div>

    <div className="case-extra-block">
      <div className="case-extra-head"><h4><History size={16}/> تاریخچه تغییرات، مسئول و وضعیت</h4><IconButton label="تازه‌سازی تاریخچه" onClick={() => setBump((n) => n + 1)}><History size={15}/></IconButton></div>
      {history.loading && <Loading label="دریافت تاریخچه…"/>}
      {history.error && <Failure message={history.error} retry={history.reload}/>}
      {history.data?.data.length ? <ul className="case-history">{history.data.data.map((item) => <li key={item.id}>{historyText(item)}{item.actorName ? <small> · {item.actorName}</small> : null}<time dateTime={item.createdAt}>{item.createdAt?.replace("T", " ").replace("Z", "")}</time></li>)}</ul> : !history.loading && !history.error && <p className="report-muted">تغییر وضعیت یا مسئول تازه‌ای در تاریخچه ساختاری ثبت نشده است؛ گزارش‌های پیگیری در تب قبلی نمایش داده می‌شوند.</p>}
    </div>
  </section>;
}

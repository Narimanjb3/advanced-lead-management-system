"use client";

import { CalendarClock, CheckCircle2, History, Plus, RefreshCw, UserCheck, XCircle } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Badge, Button, Empty, Failure, Loading, PanelHead, json, reason, request, useRemote, type OnToast } from "@/components/dot/ui";
import JalaliPicker from "@/components/dot/JalaliPicker";
import { faNumber, formatJalaliDate } from "@/lib/jalali";
import type { Lead, ListResult, Session, User } from "@/types/crm";
import "./Stage4Panels.css";

const phpMode = process.env.NEXT_PUBLIC_PHP === "1";

type FollowupRow = { id: string; leadId: string; leadName: string; trackingCode: string | null; ownerId: string | null; ownerName: string | null; teamName: string | null; title: string; description: string | null; followupType: string; priority: string; dueDate: string; status: string; effectiveStatus: string; isOverdue: boolean; outcome: string | null; cancelReason: string | null };
type FollowupResponse = { data: FollowupRow[]; todayJalali: string; timezone: string; counts: { today: number; overdue: number; upcoming: number; done: number; cancelled: number } };

const typeLabels: Record<string, string> = { call: "تماس", message: "پیام", meeting: "جلسه", quote: "پیش‌فاکتور", visit: "بازدید", other: "سایر" };
const statusMeta: Record<string, [string, string]> = {
  scheduled: ["برنامه‌ریزی‌شده", "s4-badge-scheduled"],
  overdue: ["معوق", "s4-badge-overdue"],
  done: ["انجام‌شده", "s4-badge-done"],
  cancelled: ["لغوشده", "s4-badge-cancelled"],
};

export function FollowupWorkbench({ session, team, openLead, toast }: { session: Session; team: User[]; openLead: (id: string) => void; toast: OnToast }) {
  const [bucket, setBucket] = useState<"mine" | "today" | "upcoming" | "overdue" | "team">("mine");
  const [bump, setBump] = useState(0);
  const [busy, setBusy] = useState(false);

  const [leadId, setLeadId] = useState("");
  const [ownerId, setOwnerId] = useState(session.user.id);
  const [title, setTitle] = useState("");
  const [followupType, setFollowupType] = useState("call");
  const [priority, setPriority] = useState("متوسط");
  const [dueDate, setDueDate] = useState("");
  const [description, setDescription] = useState("");

  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const leadsRes = useRemote<ListResult>(phpMode ? "/api/leads?limit=50" : null, bump);
  const listRes = useRemote<FollowupResponse>(phpMode ? `/api/followups?bucket=${bucket}&limit=30` : null, bump);
  const histRes = useRemote<{ data: { id: string; eventType: string; actorName: string | null; fromOwnerName: string | null; toOwnerName: string | null; fromStatus: string | null; toStatus: string | null; fromDueDate: string | null; toDueDate: string | null; reason: string | null; createdAt: string }[] }>(phpMode && historyFor ? `/api/followups/${historyFor}/history` : null, bump);

  if (!phpMode) {
    return <section className="panel s4-panel">
      <PanelHead title="کارتابل ساختاری پیگیری‌ها" subtitle="برنامه‌ریزی‌شده، انجام‌شده، لغوشده و معوق با تاریخچه انتقال" icon={<CalendarClock size={19}/>}/>
      <div className="s4-notice">این کارتابل به مسیرهای واقعی <code>/api/followups</code> و <code>/api/followups/&#123;id&#125;/history</code> در نسخه PHP/MariaDB (مهاجرت ۰۰۶) متصل است. یادآوری خودکار بدون Cron/سرویس ایمیل هاست غیرفعال است و در <code>FOLLOW-UP-WORKFLOW.md</code> مستند شده است.</div>
    </section>;
  }

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!leadId || !title.trim() || !dueDate || busy) return;
    setBusy(true);
    try {
      await request("/api/followups", json("POST", { leadId, ownerId: ownerId || session.user.id, title: title.trim(), description: description.trim(), followupType, priority, dueDate, syncLead: true }));
      setTitle(""); setDescription(""); setDueDate("");
      setBump((n) => n + 1);
      toast("پیگیری ثبت شد.");
    } catch (err) { toast(reason(err), "error"); }
    finally { setBusy(false); }
  };

  const complete = async (row: FollowupRow) => {
    const outcome = window.prompt("نتیجه انجام پیگیری را وارد کنید:");
    if (!outcome || outcome.trim().length < 2) return;
    const nextDue = window.prompt("در صورت نیاز به پیگیری بعدی، تاریخ شمسی (مثلاً 1405/04/10) وارد کنید یا خالی بگذارید:") || "";
    setBusy(true);
    try {
      await request(`/api/followups/${row.id}`, json("PATCH", { status: "done", outcome: outcome.trim(), nextDueDate: nextDue.trim() || undefined }));
      setBump((n) => n + 1);
      toast("پیگیری انجام‌شده ثبت شد.");
    } catch (err) { toast(reason(err), "error"); }
    finally { setBusy(false); }
  };

  const cancel = async (row: FollowupRow) => {
    const cancelReason = window.prompt("دلیل لغو پیگیری (حداقل ۳ نویسه):");
    if (!cancelReason || cancelReason.trim().length < 3) return;
    setBusy(true);
    try {
      await request(`/api/followups/${row.id}`, json("PATCH", { status: "cancelled", cancelReason: cancelReason.trim() }));
      setBump((n) => n + 1);
      toast("پیگیری لغو شد.");
    } catch (err) { toast(reason(err), "error"); }
    finally { setBusy(false); }
  };

  const reassign = async (row: FollowupRow, newOwnerId: string) => {
    if (!newOwnerId || newOwnerId === row.ownerId) return;
    const why = window.prompt("دلیل انتقال پیگیری (الزامی، حداقل ۳ نویسه):");
    if (!why || why.trim().length < 3) return;
    setBusy(true);
    try {
      await request(`/api/followups/${row.id}`, json("PATCH", { ownerId: newOwnerId, reason: why.trim() }));
      setBump((n) => n + 1);
      toast("پیگیری با ثبت دلیل و تاریخچه منتقل شد.");
    } catch (err) { toast(reason(err), "error"); }
    finally { setBusy(false); }
  };

  const leads: Lead[] = leadsRes.data?.data ?? [];
  const counts = listRes.data?.counts;
  const activeUsers = team.filter((u) => u.status === "active");

  return <section className="panel s4-panel" aria-label="کارتابل ساختاری پیگیری‌ها">
    <PanelHead title="کارتابل پیشرفته پیگیری‌ها" subtitle={`منطقه زمانی: ${listRes.data?.timezone ?? "Asia/Tehran"} · امروز شمسی: ${listRes.data?.todayJalali ? formatJalaliDate(listRes.data.todayJalali) : "—"}`} icon={<CalendarClock size={19}/>}
      action={<Button size="small" onClick={() => setBump((n) => n + 1)}><RefreshCw size={14}/> تازه‌سازی</Button>}/>

    <div className="s4-tabs" role="tablist">
      {([
        ["mine", "پیگیری‌های من"],
        ["today", `امروز (${faNumber(counts?.today ?? 0)})`],
        ["overdue", `معوق (${faNumber(counts?.overdue ?? 0)})`],
        ["upcoming", `آینده (${faNumber(counts?.upcoming ?? 0)})`],
        ...(session.rights.assign ? [["team", "نمای مدیریتی تیم"] as const] : []),
      ] as const).map(([key, label]) => <button type="button" key={key} className={`s4-tab${bucket === key ? " is-active" : ""}`} onClick={() => setBucket(key)}>{label}</button>)}
    </div>

    <div className="s4-grid-2">
      <div className="s4-card-soft">
        <h4><Plus size={16}/> ثبت پیگیری جدید</h4>
        <form className="s4-form" onSubmit={create}>
          <label className="field">پرونده مرتبط<select className="input" value={leadId} onChange={(e) => setLeadId(e.target.value)} required><option value="">انتخاب پرونده…</option>{leads.map((l) => <option key={l.id} value={l.id}>{l.fullName} {l.trackingCode ? `(${l.trackingCode})` : ""}</option>)}</select></label>
          <label className="field">عنوان پیگیری<input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="مثلاً تماس پیگیری پیش‌فاکتور"/></label>
          <div className="s4-grid">
            <label className="field">نوع<select className="input" value={followupType} onChange={(e) => setFollowupType(e.target.value)}>{Object.entries(typeLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="field">اولویت<select className="input" value={priority} onChange={(e) => setPriority(e.target.value)}>{["فوری", "بالا", "متوسط", "پایین"].map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
          </div>
          <div className="s4-grid">
            <label className="field">سررسید شمسی<JalaliPicker value={dueDate} onChange={setDueDate} disabled={busy}/></label>
            {session.rights.assign && <label className="field">مسئول پیگیری<select className="input" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>{activeUsers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>}
          </div>
          <label className="field">توضیحات<input className="input" value={description} onChange={(e) => setDescription(e.target.value)}/></label>
          <Button type="submit" kind="primary" disabled={busy || !leadId || !dueDate}>ثبت پیگیری</Button>
        </form>
      </div>

      <div className="s4-card">
        <h4>فهرست پیگیری‌ها ({faNumber(listRes.data?.data.length ?? 0)})</h4>
        {listRes.loading && <Loading label="دریافت پیگیری‌ها…"/>}
        {listRes.error && <Failure message={listRes.error} retry={listRes.reload}/>}
        {listRes.data?.data.length ? <ul className="s4-list">{listRes.data.data.map((row) => {
          const [stLabel, stCls] = statusMeta[row.effectiveStatus] ?? [row.status, "s4-badge-scheduled"];
          return <li className="s4-item" key={row.id}>
            <div className="s4-row-between">
              <span><strong>{row.title}</strong> · <Badge tone="slate">{typeLabels[row.followupType] ?? row.followupType}</Badge> · <span className={stCls}>{stLabel}</span></span>
              <button type="button" className="text-btn" onClick={() => openLead(row.leadId)}>{row.leadName}</button>
            </div>
            <p className="s4-muted">سررسید: <strong>{formatJalaliDate(row.dueDate)}</strong> · اولویت: {row.priority} · مسئول: {row.ownerName || "بدون مسئول"}{row.outcome ? ` · نتیجه: ${row.outcome}` : ""}{row.cancelReason ? ` · علت لغو: ${row.cancelReason}` : ""}</p>
            <div className="s4-row">
              {row.status === "scheduled" && <><Button size="small" kind="primary" disabled={busy} onClick={() => void complete(row)}><CheckCircle2 size={14}/> انجام شد</Button><Button size="small" disabled={busy} onClick={() => void cancel(row)}><XCircle size={14}/> لغو</Button></>}
              {row.status === "scheduled" && session.rights.assign && activeUsers.length > 1 && <select className="input" style={{ maxWidth: 165, minHeight: 32, fontSize: 12 }} aria-label="انتقال پیگیری" value="" onChange={(e) => void reassign(row, e.target.value)}><option value="">انتقال مسئول…</option>{activeUsers.filter((u) => u.id !== row.ownerId).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>}
              <Button size="small" kind="quiet" onClick={() => setHistoryFor(historyFor === row.id ? null : row.id)}><History size={14}/> تاریخچه</Button>
            </div>
            {historyFor === row.id && histRes.data && <ul className="s4-list" style={{ marginTop: 6 }}>{histRes.data.data.map((h) => <li className="s4-muted" key={h.id}><UserCheck size={12} style={{ display: "inline", marginInlineEnd: 4 }}/>{h.eventType} توسط {h.actorName || "سامانه"}{h.toOwnerName ? ` ← ${h.toOwnerName}` : ""}{h.reason ? ` (${h.reason})` : ""}</li>)}</ul>}
          </li>;
        })}</ul> : !listRes.loading && <Empty title="پیگیری‌ای در این کارتابل ثبت نشده است"/>}
      </div>
    </div>
  </section>;
}

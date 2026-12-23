"use client";

import { CalendarClock, CheckCircle2, History, MapPin, Phone, Plus, RefreshCw, UserCheck, XCircle } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { Badge, Button, Empty, Failure, Loading, Modal, Pager, PanelHead, json, reason, request, useRemote, type OnToast } from "@/components/dot/ui";
import JalaliPicker from "@/components/dot/JalaliPicker";
import { faNumber, formatJalaliDate } from "@/lib/jalali";
import type { Lead, ListResult, Session, User } from "@/types/crm";
import "./Stage4Panels.css";

const phpMode = process.env.NEXT_PUBLIC_PHP === "1";
const methodLabels: Record<string, string> = { phone: "تلفنی", in_person: "حضوری" };
const typeLabels: Record<string, string> = { call: "تماس", message: "پیام", meeting: "جلسه", quote: "پیش‌فاکتور", visit: "بازدید", other: "سایر" };
const statusMeta: Record<string, [string, string]> = {
  scheduled: ["برنامه‌ریزی‌شده", "s4-badge-scheduled"],
  overdue: ["معوق", "s4-badge-overdue"],
  done: ["انجام‌شده", "s4-badge-done"],
  cancelled: ["لغوشده", "s4-badge-cancelled"],
};

type FollowupRow = {
  id: string; leadId: string; leadName: string; trackingCode: string | null; ownerId: string | null; ownerName: string | null; teamName: string | null;
  title: string; description: string | null; followupType: string; contactMethod: string | null; resultMethod: string | null;
  priority: string; dueDate: string; status: string; effectiveStatus: string; isOverdue: boolean; outcome: string | null; cancelReason: string | null;
};
type FollowupResponse = {
  data: FollowupRow[]; todayJalali: string; timezone: string;
  counts: { today: number; overdue: number; upcoming: number; done: number; cancelled: number };
  pagination: { page: number; limit: number; total: number; totalPages: number };
};
type FollowupHistoryRow = {
  id: string; eventType: string; actorName: string | null; fromOwnerName: string | null; toOwnerName: string | null;
  fromStatus: string | null; toStatus: string | null; fromDueDate: string | null; toDueDate: string | null;
  fromContactMethod: string | null; toContactMethod: string | null; fromResultMethod: string | null; toResultMethod: string | null;
  reason: string | null; createdAt: string;
};

export function FollowupWorkbench({ session, team, openLead, toast }: { session: Session; team: User[]; openLead: (id: string) => void; toast: OnToast }) {
  const [bucket, setBucket] = useState<"mine" | "today" | "upcoming" | "overdue" | "team">("mine");
  const [bump, setBump] = useState(0);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(1);

  const [leadId, setLeadId] = useState("");
  const [leadLookup, setLeadLookup] = useState("");
  const [ownerId, setOwnerId] = useState(session.user.id);
  const [title, setTitle] = useState("");
  const [followupType, setFollowupType] = useState("call");
  const [contactMethod, setContactMethod] = useState("phone");
  const [priority, setPriority] = useState("متوسط");
  const [dueDate, setDueDate] = useState("");
  const [description, setDescription] = useState("");

  const [methodFilter, setMethodFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [ownerFilter, setOwnerFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [sort, setSort] = useState("due");
  const [leadSearch, setLeadSearch] = useState("");
  const [dueFrom, setDueFrom] = useState("");
  const [dueTo, setDueTo] = useState("");
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [completing, setCompleting] = useState<FollowupRow | null>(null);
  const [outcome, setOutcome] = useState("");
  const [resultMethod, setResultMethod] = useState("phone");
  const [nextDue, setNextDue] = useState("");
  const [cancelFor, setCancelFor] = useState<FollowupRow | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  const leadLookupParams = new URLSearchParams({ limit: "50" });
  if (leadLookup.trim()) leadLookupParams.set("search", leadLookup.trim());
  const leadsRes = useRemote<ListResult>(phpMode ? `/api/leads?${leadLookupParams}` : null, bump, leadLookup.trim() ? 200 : 0);
  const listUrl = useMemo(() => {
    const params = new URLSearchParams({ bucket, limit: "30", page: String(page) });
    if (methodFilter) params.set("method", methodFilter);
    if (statusFilter) params.set("status", statusFilter);
    if (ownerFilter) params.set("ownerId", ownerFilter);
    if (priorityFilter) params.set("priority", priorityFilter);
    params.set("sort", sort);
    if (leadSearch.trim().length >= 2) params.set("q", leadSearch.trim());
    if (dueFrom) params.set("dueFrom", dueFrom);
    if (dueTo) params.set("dueTo", dueTo);
    return `/api/followups?${params.toString()}`;
  }, [bucket, page, methodFilter, statusFilter, ownerFilter, priorityFilter, sort, leadSearch, dueFrom, dueTo]);
  const listRes = useRemote<FollowupResponse>(phpMode ? listUrl : null, bump, leadSearch.trim().length >= 2 ? 200 : 0);
  const histRes = useRemote<{ data: FollowupHistoryRow[] }>(phpMode && historyFor ? `/api/followups/${historyFor}/history` : null, bump);

  if (!phpMode) {
    return <section className="panel s4-panel">
      <PanelHead title="کارتابل ساختاری پیگیری‌ها" subtitle="برنامه‌ریزی، ثبت نتیجه، لغو و تاریخچه" icon={<CalendarClock size={19}/>}/>
      <div className="s4-notice">این کارتابل در نسخه PHP/MariaDB به APIهای واقعی متصل است. برای روش تلفنی/حضوری، مهاجرت دیتابیس ۰۰۸ باید اجرا شده باشد. یادآوری خودکار بدون تنظیم Cron یا سرویس ایمیل هاست فعال نیست.</div>
    </section>;
  }

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!leadId || !title.trim() || !dueDate || !contactMethod || busy) return;
    setBusy(true);
    try {
      await request("/api/followups", json("POST", { leadId, ownerId: ownerId || session.user.id, title: title.trim(), description: description.trim(), followupType, contactMethod, priority, dueDate, syncLead: true }));
      setTitle(""); setDescription(""); setDueDate("");
      setBump((n) => n + 1);
      toast("پیگیری ثبت شد.");
    } catch (err) { toast(reason(err), "error"); }
    finally { setBusy(false); }
  };

  const openComplete = (row: FollowupRow) => {
    setCompleting(row);
    setOutcome("");
    setResultMethod(row.contactMethod || "phone");
    setNextDue("");
  };

  const complete = async (event: FormEvent) => {
    event.preventDefault();
    if (!completing || outcome.trim().length < 2 || !resultMethod || busy) return;
    setBusy(true);
    try {
      await request(`/api/followups/${completing.id}`, json("PATCH", { status: "done", outcome: outcome.trim(), resultMethod, nextDueDate: nextDue || undefined }));
      setCompleting(null);
      setBump((n) => n + 1);
      toast("نتیجه و روش انجام پیگیری ثبت شد.");
    } catch (err) { toast(reason(err), "error"); }
    finally { setBusy(false); }
  };

  const cancel = async (event: FormEvent) => {
    event.preventDefault();
    if (!cancelFor || cancelReason.trim().length < 3 || busy) return;
    setBusy(true);
    try {
      await request(`/api/followups/${cancelFor.id}`, json("PATCH", { status: "cancelled", cancelReason: cancelReason.trim() }));
      setCancelFor(null); setCancelReason("");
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

  const clearFilters = () => {
    setMethodFilter(""); setStatusFilter(""); setOwnerFilter(""); setPriorityFilter(""); setSort("due"); setLeadSearch(""); setDueFrom(""); setDueTo(""); setPage(1);
  };
  const leads: Lead[] = leadsRes.data?.data ?? [];
  const counts = listRes.data?.counts;
  const activeUsers = team.filter((u) => u.status === "active");
  const methodText = (value: string | null | undefined) => value ? (methodLabels[value] || value) : "نامشخص";
  const filtersActive = Boolean(methodFilter || statusFilter || ownerFilter || priorityFilter || sort !== "due" || leadSearch.trim() || dueFrom || dueTo);
  const searchTooShort = leadSearch.trim().length === 1;

  return <section className="panel s4-panel" aria-label="کارتابل ساختاری پیگیری‌ها">
    <PanelHead title="کارتابل پیشرفته پیگیری‌ها" subtitle={`منطقه زمانی: ${listRes.data?.timezone ?? "Asia/Tehran"} · امروز شمسی: ${listRes.data?.todayJalali ? formatJalaliDate(listRes.data.todayJalali) : "—"}`} icon={<CalendarClock size={19}/>}
      action={<Button size="small" onClick={() => setBump((n) => n + 1)}><RefreshCw size={14}/> تازه‌سازی</Button>}/>

    <div className="s4-tabs" role="tablist" aria-label="نمای کارتابل">
      {([
        ["mine", "پیگیری‌های من"],
        ["today", `امروز (${faNumber(counts?.today ?? 0)})`],
        ["overdue", `معوق (${faNumber(counts?.overdue ?? 0)})`],
        ["upcoming", `آینده (${faNumber(counts?.upcoming ?? 0)})`],
        ...(session.rights.assign ? [["team", "نمای مدیریتی تیم"] as const] : []),
      ] as const).map(([key, label]) => <button type="button" key={key} role="tab" aria-selected={bucket === key} className={`s4-tab${bucket === key ? " is-active" : ""}`} onClick={() => { setBucket(key); setPage(1); }}>{label}</button>)}
    </div>

    <div className="s4-grid-2">
      <div className="s4-card-soft">
        <h4><Plus size={16}/> ثبت پیگیری جدید</h4>
        <form className="s4-form" onSubmit={create}>
          <label className="field">جست‌وجوی پرونده<input className="input" type="search" value={leadLookup} onChange={(e) => { setLeadLookup(e.target.value); setLeadId(""); }} placeholder="نام، شماره، شرکت یا کد رهگیری"/></label>
          <label className="field">پرونده مرتبط<select className="input" value={leadId} onChange={(e) => setLeadId(e.target.value)} required><option value="">انتخاب پرونده…</option>{leads.map((l) => <option key={l.id} value={l.id}>{l.fullName} {l.trackingCode ? `(${l.trackingCode})` : ""}</option>)}</select></label>
          {leadsRes.error && <Failure message={leadsRes.error} retry={leadsRes.reload}/>}
          {!leadsRes.error && leadsRes.data && leads.length === 0 && <p>پرونده‌ای برای عبارت جست‌وجو پیدا نشد.</p>}
          <label className="field">عنوان پیگیری<input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="مثلاً تماس پیگیری پیش‌فاکتور"/></label>
          <div className="s4-grid">
            <label className="field">نوع<select className="input" value={followupType} onChange={(e) => setFollowupType(e.target.value)}>{Object.entries(typeLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="field">روش برنامه‌ریزی<select className="input" value={contactMethod} onChange={(e) => setContactMethod(e.target.value)} required><option value="phone">تلفنی</option><option value="in_person">حضوری</option></select></label>
          </div>
          <div className="s4-grid">
            <label className="field">اولویت<select className="input" value={priority} onChange={(e) => setPriority(e.target.value)}>{["فوری", "بالا", "متوسط", "پایین"].map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
            <label className="field">سررسید شمسی<JalaliPicker value={dueDate} onChange={setDueDate} disabled={busy}/></label>
          </div>
          {session.rights.assign && <label className="field">مسئول پیگیری<select className="input" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>{activeUsers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>}
          <label className="field">توضیحات<input className="input" value={description} onChange={(e) => setDescription(e.target.value)}/></label>
          <Button type="submit" kind="primary" disabled={busy || !leadId || !dueDate}>ثبت پیگیری</Button>
        </form>
      </div>

      <div className="s4-card">
        <div className="s4-row-between"><h4>فهرست پیگیری‌ها ({faNumber(listRes.data?.pagination.total ?? 0)})</h4>{filtersActive && <Button size="small" kind="quiet" onClick={clearFilters}>پاک کردن فیلترها</Button>}</div>
        <div className="s4-filter-grid" aria-label="فیلترهای پیگیری">
          <label className="field">جست‌وجوی پرونده<input className="input" value={leadSearch} onChange={(e) => { setLeadSearch(e.target.value); setPage(1); }} placeholder="نام، شرکت، موبایل یا کد رهگیری"/>{searchTooShort && <small className="s4-muted" role="status">برای جست‌وجو حداقل ۲ نویسه وارد کنید.</small>}</label>
          <label className="field">روش<select className="input" value={methodFilter} onChange={(e) => { setMethodFilter(e.target.value); setPage(1); }}><option value="">همه روش‌ها</option><option value="phone">تلفنی</option><option value="in_person">حضوری</option><option value="unknown">نامشخص</option></select></label>
          <label className="field">وضعیت<select className="input" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}><option value="">همه وضعیت‌ها</option><option value="scheduled">برنامه‌ریزی‌شده</option><option value="overdue">معوق</option><option value="done">انجام‌شده</option><option value="cancelled">لغوشده</option></select></label>
          <label className="field">مسئول<select className="input" value={ownerFilter} onChange={(e) => { setOwnerFilter(e.target.value); setPage(1); }}><option value="">همه مسئولان مجاز</option>{activeUsers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
          <label className="field">اولویت<select className="input" value={priorityFilter} onChange={(e) => { setPriorityFilter(e.target.value); setPage(1); }}><option value="">همه اولویت‌ها</option>{["فوری", "بالا", "متوسط", "پایین"].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
          <label className="field">ترتیب نمایش<select className="input" value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }}><option value="due">سررسید</option><option value="priority">اولویت</option><option value="newest">جدیدترین</option><option value="status">وضعیت</option></select></label>
          <label className="field">از سررسید<JalaliPicker value={dueFrom} onChange={(value) => { setDueFrom(value); setPage(1); }} disabled={busy}/></label>
          <label className="field">تا سررسید<JalaliPicker value={dueTo} onChange={(value) => { setDueTo(value); setPage(1); }} disabled={busy}/></label>
        </div>
        {listRes.loading && <Loading label="دریافت پیگیری‌ها…"/>}
        {listRes.error && <Failure message={listRes.error} retry={listRes.reload}/>}
        {listRes.data?.data.length ? <ul className="s4-list">{listRes.data.data.map((row) => {
          const [stLabel, stCls] = statusMeta[row.effectiveStatus] ?? [row.status, "s4-badge-scheduled"];
          return <li className="s4-item" key={row.id}>
            <div className="s4-row-between">
              <span><strong>{row.title}</strong> · <Badge tone="slate">{typeLabels[row.followupType] ?? row.followupType}</Badge> · <span className={stCls}>{stLabel}</span></span>
              <button type="button" className="text-btn" onClick={() => openLead(row.leadId)}>{row.leadName}</button>
            </div>
            <p className="s4-muted">سررسید: <strong>{formatJalaliDate(row.dueDate)}</strong> · روش برنامه‌ریزی: <strong>{methodText(row.contactMethod)}</strong>{row.status === "done" ? ` · روش انجام: ${methodText(row.resultMethod)}` : row.resultMethod ? ` · روش انجام: ${methodText(row.resultMethod)}` : ""} · اولویت: {row.priority} · مسئول: {row.ownerName || "بدون مسئول"}{row.outcome ? ` · نتیجه: ${row.outcome}` : ""}{row.cancelReason ? ` · علت لغو: ${row.cancelReason}` : ""}</p>
            <div className="s4-row">
              {row.status === "scheduled" && <><Button size="small" kind="primary" disabled={busy} onClick={() => openComplete(row)}><CheckCircle2 size={14}/> ثبت نتیجه</Button><Button size="small" disabled={busy} onClick={() => { setCancelFor(row); setCancelReason(""); }}><XCircle size={14}/> لغو</Button></>}
              {row.status === "scheduled" && session.rights.assign && activeUsers.length > 1 && <select className="input" style={{ maxWidth: 165, minHeight: 32, fontSize: 12 }} aria-label="انتقال پیگیری" value="" onChange={(e) => void reassign(row, e.target.value)}><option value="">انتقال مسئول…</option>{activeUsers.filter((u) => u.id !== row.ownerId).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>}
              <Button size="small" kind="quiet" onClick={() => setHistoryFor(historyFor === row.id ? null : row.id)}><History size={14}/> تاریخچه</Button>
            </div>
            {historyFor === row.id && histRes.data && <ul className="s4-list" style={{ marginTop: 6 }}>{histRes.data.data.map((h) => <li className="s4-muted" key={h.id}><UserCheck size={12} style={{ display: "inline", marginInlineEnd: 4 }}/>{h.eventType} توسط {h.actorName || "سامانه"}{h.toOwnerName ? ` ← ${h.toOwnerName}` : ""}{h.toContactMethod ? ` · روش ${methodText(h.toContactMethod)}` : ""}{h.toStatus === "done" ? ` · انجام ${methodText(h.toResultMethod)}` : h.toResultMethod ? ` · انجام ${methodText(h.toResultMethod)}` : ""}{h.reason ? ` (${h.reason})` : ""}</li>)}</ul>}
          </li>;
        })}</ul> : !listRes.loading && !listRes.error && <Empty title={filtersActive ? "پیگیری‌ای با این فیلترها پیدا نشد" : "پیگیری‌ای در این کارتابل ثبت نشده است"}/>}
        {listRes.data?.pagination && <Pager {...listRes.data.pagination} onPage={setPage}/>}
      </div>
    </div>

    {completing && <Modal title="ثبت نتیجه پیگیری" subtitle={completing.title} icon={completing.contactMethod === "in_person" ? <MapPin size={19}/> : <Phone size={19}/>} onClose={() => { if (!busy) setCompleting(null); }} busy={busy} footer={<><Button onClick={() => setCompleting(null)} disabled={busy}>انصراف</Button><Button type="submit" form="complete-followup-form" kind="primary" disabled={busy || outcome.trim().length < 2}>{busy ? "در حال ثبت…" : "ثبت نتیجه"}</Button></>}>
      <form id="complete-followup-form" className="s4-form" onSubmit={complete}>
        <label className="field">روش واقعی انجام<select className="input" value={resultMethod} onChange={(e) => setResultMethod(e.target.value)} required><option value="phone">تلفنی</option><option value="in_person">حضوری</option></select></label>
        <label className="field">نتیجه<input className="input" value={outcome} onChange={(e) => setOutcome(e.target.value)} minLength={2} maxLength={2000} required autoFocus/></label>
        <label className="field">موعد پیگیری بعدی (اختیاری)<JalaliPicker value={nextDue} onChange={setNextDue} disabled={busy}/></label>
      </form>
    </Modal>}

    {cancelFor && <Modal title="لغو پیگیری" subtitle={cancelFor.title} icon={<XCircle size={19}/>} onClose={() => { if (!busy) setCancelFor(null); }} busy={busy} footer={<><Button onClick={() => setCancelFor(null)} disabled={busy}>انصراف</Button><Button type="submit" form="cancel-followup-form" kind="danger" disabled={busy || cancelReason.trim().length < 3}>{busy ? "در حال ثبت…" : "ثبت لغو"}</Button></>}>
      <form id="cancel-followup-form" className="s4-form" onSubmit={cancel}><label className="field">علت لغو<textarea className="input" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} minLength={3} maxLength={1000} required autoFocus/></label></form>
    </Modal>}
  </section>;
}

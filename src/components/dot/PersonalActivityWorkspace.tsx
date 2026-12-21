"use client";

import { ClipboardList, FileText, PhoneCall, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Badge, Button, Empty, Failure, Loading, PanelHead, json, reason, request, useRemote, type OnToast } from "@/components/dot/ui";
import JalaliPicker from "@/components/dot/JalaliPicker";
import { faNumber } from "@/lib/jalali";
import { tehranToday } from "@/lib/reports";
import type { Lead, ListResult, Session, User } from "@/types/crm";
import "./Stage4Panels.css";

const phpMode = process.env.NEXT_PUBLIC_PHP === "1";

const activityTypeLabels: Record<string, string> = {
  call: "تماس تلفنی", message: "پیام / واتساپ", meeting: "جلسه", note: "یادداشت", followup: "پیگیری", negotiation: "نتیجه مذاکره", other: "سایر",
};

type ActivityRow = { id: string; leadId: string; leadName: string; trackingCode: string | null; actorName: string | null; assigneeName: string | null; teamName: string | null; activityType: string; outcome: string | null; status: string; title: string; notes: string | null; nextFollowupDate: string | null; occurredAt: string; createdAt: string; editHistory: unknown[] };
type DailyResponse = { range: { from: string; to: string; timezone: string }; submittedReports: { id: string; userName: string; teamName: string | null; reportDate: string; summary: string; highlights: string | null; blockers: string | null }[]; computedActivityStats: { totalActivities: number; legacyCallReports: number; byType: { activityType: string; count: number }[]; byOutcome: { outcome: string; count: number }[] }; distinctionNote: string };

export function PersonalActivityWorkspace({ session, team, toast, openLead }: { session: Session; team: User[]; toast?: OnToast; openLead?: (id: string) => void }) {
  const [bump, setBump] = useState(0);
  const [busy, setBusy] = useState(false);
  const [selectedUser, setSelectedUser] = useState("");

  const [leadId, setLeadId] = useState("");
  const [activityType, setActivityType] = useState("call");
  const [title, setTitle] = useState("");
  const [outcome, setOutcome] = useState("");
  const [notes, setNotes] = useState("");
  const [nextDate, setNextDate] = useState("");

  const [reportDate, setReportDate] = useState(() => tehranToday());
  const [summary, setSummary] = useState("");
  const [highlights, setHighlights] = useState("");
  const [blockers, setBlockers] = useState("");

  const leadsRes = useRemote<ListResult>(phpMode ? "/api/leads?limit=50" : null, bump);
  const activitiesRes = useRemote<{ data: ActivityRow[] }>(phpMode ? `/api/activities?limit=25${selectedUser ? `&userId=${selectedUser}` : ""}` : null, bump);
  const dailyRes = useRemote<DailyResponse>(phpMode ? `/api/daily-reports${selectedUser ? `?userId=${selectedUser}` : ""}` : null, bump);

  if (!phpMode) {
    return <section className="panel s4-panel">
      <PanelHead title="ثبت فعالیت فردی و گزارش روزانه کارشناس" subtitle="تفکیک «گزارش ثبت‌شده توسط شخص» از «آمار محاسبه‌شده از فعالیت‌ها»" icon={<ClipboardList size={19}/>}/>
      <div className="s4-notice">این کارتابل به مسیرهای واقعی <code>/api/activities</code> و <code>/api/daily-reports</code> در <code>php-backend</code> (مهاجرت ۰۰۶) متصل است. برای جلوگیری از نمایش آمار ساختگی، تنها در حالت بک‌اند PHP فعال می‌شود.</div>
    </section>;
  }

  const submitActivity = async (event: FormEvent) => {
    event.preventDefault();
    if (!leadId || !title.trim() || busy) return;
    setBusy(true);
    try {
      await request("/api/activities", json("POST", { leadId, activityType, title: title.trim(), outcome: outcome.trim(), notes: notes.trim(), nextFollowupDate: nextDate || null, syncLeadNextDate: !!nextDate }));
      setTitle(""); setOutcome(""); setNotes(""); setNextDate("");
      setBump((n) => n + 1);
      toast?.("فعالیت با اتصال به پرونده لید ثبت شد.");
    } catch (err) { toast?.(reason(err), "error"); }
    finally { setBusy(false); }
  };

  const submitDaily = async (event: FormEvent) => {
    event.preventDefault();
    if (summary.trim().length < 5 || busy) return;
    setBusy(true);
    try {
      await request("/api/daily-reports", json("POST", { reportDate, summary: summary.trim(), highlights: highlights.trim(), blockers: blockers.trim() }));
      setSummary(""); setHighlights(""); setBlockers("");
      setBump((n) => n + 1);
      toast?.("گزارش روزانه شخصی ثبت شد.");
    } catch (err) { toast?.(reason(err), "error"); }
    finally { setBusy(false); }
  };

  const leads: Lead[] = leadsRes.data?.data ?? [];

  return <section className="panel s4-panel" aria-label="ثبت فعالیت فردی و گزارش روزانه">
    <PanelHead title="کارتابل فعالیت فردی و گزارش روزانه" subtitle="هر فعالیت مستقیماً به پرونده لید متصل است و بدون ثبت دوباره در پرونده و گزارش دیده می‌شود." icon={<ClipboardList size={19}/>}
      action={session.rights.reports && team.length ? <select className="input" style={{ maxWidth: 220, minHeight: 36 }} aria-label="فیلتر کاربر" value={selectedUser} onChange={(e) => setSelectedUser(e.target.value)}><option value="">همه کاربران در محدوده مجاز</option>{team.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select> : undefined}/>

    <div className="s4-grid-2">
      <div className="s4-card-soft">
        <h4><PhoneCall size={16}/> ثبت فعالیت روی پرونده</h4>
        <form className="s4-form" onSubmit={submitActivity}>
          <label className="field">پرونده لید<select className="input" value={leadId} onChange={(e) => setLeadId(e.target.value)} required><option value="">انتخاب پرونده…</option>{leads.map((l) => <option key={l.id} value={l.id}>{l.fullName} {l.trackingCode ? `(${l.trackingCode})` : ""}</option>)}</select></label>
          <div className="s4-grid">
            <label className="field">نوع فعالیت<select className="input" value={activityType} onChange={(e) => setActivityType(e.target.value)}>{Object.entries(activityTypeLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="field">نتیجه<input className="input" value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="مثلاً جلسه هماهنگ شد"/></label>
          </div>
          <label className="field">عنوان فعالیت<input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="شرح کوتاه اقدام انجام‌شده"/></label>
          <label className="field">تاریخ پیگیری بعدی (شمسی، اختیاری)<JalaliPicker value={nextDate} onChange={setNextDate} disabled={busy}/></label>
          <label className="field">توضیحات<textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)}/></label>
          <Button type="submit" kind="primary" disabled={busy || !leadId}><Plus size={15}/> ثبت فعالیت</Button>
        </form>
      </div>

      <div className="s4-card-soft">
        <h4><FileText size={16}/> ثبت گزارش روزانه شخصی</h4>
        <p className="s4-muted">این متن «گزارش ثبت‌شده توسط شخص» است و به‌صورت شفاف از «آمار محاسبه‌شده از فعالیت‌ها» جدا نگهداری می‌شود.</p>
        <form className="s4-form" onSubmit={submitDaily}>
          <label className="field">تاریخ گزارش (میلادی، تهران)<input className="input" type="date" dir="ltr" value={reportDate} onChange={(e) => setReportDate(e.target.value)} required/></label>
          <label className="field">خلاصه اقدامات روز<textarea className="input" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} required placeholder="خلاصه تماس‌ها، مذاکرات و خروجی امروز…"/></label>
          <div className="s4-grid">
            <label className="field">نکات کلیدی<input className="input" value={highlights} onChange={(e) => setHighlights(e.target.value)}/></label>
            <label className="field">موانع / پیگیری نیازمند مدیر<input className="input" value={blockers} onChange={(e) => setBlockers(e.target.value)}/></label>
          </div>
          <Button type="submit" kind="primary" disabled={busy}>ثبت / به‌روزرسانی گزارش روزانه</Button>
        </form>
      </div>
    </div>

    {dailyRes.data && <div className="s4-grid-2">
      <div className="s4-card">
        <h4>آمار محاسبه‌شده از فعالیت‌ها ({dailyRes.data.range.from} تا {dailyRes.data.range.to})</h4>
        <div className="s4-kpi-grid">
          <div className="s4-kpi"><span>کل فعالیت‌های ثبت‌شده</span><strong>{faNumber(dailyRes.data.computedActivityStats.totalActivities)}</strong></div>
          <div className="s4-kpi"><span>گزارش‌های تماس پرونده</span><strong>{faNumber(dailyRes.data.computedActivityStats.legacyCallReports)}</strong></div>
          <div className="s4-kpi"><span>گزارش روزانه نوشته‌شده</span><strong>{faNumber(dailyRes.data.submittedReports.length)}</strong></div>
        </div>
        <p className="s4-muted">{dailyRes.data.distinctionNote}</p>
      </div>
      <div className="s4-card">
        <h4>گزارش‌های روزانه ثبت‌شده توسط افراد</h4>
        {dailyRes.data.submittedReports.length ? <ul className="s4-list">{dailyRes.data.submittedReports.map((r) => <li className="s4-item" key={r.id}>
          <div className="s4-row-between"><strong>{r.userName}</strong><Badge tone="slate">{r.reportDate}</Badge></div>
          <p style={{ margin: 0 }}>{r.summary}</p>
          {(r.highlights || r.blockers) && <p className="s4-muted">{r.highlights ? `نکته: ${r.highlights}` : ""} {r.blockers ? `· مانع: ${r.blockers}` : ""}</p>}
        </li>)}</ul> : <Empty title="گزارش روزانه‌ای در این بازه ثبت نشده است"/>}
      </div>
    </div>}

    <div className="s4-card">
      <h4>فهرست آخرین فعالیت‌های مجاز</h4>
      {activitiesRes.loading && <Loading label="دریافت فعالیت‌ها…"/>}
      {activitiesRes.error && <Failure message={activitiesRes.error} retry={activitiesRes.reload}/>}
      {activitiesRes.data?.data.length ? <ul className="s4-list">{activitiesRes.data.data.map((a) => <li className="s4-item" key={a.id}>
        <div className="s4-row-between">
          <span><strong>{a.title}</strong> · <Badge tone="violet">{activityTypeLabels[a.activityType] ?? a.activityType}</Badge>{a.outcome ? ` · ${a.outcome}` : ""}</span>
          {openLead ? <button type="button" className="text-btn" onClick={() => openLead(a.leadId)}>{a.leadName}</button> : <span>{a.leadName}</span>}
        </div>
        <p className="s4-muted">ثبت‌کننده: {a.actorName || "—"} · مسئول: {a.assigneeName || "—"} · زمان انجام: {a.occurredAt.replace("T", " ").replace("Z", "")}{a.editHistory.length ? ` · ${faNumber(a.editHistory.length)} ویرایش` : ""}</p>
      </li>)}</ul> : !activitiesRes.loading && <Empty title="فعالیتی ثبت نشده است"/>}
    </div>
  </section>;
}

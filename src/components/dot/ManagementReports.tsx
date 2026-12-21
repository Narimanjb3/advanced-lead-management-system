"use client";

import { AlertTriangle, BarChart3, Download, FileSpreadsheet } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Empty, Failure, Loading, PanelHead, saveBlob, useRemote } from "@/components/dot/ui";
import { faNumber } from "@/lib/jalali";
import { tehranToday } from "@/lib/reports";
import { detailedReportToCsv, detailedReportWorkbookBlob, type DetailedReport } from "@/lib/stage4-excel";
import { roleLabel, type Session, type User } from "@/types/crm";
import "./Stage4Panels.css";

const phpMode = process.env.NEXT_PUBLIC_PHP === "1";
const pct = (v: number | null) => (v === null ? "—" : `${faNumber(Math.round(v * 1000) / 10)}٪`);

export function ManagementReports({ session, team, openLead }: { session: Session; team: User[]; openLead: (id: string) => void }) {
  const canMgmt = session.rights.reports;
  const [mode, setMode] = useState<"management" | "personal">(canMgmt ? "management" : "personal");
  const [from, setFrom] = useState(() => new Date(Date.parse(`${tehranToday()}T00:00:00Z`) - 29 * 86_400_000).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => tehranToday());
  const [userId, setUserId] = useState("all");
  const [status, setStatus] = useState("all");
  const [activityType, setActivityType] = useState("all");

  const qs = new URLSearchParams({ from, to, status, activityType, ...(mode === "management" && userId !== "all" ? { userId } : {}) }).toString();
  const endpoint = mode === "management" && canMgmt ? `/api/reports/management?${qs}` : `/api/reports/personal?${qs}`;
  const res = useRemote<DetailedReport>(phpMode ? endpoint : null, 0, 200);
  const report = res.data;

  if (!phpMode) {
    return <section className="panel s4-panel">
      <PanelHead title="گزارش‌های دقیق فردی و مدیریتی (تیم، فعالیت و پیگیری)" subtitle="محاسبه از داده واقعی با تعریف فرمول، مخرج و شاخص کیفیت داده" icon={<BarChart3 size={19}/>}/>
      <div className="s4-notice">این بخش به مسیرهای <code>/api/reports/personal</code> و <code>/api/reports/management</code> در بک‌اند PHP (مهاجرت ۰۰۶) متصل است. در حالت توسعه Next.js بدون اتصال به MariaDB، آمار ساختگی تولید نمی‌شود.</div>
    </section>;
  }

  const downloadCsv = () => { if (report) saveBlob(new Blob([detailedReportToCsv(report)], { type: "text/csv;charset=utf-8" }), `crm-${report.mode}-report-${report.range.from}.csv`); };
  const downloadXlsx = () => { if (report) saveBlob(detailedReportWorkbookBlob(report), `crm-${report.mode}-report-${report.range.from}.xlsx`); };

  return <section className="panel s4-panel" aria-label="گزارش‌های تفصیلی فردی و مدیریتی">
    <PanelHead title={mode === "personal" ? "گزارش دقیق فردی" : "گزارش مدیریتی افراد، تیم‌ها و پیگیری‌ها"} subtitle="تفکیک زمان ایجاد پرونده، زمان انجام فعالیت و زمان ثبت؛ بدون تولید عدد ساختگی در صورت کمبود داده" icon={<BarChart3 size={19}/>}
      action={<div className="s4-row">
        {canMgmt && <><Button size="small" kind={mode === "management" ? "primary" : "secondary"} onClick={() => setMode("management")}>نمای مدیریتی</Button><Button size="small" kind={mode === "personal" ? "primary" : "secondary"} onClick={() => setMode("personal")}>نمای فردی من</Button></>}
        <Button size="small" disabled={!report} onClick={downloadCsv}><Download size={15}/> CSV</Button>
        <Button size="small" kind="soft" disabled={!report} onClick={downloadXlsx}><FileSpreadsheet size={15}/> Excel</Button>
      </div>}/>

    <div className="s4-grid">
      <label className="field">از تاریخ (میلادی، تهران)<input className="input" type="date" dir="ltr" value={from} max={to} onChange={(e) => setFrom(e.target.value)}/></label>
      <label className="field">تا تاریخ (میلادی، تهران)<input className="input" type="date" dir="ltr" value={to} min={from} onChange={(e) => setTo(e.target.value)}/></label>
      <label className="field">وضعیت پرونده<select className="input" value={status} onChange={(e) => setStatus(e.target.value)}><option value="all">همه</option><option value="active">فعال</option><option value="won">تبدیل‌شده</option><option value="lost">ازدست‌رفته</option></select></label>
      <label className="field">نوع فعالیت<select className="input" value={activityType} onChange={(e) => setActivityType(e.target.value)}><option value="all">همه فعالیت‌ها</option><option value="call">تماس</option><option value="message">پیام</option><option value="meeting">جلسه</option><option value="note">یادداشت</option><option value="followup">پیگیری</option><option value="negotiation">مذاکره</option></select></label>
      {mode === "management" && canMgmt && <label className="field">کارشناس<select className="input" value={userId} onChange={(e) => setUserId(e.target.value)}><option value="all">همه در محدوده مجاز</option>{team.map((u) => <option key={u.id} value={u.id}>{u.name} ({roleLabel(u.role)})</option>)}</select></label>}
    </div>

    {res.loading && !report && <Loading label="در حال محاسبه شاخص‌های واقعی…"/>}
    {res.error && <Failure message={res.error} retry={res.reload}/>}
    {report && report.empty && <Empty title="داده‌ای برای این فیلترها وجود ندارد" text="هیچ پرونده، فعالیت یا پیگیری‌ای در بازه انتخابی در محدوده دسترسی شما ثبت نشده است."/>}
    {report && !report.empty && <>
      <div className="s4-kpi-grid">
        <div className="s4-kpi"><span>کل لیدهای بازه</span><strong>{faNumber(report.leads.total)}</strong><small>تخصیص‌یافته: {faNumber(report.leads.assigned)}</small></div>
        <div className="s4-kpi"><span>تبدیل‌شده / ازدست‌رفته</span><strong>{faNumber(report.leads.converted)} / {faNumber(report.leads.lost)}</strong><small>نرخ تبدیل: {pct(report.leads.conversionRate)}</small></div>
        <div className="s4-kpi"><span>میانگین اولین پیگیری</span><strong>{report.avgFirstFollowup.valueHours === null ? "—" : `${faNumber(report.avgFirstFollowup.valueHours)} ساعت`}</strong><small>{report.avgFirstFollowup.reason ?? `نمونه معتبر: ${faNumber(report.avgFirstFollowup.sampleSize)}`}</small></div>
        <div className="s4-kpi"><span>فعالیت‌های واقعی (محاسبه‌شده)</span><strong>{faNumber(report.activities.computedTotal)}</strong><small>گزارش روزانه ثبت‌شده: {faNumber(report.activities.submittedDailyReports)}</small></div>
        <div className="s4-kpi"><span>پیگیری‌ها (انجام / معوق)</span><strong>{faNumber(report.followups.done)} / {faNumber(report.followups.overdue)}</strong><small>برنامه‌ریزی: {faNumber(report.followups.scheduled)} · لغو: {faNumber(report.followups.cancelled)}</small></div>
      </div>

      {(report.dataQuality.unassignedLeads > 0 || report.dataQuality.leadsWithoutFollowup > 0 || report.dataQuality.missingSourceLeads > 0) && <div className="s4-warn">
        <AlertTriangle size={14} style={{ display: "inline", marginInlineEnd: 6 }}/>
        کیفیت داده: {faNumber(report.dataQuality.unassignedLeads)} پرونده بدون مسئول · {faNumber(report.dataQuality.leadsWithoutFollowup)} پرونده بدون پیگیری پس از ایجاد · {faNumber(report.dataQuality.missingSourceLeads)} پرونده بدون منبع جذب.
      </div>}

      {report.teams.length > 0 && <div className="s4-card">
        <h4>عملکرد تیم‌ها</h4>
        <div className="table-scroll"><table className="report-table"><thead><tr><th>تیم</th><th>واحد</th><th>مدیر</th><th>لیدها</th><th>تبدیل</th><th>فعالیت‌ها</th><th>پیگیری انجام‌شده</th><th>معوق</th><th>نرخ تبدیل</th></tr></thead>
          <tbody>{report.teams.map((t) => <tr key={t.teamId}><td>{t.name}</td><td>{t.unitName || "—"}</td><td>{t.managerName || "—"}</td><td>{faNumber(t.leads)}</td><td>{faNumber(t.converted)}</td><td>{faNumber(t.activities)}</td><td>{faNumber(t.followupsDone)}</td><td>{faNumber(t.followupsOverdue)}</td><td>{pct(t.conversionRate)}</td></tr>)}</tbody></table></div>
      </div>}

      {report.people.length > 0 && <div className="s4-card">
        <h4>عملکرد کارشناسان (در محدوده دسترسی «{report.actorScope}»)</h4>
        <div className="table-scroll"><table className="report-table"><thead><tr><th>کارشناس</th><th>نقش</th><th>تیم</th><th>لیدها</th><th>تبدیل</th><th>فعالیت‌ها</th><th>گزارش روزانه</th><th>پیگیری انجام/معوق</th><th>نرخ تبدیل</th></tr></thead>
          <tbody>{report.people.map((p) => <tr key={p.userId}><td>{p.name}</td><td>{roleLabel(p.role)}</td><td>{p.teamName || "—"}</td><td>{faNumber(p.leads)}</td><td>{faNumber(p.converted)}</td><td>{faNumber(p.activitiesCount)}</td><td>{faNumber(p.submittedDailyReports)}</td><td>{faNumber(p.followups.done)} / {faNumber(p.followups.overdue)}</td><td>{pct(p.conversionRate)}</td></tr>)}</tbody></table></div>
      </div>}

      {report.drilldownLeads.length > 0 && <details className="report-definitions"><summary>مشاهده جزئیات پرونده‌های پشت اعداد ({faNumber(report.drilldownLeads.length)} نمونه مجاز)</summary>
        <ul className="s4-list" style={{ marginTop: 10 }}>{report.drilldownLeads.map((l) => <li className="s4-item" key={l.id}>
          <div className="s4-row-between"><button type="button" className="text-btn" onClick={() => openLead(l.id)}>{l.fullName}</button><Badge tone="slate">{l.status}</Badge></div>
          <p className="s4-muted">مسئول: {l.assigneeName || "بدون مسئول"} · منبع: {l.leadSource || "نامشخص"} · ایجاد: {l.createdAt.slice(0, 10)}</p>
        </li>)}</ul>
      </details>}

      <details className="report-definitions"><summary>فرمول شاخص‌ها، مخرج و تفکیک زمان‌ها</summary>
        <dl>
          {Object.entries(report.formulas).map(([k, f]) => <div key={k}><dt>{k}</dt><dd>{f.formula} · واحد: {f.unit} · مخرج فعلی: {faNumber(f.denominator)} · در صورت صفر: {f.whenZero}</dd></div>)}
          {Object.entries(report.timeSemantics).map(([k, text]) => <div key={`t-${k}`}><dt>زمان ({k})</dt><dd>{text}</dd></div>)}
        </dl>
      </details>
    </>}
  </section>;
}

"use client";

import { BarChart3, Download, FileSpreadsheet, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button, Empty, Failure, Loading, PanelHead, saveBlob, useRemote } from "@/components/dot/ui";
import { faNumber, formatJalaliDate } from "@/lib/jalali";
import { parseReportFilters, reportQuery, reportToCsv, REPORT_MAX_DAYS, tehranToday, type ReportData, type ReportStatus } from "@/lib/reports";
import { reportWorkbookBlob } from "@/lib/report-xlsx";
import { roles, stageLabel, type User } from "@/types/crm";
import "./ReportsPanel.css";

const percent = (value: number | null) => (value === null ? "—" : `${faNumber(Math.round(value * 100))}٪`);
const statusOptions: [ReportStatus, string][] = [["all", "همه (غیربایگانی)"], ["active", "فعال"], ["won", "عقد قرارداد"], ["lost", "از دست رفته"]];

export function ReportsPanel({ team }: { team: User[] }) {
  const [from, setFrom] = useState(() => {
    const today = tehranToday();
    return new Date(Date.parse(`${today}T00:00:00Z`) - 29 * 86_400_000).toISOString().slice(0, 10);
  });
  const [to, setTo] = useState(() => tehranToday());
  const [assignedTo, setAssignedTo] = useState("all");
  const [status, setStatus] = useState<ReportStatus>("all");
  const [clientError, setClientError] = useState("");
  const [exporting, setExporting] = useState(false);
  let url: string | null = null;
  let validation = "";
  try {
    const filters = parseReportFilters(new URLSearchParams({ from, to, assignedTo, status }));
    url = `/api/reports?${reportQuery(filters)}`;
  } catch (err) {
    validation = err instanceof Error ? err.message : "فیلترهای گزارش نامعتبر است.";
  }
  const report = useRemote<ReportData>(validation ? null : url, 0, 200);
  const data = report.data;
  const shownError = validation || clientError || report.error;
  const quick = (days: number) => {
    const end = tehranToday();
    setTo(end);
    setFrom(new Date(Date.parse(`${end}T00:00:00Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10));
  };
  const reset = () => { setAssignedTo("all"); setStatus("all"); quick(30); setClientError(""); };
  const exportCsv = () => {
    if (!data) return;
    setExporting(true);
    try {
      saveBlob(new Blob([reportToCsv(data)], { type: "text/csv;charset=utf-8" }), `dot-crm-report-${data.range.from}-${data.range.to}.csv`);
    } catch {
      setClientError("خروجی گرفتن از گزارش انجام نشد.");
    } finally {
      setExporting(false);
    }
  };
  const exportXlsx = () => {
    if (!data) return;
    setExporting(true);
    try {
      saveBlob(reportWorkbookBlob(data), `dot-crm-report-${data.range.from}-${data.range.to}.xlsx`);
    } catch {
      setClientError("خروجی Excel گزارش انجام نشد.");
    } finally {
      setExporting(false);
    }
  };
  const maxStage = Math.max(1, ...(data?.funnel.map((item) => item.count) ?? [1]));
  const maxDay = Math.max(1, ...(data?.series.map((item) => item.count) ?? [1]));
  const jalali = (value: string) => formatJalaliDate(new Date(`${value}T12:00:00Z`));

  return <section className="panel report-panel" aria-labelledby="report-title">
    <PanelHead title="گزارش عملکرد فروش" subtitle={`بازه تا ${REPORT_MAX_DAYS} روز؛ تاریخ‌ها در منطقه زمانی تهران محاسبه می‌شوند.`} icon={<BarChart3 size={19}/>}
      action={<div className="excel-studio-actions"><Button size="small" onClick={exportCsv} disabled={!data || exporting || report.loading}><Download size={16}/> CSV</Button><Button size="small" kind="primary" onClick={exportXlsx} disabled={!data || exporting || report.loading}><FileSpreadsheet size={16}/> Excel</Button></div>}/>
    <form className="report-filters" onSubmit={(event) => event.preventDefault()} aria-label="فیلترهای گزارش">
      <label className="field">از تاریخ (میلادی)<input className="input" type="date" dir="ltr" value={from} max={to} onChange={(e) => setFrom(e.target.value)}/><small>{jalali(from)}</small></label>
      <label className="field">تا تاریخ (میلادی)<input className="input" type="date" dir="ltr" value={to} min={from} onChange={(e) => setTo(e.target.value)}/><small>{jalali(to)}</small></label>
      <label className="field">کارشناس<select className="input" value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}><option value="all">همه کارشناسان</option><option value="unassigned">بدون مسئول</option>{team.map((member) => <option key={member.id} value={member.id}>{member.name} ({roles[member.role]})</option>)}</select></label>
      <label className="field">وضعیت پرونده<select className="input" value={status} onChange={(e) => setStatus(e.target.value as ReportStatus)}>{statusOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <div className="report-quick" role="group" aria-label="بازه‌های سریع">
        <Button size="small" onClick={() => quick(7)}>۷ روز</Button>
        <Button size="small" onClick={() => quick(30)}>۳۰ روز</Button>
        <Button size="small" onClick={() => quick(90)}>۹۰ روز</Button>
        <Button size="small" kind="quiet" onClick={reset}><RotateCcw size={14}/> بازنشانی</Button>
      </div>
    </form>
    {shownError && <div className="auth-error" role="alert">{shownError}</div>}
    {!validation && report.loading && !data && <Loading label="در حال محاسبه گزارش…"/>}
    {!validation && report.error && <Failure message={report.error} retry={report.reload}/>}
    {data && data.empty && <Empty title="داده‌ای برای این بازه و فیلترها ثبت نشده است" text="بازه زمانی یا فیلترها را تغییر دهید. مقادیر صفر به معنی نبود داده است، نه خطا."/>}
    {data && !data.empty && <>
      <div className="report-cards">
        {[["پرونده‌های ایجادشده", data.totals.leads], ["فعال", data.totals.active], ["عقد قرارداد", data.totals.won], ["از دست رفته", data.totals.lost], ["گزارش‌های پیگیری", data.totals.reports]].map(([label, value]) => <div className="report-card" key={label as string}><span>{label}</span><strong>{faNumber(value as number)}</strong></div>)}
        <div className="report-card"><span>نرخ عقد</span><strong>{percent(data.totals.closeRate)}</strong></div>
      </div>
      <div className="report-grid">
        <div className="report-block"><h3>قیف مراحل ارتباط</h3><small>مرحله فعلی پرونده‌های ایجادشده در بازه</small>
          <ul className="report-bars">{data.funnel.map((item) => <li key={item.stage ?? "_"}><span>{item.stage ? stageLabel(item.stage) : "ثبت نشده"}</span><i><em style={{ width: `${(item.count * 100) / maxStage}%` }}/></i><b>{faNumber(item.count)}</b></li>)}</ul></div>
        <div className="report-block"><h3>روند گزارش‌های پیگیری</h3><small>تعداد گزارش‌ها در هر روز تهران</small>
          <ul className="report-days">{data.series.map((item) => <li key={item.day} title={`${jalali(item.day)}: ${faNumber(item.count)}`}><i style={{ height: `${Math.max(2, (item.count * 100) / maxDay)}%` }}/></li>)}</ul></div>
        <div className="report-block"><h3>نتیجه تماس‌ها</h3>
          {data.outcomes.length ? <ul className="report-list">{data.outcomes.map((item) => <li key={item.outcome}><span>{item.outcome}</span><b>{faNumber(item.count)}</b></li>)}</ul> : <p className="report-muted">گزارشی در این بازه ثبت نشده است.</p>}</div>
      </div>
      <div className="report-block report-table-wrap"><h3>عملکرد کارشناسان</h3><small>پرونده‌ها بر اساس مسئول فعلی و گزارش‌ها بر اساس ثبت‌کننده شمارش می‌شوند.</small>
        <div className="table-scroll"><table className="report-table"><thead><tr><th scope="col">کارشناس</th><th scope="col">نقش</th><th scope="col">پرونده‌های بازه</th><th scope="col">عقد</th><th scope="col">از دست رفته</th><th scope="col">گزارش‌های ثبت‌شده</th><th scope="col">نرخ عقد</th></tr></thead>
          <tbody>{data.members.map((member) => <tr key={member.userId ?? "none"}><th scope="row">{member.name}</th><td>{member.role ? roles[member.role] : "—"}</td><td>{faNumber(member.leads)}</td><td>{faNumber(member.won)}</td><td>{faNumber(member.lost)}</td><td>{faNumber(member.reports)}</td><td>{percent(member.closeRate)}</td></tr>)}</tbody></table></div></div>
      <details className="report-definitions"><summary>تعریف شاخص‌ها و مبنای محاسبه</summary><dl>{Object.entries(data.definitions).map(([key, text]) => <div key={key}><dt>{key}</dt><dd>{text}</dd></div>)}</dl></details>
    </>}
  </section>;
}

"use client";

import { ArrowLeft, ArrowUpLeft, CalendarCheck, CalendarDays, CalendarClock, CircleCheck, Clock3, ContactRound, FileUp, Plus, Sparkles } from "lucide-react";
import { useId, useState } from "react";
import { faNumber, formatRelativeJalali, formatJalaliDate, fullToday, weekday } from "@/lib/jalali";
import { cleanName, leadTitle, type Dashboard as DashboardData, type Lead, type Session } from "@/types/crm";
import { Avatar, Badge, Button, Empty, Failure, Heading, Loading, PanelHead, Stage } from "./ui";

export function TrendChart({ series, full = false }: { series: DashboardData["series"]; full?: boolean }) {
  const [range, setRange] = useState(full ? 14 : 7);
  const [active, setActive] = useState<number | null>(null);
  const uid = `chart-${useId().replace(/[^\w-]/g, "")}`;
  const data = series.slice(-range);
  if (!data.length) return <section className="panel chart-panel"><PanelHead title="روند پیگیری‌ها" subtitle="تعداد گزارش‌های ثبت‌شده در طول زمان"/><Loading/></section>;
  const total = data.reduce((sum, entry) => sum + entry.count, 0);
  const highest = Math.max(...data.map((entry) => entry.count), 4);
  const rough = highest / 4;
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5, 10].map((n) => Math.ceil(n * unit)).find((n) => n >= rough) || 1);
  const max = step * 4;
  const x = (i: number) => 10 + (i * 560) / Math.max(1, data.length - 1);
  const y = (n: number) => 142 - (n / max) * 125;
  const curve = data.reduce((str, point, i) => {
    const current = y(point.count);
    if (!i) return `M ${x(i)} ${current}`;
    const prev = y(data[i - 1].count), mid = (x(i - 1) + x(i)) / 2;
    return `${str} C ${mid} ${prev}, ${mid} ${current}, ${x(i)} ${current}`;
  }, "");
  const area = `${curve} L ${x(data.length - 1)} 142 L ${x(0)} 142 Z`;
  const tickIndices = range === 7 ? data.map((_, i) => i) : Array.from({ length: 5 }, (_, i) => Math.round(i * (data.length - 1) / 4));
  const hovered = active != null ? data[active] : null;
  return <section className="panel chart-panel">
    <PanelHead title="روند پیگیری‌ها" subtitle="تعداد گزارش‌های ثبت‌شده در طول زمان" action={<label className="range-select"><select aria-label="بازه زمانی نمودار" className="input" value={range} onChange={(e) => { setActive(null); setRange(Number(e.target.value)); }}><option value={7}>۷ روز اخیر</option><option value={14}>۱۴ روز اخیر</option><option value={30}>۳۰ روز اخیر</option></select></label>}/>
    <div className="chart-inner">
      <div className="chart-legend"><span><i/> گزارش‌های پیگیری</span><strong>{faNumber(total)} <small>گزارش در این بازه</small></strong></div>
      <div className="chart-layout" dir="ltr">
        <div className="chart-axis" aria-hidden="true">{[4, 3, 2, 1, 0].map((item) => <span key={item}>{faNumber(item * step)}</span>)}</div>
        <div className="chart-main">
          <div className="chart-canvas" onPointerLeave={() => setActive(null)}>
            <svg viewBox="0 0 580 150" preserveAspectRatio="none" role="img" aria-label={`نمودار ${faNumber(total)} گزارش پیگیری`} className="chart-svg">
              <defs><linearGradient id={uid} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#a78bfa" stopOpacity=".32"/><stop offset="100%" stopColor="#a78bfa" stopOpacity=".025"/></linearGradient></defs>
              {[4, 3, 2, 1, 0].map((item) => <line key={item} x1="0" x2="580" y1={y(item * step)} y2={y(item * step)} className={item ? "chart-grid" : "chart-grid baseline"}/>)}
              <path d={area} fill={`url(#${uid})`}/>
              {active != null && hovered && <line x1={x(active)} y1="12" x2={x(active)} y2="142" className="chart-guide"/>}
              <path d={curve} className="chart-line" fill="none"/>
            </svg>
            {data.map((point, i) => <button type="button" className={`chart-point${range > 7 && !tickIndices.includes(i) && active !== i ? " subtle-point" : ""}`} key={point.day} style={{ left: `${x(i) / 5.8}%`, top: `${y(point.count) / 1.5}%` }} aria-label={`${formatJalaliDate(point.day)}، ${faNumber(point.count)} گزارش`} onFocus={() => setActive(i)} onBlur={() => setActive(null)} onPointerEnter={() => setActive(i)} onClick={() => setActive(active === i ? null : i)} />)}
            {hovered && active != null && <span className="chart-tooltip" dir="rtl" style={{ left: `${Math.min(87, Math.max(13, x(active) / 5.8))}%`, top: `${Math.max(4, y(hovered.count) / 1.5 - 19)}%` }}>{faNumber(hovered.count)} گزارش</span>}
          </div>
          <div className="chart-days" aria-hidden="true">{tickIndices.map((i) => <span key={data[i].day}>{range === 7 ? weekday(data[i].day) : formatJalaliDate(data[i].day).slice(5)}</span>)}</div>
        </div>
      </div>
    </div>
  </section>;
}

export function DateBadge({ lead, today, relative = false }: { lead: Lead; today?: string; relative?: boolean }) {
  const label = formatRelativeJalali(lead.nextActionDate, today);
  const tone = label.status === "today" ? "violet" : label.status === "overdue" ? "orange" : label.status === "upcoming" ? "blue" : "slate";
  return <Badge tone={tone} dot>{label.status === "overdue" && !relative ? "معوق" : label.text}</Badge>;
}

export default function DashboardView({ dashboard, error, retry, session, newLead, leadList, dueList, importData, openLead }: { dashboard: DashboardData | null; error: string; retry: () => void; session: Session | null; newLead: () => void; leadList: (scope?: string) => void; dueList: (queue?: string) => void; importData: () => void; openLead: (id: string) => void }) {
  const s = dashboard?.summary;
  const mods = session?.settings?.config?.modules;
  const brand = session?.settings?.config?.design?.brandName || "SAZA CRM";
  const showWelcome = mods ? mods.welcomeBanner : true;
  const showMetrics = mods ? mods.metrics : true;
  const showTrend = mods ? mods.trendChart : true;
  const showPriority = mods ? mods.priorityQueue : true;
  const showRecent = mods ? mods.recentLeads : true;

  const metrics = [
    { title: "کل پرونده‌ها", value: s?.total, caption: "سرنخ‌های ثبت‌شده", tone: "violet", icon: ContactRound, run: () => leadList() },
    { title: "پیگیری‌های امروز", value: s?.today, caption: "در صف اقدام امروز", tone: "blue", icon: CalendarCheck, run: () => dueList("today") },
    { title: "پیگیری‌های معوق", value: s?.overdue, caption: "گذشته از تاریخ اقدام", tone: "orange", icon: Clock3, run: () => dueList("overdue") },
    { title: "قراردادهای موفق", value: s?.won, caption: Number(s?.total) > 0 && Number.isFinite(Number(s?.won)) ? `${faNumber(Math.round(Number(s?.won) * 100 / Number(s?.total)))}٪ نرخ تبدیل پرونده‌ها` : "پرونده‌های به نتیجه رسیده", tone: "green", icon: CircleCheck, run: () => leadList("won") },
  ];
  return <div className="view-stack dashboard-view">
    <Heading title="داشبورد فروش" subtitle="در یک نگاه از وضعیت سرنخ‌ها و پیگیری‌های تیم باخبر شوید." actions={<><span className="date-chip"><CalendarDays size={17}/>{s ? fullToday(s.todayDate) : "تاریخ امروز"}</span>{session?.rights.create && <Button kind="primary" onClick={newLead}><Plus size={18}/> پرونده جدید</Button>}</>}/>
    {showWelcome && <section className="welcome" aria-label={`خوش‌آمدگویی ${brand}`}><div className="welcome-art" aria-hidden="true"/><div className="welcome-blend" aria-hidden="true"/>
      <div className="welcome-content"><span className="welcome-tag"><Sparkles size={14}/> فضای کاری فروش</span><h2>به <bdi dir="auto">{brand}</bdi> خوش آمدید</h2><p>از اولین تماس تا عقد قرارداد، مسیر هر سرنخ را مدیریت کنید.</p><div className="welcome-actions"><button type="button" className="btn hero-primary" onClick={() => dueList("today")}>مشاهده پیگیری‌ها <ArrowLeft size={16}/></button>{session?.rights.import && <button type="button" className="btn hero-secondary" onClick={importData}><FileUp size={16}/> ورود اکسل</button>}</div></div>
    </section>}
    {error && <Failure message={error} retry={retry}/>}
    {showMetrics && <div className="metrics">{metrics.map((metric) => <button type="button" key={metric.title} className="metric panel" onClick={metric.run}>
      <span className="metric-head"><span>{metric.title}</span><span className={`metric-icon tone-${metric.tone}`}><metric.icon size={20}/></span></span>
      <strong>{metric.value === undefined ? "—" : faNumber(metric.value)}</strong><span className="metric-foot"><span>{metric.caption}</span><ArrowUpLeft size={14}/></span>
    </button>)}</div>}
    {(showTrend || showPriority) && <div className={`overview-grid${showTrend && showPriority ? "" : " single-col"}`}>
      {showTrend && <TrendChart series={dashboard?.series || []}/>}
      {showPriority && <section className="panel priority-panel"><PanelHead title="پیگیری‌های در اولویت" subtitle="اقداماتی که به توجه شما نیاز دارند" action={<span className="priority-icon tone-violet"><CalendarClock size={19}/></span>}/>
        <div className="priority-list">
          {dashboard ? (dashboard.queue.length ? dashboard.queue.slice(0, 3).map((lead, i) => <button type="button" key={lead.id} onClick={() => openLead(lead.id)} className="priority-row">
            <Avatar name={leadTitle(lead)} seed={i}/><span className="priority-text"><strong>{leadTitle(lead)}</strong><small title={lead.nextAction ?? ""}>{lead.nextAction || lead.companyName || "اقدام بعدی مشخص نشده"}</small></span><DateBadge lead={lead} today={s?.todayDate}/>
          </button>) : <Empty title="پیگیری زمان‌دار ندارید" text="موعد اقدام را در پرونده مشخص کنید." icon={<CalendarClock size={21}/>}/>) : <Loading/>}
        </div>
        <button type="button" className="priority-footer" onClick={() => dueList()}>مشاهده همه پیگیری‌ها <ArrowLeft size={16}/></button>
      </section>}
    </div>}
    {showRecent && <section className="panel recent-panel"><PanelHead title="آخرین پرونده‌ها" subtitle="پرونده‌هایی که به‌تازگی ثبت یا تغییر کرده‌اند" action={<Button size="small" onClick={() => leadList()}>همه پرونده‌ها <ArrowLeft size={15}/></Button>}/>
      {dashboard?.recent.length ? <div className="table-scroll"><table className="data-table recent-table"><thead><tr><th>سرنخ</th><th>نام شرکت</th><th>مرحله ارتباط</th><th>مسئول پیگیری</th><th>عملیات</th></tr></thead><tbody>{dashboard.recent.map((item, i) => <tr key={item.id}><td><button type="button" className="name-cell" onClick={() => openLead(item.id)}><Avatar name={leadTitle(item)} seed={i} size="small"/><span><strong>{leadTitle(item)}</strong><small dir="ltr">{item.trackingCode || item.id.slice(0, 8)}</small></span></button></td><td>{item.companyName || "—"}</td><td><Stage stage={item.contactStage} status={item.status}/></td><td>{cleanName(item.assigneeName) || "بدون مسئول"}</td><td><button type="button" className="icon-btn" aria-label={`باز کردن ${leadTitle(item)}`} onClick={() => openLead(item.id)}><ArrowLeft size={16}/></button></td></tr>)}</tbody></table></div> : dashboard ? <Empty title="هنوز پرونده‌ای ثبت نشده است"/> : <Loading/>}
    </section>}
  </div>;
}

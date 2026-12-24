"use client";
import { ArrowLeft, CalendarClock, Check, ChevronLeft, FileText, ListChecks, MessageSquare, Phone, Search, Smartphone, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { can, callablePhone, EVENT_KIND_LABEL, faNumber, filterLeads, leadTitle, queueProgress, relativeTime, tehranDateKey, todayJalali, toPersianDigits } from "./communications.logic";
import type { CommLead, CommunicationEvent } from "./communications.types";
import { useComm } from "./communications.context";
import { AccessNotice, Avatar, Badge, Btn, Empty, LeadPageControl, ResourceGate, SectionHead } from "./communications.ui";

export function Overview() {
  const { props, go, localEvents } = useComm();
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const leads = useMemo(() => (props.leads.data ?? []).filter((l) => l.status !== "archived"), [props.leads.data]);
  const today = todayJalali();
  const due = useMemo(() => leads.filter((l) => l.nextActionDate === today), [leads, today]);
  const visible = filterLeads(showAll ? leads : due, query).slice(0, showAll ? leads.length : 5);
  const queue = props.queues.data?.find((q) => q.status === "active");
  const events = [...localEvents, ...(props.history.data ?? [])].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 3);
  const pending = props.queues.data?.filter((q) => q.status === "active").reduce((n, q) => n + q.pending, 0) ?? 0;
  const calls = props.history.data?.filter((e) => e.kind === "call_logged" && tehranDateKey(e.occurredAt) === tehranDateKey(new Date().toISOString())).length ?? 0;
  const templates = props.templates.data?.filter((t) => t.active).length ?? 0;
  return <div className="saza-comm-overview">
    <div className="saza-comm-summary-strip" aria-label="خلاصهٔ ارتباطات">
      <Metric label="پیامک‌های آماده" value={props.queues.status === "ready" ? faNumber(pending) : "—"} note="هر گیرنده جداگانه بررسی می‌شود" icon={<MessageSquare size={19} aria-hidden="true" />} allowed={can(props.capabilities, "prepareGroup")} />
      <Metric label="تماس‌های ثبت‌شدهٔ امروز" value={props.history.status === "ready" ? faNumber(calls) : "—"} note="فقط نتیجه‌های ثبت دستی" icon={<Phone size={19} aria-hidden="true" />} allowed={can(props.capabilities, "viewHistory")} />
      <Metric label="قالب‌های فعال" value={props.templates.status === "ready" ? faNumber(templates) : "—"} note="متن آماده، قابل شخصی‌سازی" icon={<FileText size={19} aria-hidden="true" />} allowed={can(props.capabilities, "viewTemplates")} />
    </div>
    <div className="saza-comm-overview-grid">
      <section className="saza-comm-panel saza-comm-followups">
        <SectionHead title={showAll ? "لیدهای قابل‌دسترسی" : "پیگیری‌های امروز"} subtitle={props.scopeLabel || "فقط لیدهای قابل‌دسترسی شما"} action={<Btn size="small" kind="quiet" onClick={() => setShowAll(!showAll)}>{showAll ? "فقط امروز" : "نمایش همه"}<ChevronLeft size={14} aria-hidden="true" /></Btn>} />
        {!can(props.capabilities, "viewLeads") ? <AccessNotice capability="viewLeads" /> : <>
          <label className="saza-comm-search"><Search size={17} aria-hidden="true" /><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="جستجوی نام، شرکت یا شماره…" aria-label="جستجوی لید در پیگیری‌ها" /></label>
          {!showAll && <p className="saza-comm-muted">این نما فقط پیگیری‌های امروز را جست‌وجو می‌کند؛ برای جست‌وجوی سایر لیدها «نمایش همه» را انتخاب کنید.</p>}
          <ResourceGate resource={props.leads} retry={() => props.actions.reload("leads")} empty={<Empty title="لیدی در دسترس نیست" text="میزبان هنوز پرونده‌ای در محدودهٔ شما تحویل نداده است." />}>
            {() => visible.length ? <ul className="saza-comm-lead-list">{visible.map((lead) => <LeadRow key={lead.id} lead={lead} />)}</ul> : <Empty title={query ? "لیدی با این جست‌وجو پیدا نشد" : "برای امروز پیگیری ثبت نشده است"} text={query ? "نام یا شمارهٔ دیگری را جست‌وجو کنید." : "می‌توانید از «نمایش همه» یک لید انتخاب کنید."} />}
          </ResourceGate>
          {showAll && <LeadPageControl pagination={props.leadsPagination} loadMore={props.actions.loadMoreLeads} />}
          <div className="saza-comm-panel-footer"><span><Users size={14} aria-hidden="true" /> {faNumber(visible.length)} لید در این نما</span><Btn size="small" kind="quiet" disabled={!can(props.capabilities, "prepareGroup")} onClick={() => go("compose", { mode: "group", leadId: null })}>آماده‌سازی گروهی <ArrowLeft size={14} aria-hidden="true" /></Btn></div>
        </>}
      </section>
      <aside className="saza-comm-overview-aside">
        <section className="saza-comm-panel saza-comm-queue-card"><SectionHead title="صف آمادهٔ بررسی" action={<ListChecks size={18} aria-hidden="true" />} />
          {!can(props.capabilities, "prepareGroup") ? <AccessNotice capability="prepareGroup" /> : <ResourceGate resource={props.queues} retry={() => props.actions.reload("queues")} empty={<Empty title="صف فعالی ندارید" text="از لیدهای قابل‌دسترسی، یک صف دستی بسازید." action={<Btn size="small" kind="soft" onClick={() => go("compose", { mode: "group" })}>ساخت صف</Btn>} />}>
            {() => queue ? <><div className="saza-comm-queue-title"><strong>{queue.title}</strong><Badge tone="violet" dot>فعال</Badge></div><p className="saza-comm-muted">{faNumber(queue.pending)} گیرنده در انتظار بررسی شما</p><div className="saza-comm-progress" role="progressbar" aria-label="پیشرفت بررسی صف" aria-valuemin={0} aria-valuemax={100} aria-valuenow={queueProgress(queue).percent}><span style={{ width: `${queueProgress(queue).percent}%` }} /></div><div className="saza-comm-progress-label"><span>{faNumber(queueProgress(queue).done)} از {faNumber(queueProgress(queue).total)} بررسی شده</span><span>{faNumber(queueProgress(queue).percent)}٪</span></div><div className="saza-comm-mini-recipients">{(queue.recipients ?? []).filter((r) => r.status === "pending").slice(0, 2).map((r) => <span key={r.recipientId}><Avatar name={r.fullName} small />{r.fullName}</span>)}</div><Btn kind="soft" onClick={() => go("queues", { queueId: queue.id })}>ادامهٔ صف <ArrowLeft size={15} aria-hidden="true" /></Btn></> : <Empty title="صف فعالی ندارید" text="صف جدید بسازید یا صف‌های قبلی را ببینید." action={<Btn size="small" kind="soft" onClick={() => go("queues", { queueId: null })}>مشاهدهٔ صف‌ها</Btn>} />}
          </ResourceGate>}
        </section>
        <div className="saza-comm-handoff-note"><span className="saza-comm-handoff-illustration" aria-hidden="true"><Smartphone size={34} strokeWidth={1.5} /><Check size={13} /></span><div><strong>ارسال با شماست</strong><p>پیامک و تماس از گوشی باز می‌شوند. نتیجه فقط با ثبت دستی شما تأیید می‌شود.</p></div></div>
      </aside>
    </div>
    <section className="saza-comm-panel saza-comm-recent"><SectionHead title="آخرین ارتباطات" action={<Btn size="small" kind="quiet" disabled={!can(props.capabilities, "viewHistory")} onClick={() => go("history")}>تاریخچه <ArrowLeft size={14} aria-hidden="true" /></Btn>} />
      {!can(props.capabilities, "viewHistory") ? <AccessNotice capability="viewHistory" /> : <ResourceGate resource={props.history} retry={() => props.actions.reload("history")} empty={<Empty title="هنوز ارتباطی ثبت نشده" text="پس از ثبت دستی نتیجه، رویداد اینجا دیده می‌شود." />}>
        {() => <ul className="saza-comm-events">{events.map((e) => <EventRow key={e.id} event={e} compact />)}</ul>}
      </ResourceGate>}
    </section>
  </div>;
}
function Metric({ label, value, note, icon, allowed }: { label: string; value: string; note: string; icon: React.ReactNode; allowed: boolean }) { return <div className="saza-comm-metric"><div className="saza-comm-metric-icon">{icon}</div><div><span>{label}</span><strong>{allowed ? value : "—"}</strong><small>{allowed ? note : "مجوز میزبان لازم است"}</small></div></div>; }

export function LeadRow({ lead, selectable, selected, onSelect }: { lead: CommLead; selectable?: boolean; selected?: boolean; onSelect?: () => void }) {
  const { props, go } = useComm(); const [open, setOpen] = useState(false);
  const phone = callablePhone(lead);
  return <li className={`saza-comm-lead-row${selected ? " is-selected" : ""}`}>
    <div className="saza-comm-lead-main">{selectable ? <input type="checkbox" checked={selected} onChange={onSelect} aria-label={`انتخاب ${leadTitle(lead)}`} /> : <Avatar name={leadTitle(lead)} />}
      <button type="button" className="saza-comm-lead-name" onClick={selectable ? onSelect : () => setOpen(!open)} aria-expanded={selectable ? undefined : open}><strong>{leadTitle(lead)}</strong><small>{lead.companyName || lead.city || "بدون شرکت"}</small></button>
      <span className="saza-comm-lead-action"><CalendarClock size={13} aria-hidden="true" />{lead.nextAction || lead.contactStage || "آمادهٔ ارتباط"}</span>
      {!selectable && <div className="saza-comm-row-actions"><button type="button" className="saza-comm-icon-btn" aria-label={`پیامک به ${leadTitle(lead)}`} title="پیامک" disabled={!can(props.capabilities, "prepareSingle")} onClick={() => go("compose", { leadId: lead.id, mode: "single" })}><MessageSquare size={17} /></button><button type="button" className="saza-comm-icon-btn" aria-label={`تماس با ${leadTitle(lead)}`} title="تماس و ثبت نتیجه" disabled={!can(props.capabilities, "logCall") && !can(props.capabilities, "openDialer")} onClick={() => go("call", { leadId: lead.id })}><Phone size={17} /></button></div>}
    </div>
    {open && <div className="saza-comm-lead-details"><span>شماره: <b dir="ltr">{phone ? toPersianDigits(phone) : "ثبت نشده"}</b></span><span>مرحله: {lead.contactStage || "—"}</span><span>مسئول: {lead.assigneeName || "—"}</span><Btn size="small" kind="quiet" onClick={() => props.actions.openLead(lead.id)}>پروندهٔ لید <ArrowLeft size={13} /></Btn></div>}
  </li>;
}
export function EventRow({ event, compact = false }: { event: CommunicationEvent; compact?: boolean }) {
  const { props } = useComm();
  const isCall = event.channel === "call";
  return <li className="saza-comm-event-row"><span className={`saza-comm-event-icon${isCall ? " is-call" : ""}`}>{isCall ? <Phone size={16} aria-hidden="true" /> : <MessageSquare size={16} aria-hidden="true" />}</span><div className="saza-comm-event-copy"><strong>{event.leadName || event.queueTitle || "رویداد سامانه"}</strong><small>{event.outcome || EVENT_KIND_LABEL[event.kind]}{!compact && event.actorName ? ` · ${event.actorName}` : ""}{!compact && event.note ? ` · ${event.note}` : ""}</small></div><div className="saza-comm-event-status"><Badge tone={event.verification === "operator_reported" ? "green" : event.verification === "device_handoff_only" ? "orange" : "slate"}>{event.verification === "operator_reported" ? "ثبت دستی" : event.verification === "device_handoff_only" ? "بازشدن تأیید نشده" : "رویداد سامانه"}</Badge>{event.source === "local_session" && <small>فقط این نشست</small>}</div><time dateTime={event.occurredAt} title={props.formatDate?.(event.occurredAt)}>{relativeTime(event.occurredAt)}</time></li>;
}

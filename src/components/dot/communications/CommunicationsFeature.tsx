"use client";
/** SAZA CRM — Communications Center. Reference: 4b1f10061bb3571853527a8e692003d48c616216. */
import { FileText, History, LayoutDashboard, ListChecks, MessageSquare, Phone, Plus, ShieldCheck } from "lucide-react";
import { useRef, useState } from "react";
import { can, CAPABILITY_LABELS, CAPABILITY_REASONS, defaultFormatDate, makeRequestId } from "./communications.logic";
import type { CommunicationEvent, CommunicationsFeatureProps, CommunicationsView, ConsentMap, HandoffRecord } from "./communications.types";
import { FeatureContext } from "./communications.context";
import { Badge, Btn, Dialog, Notice } from "./communications.ui";
import { Overview } from "./communications.overview";
import { Composer } from "./communications.compose";
import { Queues } from "./communications.queues";
import { Calls } from "./communications.calls";
import { Templates, HistoryView } from "./communications.library";

export function CommunicationsFeature(props: CommunicationsFeatureProps) {
  const [view, setView] = useState<CommunicationsView>(props.initialView ?? "overview");
  const [leadId, setLeadId] = useState<string | null>(props.initialLeadId ?? null);
  const [queueId, setQueueId] = useState<string | null>(props.initialQueueId ?? null);
  const [mode, setMode] = useState<"single" | "group">(props.initialMode ?? "single");
  const [localEvents, setLocalEvents] = useState<CommunicationEvent[]>([]);
  const [loadedConsents, setLoadedConsents] = useState<ConsentMap>({});
  const hasConsentSource = !!props.consents || !!props.actions.loadConsents;
  const consents: ConsentMap | undefined = hasConsentSource ? { ...props.consents, ...loadedConsents } : undefined;
  const requestConsents = async (ids: string[]): Promise<string | null> => {
    if (!props.actions.loadConsents) return null;
    const result = await props.actions.loadConsents(ids);
    if (result.status === "success") { setLoadedConsents((current) => ({ ...current, ...result.data })); return null; }
    return result.message;
  };
  const [accessOpen, setAccessOpen] = useState(false);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // Deep links from the host: adjust state during render (no effect), only when the host's key changes.
  const deepKey = [props.initialView, props.initialLeadId, props.initialQueueId, props.initialMode, props.navigationToken].join("|");
  const [seenDeepKey, setSeenDeepKey] = useState(deepKey);
  if (deepKey !== seenDeepKey) {
    setSeenDeepKey(deepKey);
    if (props.initialView) setView(props.initialView);
    if (props.initialLeadId !== undefined) setLeadId(props.initialLeadId);
    if (props.initialQueueId !== undefined) setQueueId(props.initialQueueId);
    if (props.initialMode) setMode(props.initialMode);
  }
  const go = (next: CommunicationsView, options?: { leadId?: string | null; queueId?: string | null; mode?: "single" | "group" }) => {
    setView(next); if (options?.leadId !== undefined) setLeadId(options.leadId); if (options?.queueId !== undefined) setQueueId(options.queueId); if (options?.mode) setMode(options.mode); props.onViewChange?.(next);
  };
  const noteHandoff = (record: HandoffRecord, name: string, extra?: Partial<CommunicationEvent>) => {
    const event: CommunicationEvent = { id: makeRequestId(), kind: record.channel === "sms" ? (record.outcome === "opened_likely" ? "sms_app_opened" : "sms_open_unconfirmed") : (record.outcome === "opened_likely" ? "dialer_opened" : "dialer_open_unconfirmed"), channel: record.channel, verification: "device_handoff_only", occurredAt: record.occurredAt, leadId: record.leadId, leadName: name, actorId: props.session.user.id, actorName: props.session.user.name, templateId: record.templateId, queueId: record.queueId, source: "local_session", ...extra };
    if (!props.actions.recordHandoff) { setLocalEvents((e) => [event, ...e]); return; }
    void props.actions.recordHandoff(record).then((r) => {
      if (r.status === "success") props.actions.reload("history");
      else { setLocalEvents((e) => [event, ...e]); props.actions.toast?.("ثبت تلاش در میزبان تأیید نشد؛ فقط در این نشست نمایش داده می‌شود.", "info"); }
    }).catch(() => { setLocalEvents((e) => [event, ...e]); props.actions.toast?.("ثبت تلاش ذخیره نشد؛ فقط در این نشست نمایش داده می‌شود.", "error"); });
  };
  const tabs = [
    { id: "overview", label: "نمای کلی", icon: LayoutDashboard }, { id: "templates", label: "قالب‌های پیامک", icon: FileText },
    { id: "queues", label: "صف پیامک", icon: ListChecks }, { id: "history", label: "تاریخچه", icon: History },
  ] as const;
  const activeTab = view === "compose" ? "overview" : view === "call" ? "overview" : view;
  return <FeatureContext.Provider value={{ props, view, leadId, queueId, mode, localEvents, go, noteHandoff, consents, requestConsents }}>
    <div className="saza-comm" dir="rtl" lang="fa">
      <header className="saza-comm-page-head"><div><div className="saza-comm-eyebrow">فضای کاری / ارتباط با مشتری{props.demoBanner && <Badge tone="orange">{props.demoBanner}</Badge>}</div><h1>مرکز ارتباطات</h1><p>پیامک و تماس، در یک مسیر ساده و شفاف.</p></div>
        <div className="saza-comm-page-actions"><Btn kind="quiet" size="small" onClick={() => setAccessOpen(true)}><ShieldCheck size={16} aria-hidden="true" /> دسترسی‌ها</Btn><Btn kind="secondary" onClick={() => go("call", { leadId: null })} disabled={!can(props.capabilities, "viewLeads")} title={!can(props.capabilities, "viewLeads") ? CAPABILITY_REASONS.viewLeads : undefined}><Phone size={16} aria-hidden="true" /> ثبت تماس</Btn><Btn kind="primary" onClick={() => go("compose", { leadId: null, mode: "single" })} disabled={!can(props.capabilities, "prepareSingle")} title={!can(props.capabilities, "prepareSingle") ? CAPABILITY_REASONS.prepareSingle : undefined}><Plus size={17} aria-hidden="true" /> پیامک جدید</Btn></div>
      </header>
      <nav className="saza-comm-tabs" role="tablist" aria-label="بخش‌های مرکز ارتباطات">{tabs.map((tab, i) => <button key={tab.id} ref={(el) => { tabRefs.current[i] = el; }} type="button" role="tab" id={`saza-comm-tab-${tab.id}`} aria-selected={activeTab === tab.id} aria-controls={`saza-comm-panel-${tab.id}`} tabIndex={activeTab === tab.id ? 0 : -1} className={activeTab === tab.id ? "is-active" : ""} onClick={() => go(tab.id, tab.id === "queues" ? { queueId: null } : undefined)} onKeyDown={(e) => { let next = i; if (e.key === "ArrowLeft") next = (i + 1) % tabs.length; else if (e.key === "ArrowRight") next = (i - 1 + tabs.length) % tabs.length; else if (e.key === "Home") next = 0; else if (e.key === "End") next = tabs.length - 1; else return; e.preventDefault(); tabRefs.current[next]?.focus(); go(tabs[next].id, { queueId: null }); }}><tab.icon size={16} aria-hidden="true" />{tab.label}{tab.id === "queues" && props.queues.status === "ready" && !!props.queues.data?.filter((q) => q.status === "active").length && <span className="saza-comm-tab-count">{new Intl.NumberFormat("fa-IR").format(props.queues.data.filter((q) => q.status === "active").length)}</span>}</button>)}</nav>
      <section id={`saza-comm-panel-${activeTab}`} role="tabpanel" aria-labelledby={`saza-comm-tab-${activeTab}`} className="saza-comm-view" tabIndex={-1}>
        {view === "overview" && <Overview />}{view === "templates" && <Templates />}{view === "compose" && <Composer key={leadId ?? "all"} />}{view === "queues" && <Queues key={queueId ?? "list"} />}{view === "call" && <Calls key={leadId ?? "picker"} />}{view === "history" && <HistoryView />}
      </section>
      <div className="saza-comm-bottom-note"><MessageSquare size={15} aria-hidden="true" /><span>ارسال و تماس با گوشی شماست. سامانه فقط آماده‌سازی و ثبت دستی نتیجه را انجام می‌دهد.</span></div>
      {accessOpen && <Dialog title="دسترسی‌های مرکز ارتباطات" subtitle="مجوزها از میزبان می‌آیند؛ نقش یا عنوان کاربر در این ماژول حدس زده نمی‌شود." onClose={() => setAccessOpen(false)} wide footer={<Btn kind="primary" onClick={() => setAccessOpen(false)}>متوجه شدم</Btn>}>
        <div className="saza-comm-access-list">{(Object.keys(CAPABILITY_LABELS) as (keyof typeof CAPABILITY_LABELS)[]).map((key) => <div key={key}><strong>{CAPABILITY_LABELS[key]}</strong><Badge tone={can(props.capabilities, key) ? "green" : "slate"}>{can(props.capabilities, key) ? "مجوز میزبان" : "غیرفعال"}</Badge><p>{CAPABILITY_REASONS[key]}</p></div>)}</div>
        <Notice tone="info">این پنل فقط وضعیت capabilityهای میزبان را نشان می‌دهد؛ اعتبارسنجی نهایی در PHP انجام می‌شود. جدول نقش/عمل و منابع کد در <code dir="ltr">ACCESS-MATRIX.md</code> داخل ZIP است.</Notice>
      </Dialog>}
    </div>
  </FeatureContext.Provider>;
}
export default CommunicationsFeature;
export const formatDate = defaultFormatDate;

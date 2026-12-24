"use client";
import { ArrowLeft, ArrowRight, Check, Eye, Search, Users, X } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { can, DEFAULT_ALLOWED_VARIABLES, faNumber, filterLeads, leadTitle, makeRequestId, normalizeMobile, prepareRecipients, renderTemplate, SKIP_REASON_LABEL, smsSegments, summarizeRecipients, TEMPLATE_VARIABLES, toPersianDigits, validateTemplateBody } from "./communications.logic";
import type { PreparedRecipient } from "./communications.types";
import { useComm } from "./communications.context";
import { AccessNotice, Avatar, Badge, Btn, Details, Empty, Field, LeadPageControl, Notice, OperationFeedback, ResourceGate, SectionHead, StepStrip, useOperation } from "./communications.ui";

export function Composer() {
  const { props, go, leadId, mode, consents, requestConsents } = useComm();
  const [step, setStep] = useState(0); const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(() => new Set(leadId ? [leadId] : props.initialSelectedIds ?? []));
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [body, setBody] = useState(""); const [templateId, setTemplateId] = useState(""); const [title, setTitle] = useState(""); const [previewId, setPreviewId] = useState("");
  const textarea = useRef<HTMLTextAreaElement>(null); const keyRef = useRef({ key: "", id: "" });
  const operation = useOperation<{ id: string }>();
  const leads = useMemo(() => (props.leads.data ?? []).filter((l) => l.status === "active"), [props.leads.data]);
  const selectedLeads = leads.filter((l) => selected.has(l.id));
  const visible = filterLeads(leads, query);
  const templates = (props.templates.data ?? []).filter((t) => t.active);
  const chosen = templates.find((t) => t.id === templateId);
  const allowed = props.allowedVariables ?? DEFAULT_ALLOWED_VARIABLES;
  const validation = validateTemplateBody(body, allowed);
  const rows = useMemo(() => prepareRecipients(selectedLeads.filter((l) => !removed.has(l.id)), body, { consents, allowedVariables: allowed }), [selectedLeads, removed, body, consents, allowed]);
  const summary = summarizeRecipients(rows);
  const [consentBusy, setConsentBusy] = useState(false); const [consentMsg, setConsentMsg] = useState<string | null>(null); const consentAsked = useRef<Set<string>>(new Set());
  const selectionKey = [...selected].sort().join(",");
  const loadMissingConsents = async (force = false) => {
    if (!requestConsents) return;
    const missing = [...selected].filter((id) => (force || !consentAsked.current.has(id)) && !consents?.[id]);
    if (!missing.length) return;
    missing.forEach((id) => consentAsked.current.add(id));
    setConsentBusy(true); setConsentMsg(null);
    const message = await requestConsents(missing);
    setConsentBusy(false);
    if (message) { missing.forEach((id) => consentAsked.current.delete(id)); setConsentMsg(message); }
  };
  const onSelectionChange = useEffectEvent(() => { void loadMissingConsents(); });
  useEffect(() => { onSelectionChange(); }, [selectionKey]);
  const preview = selectedLeads.find((l) => l.id === previewId) ?? selectedLeads[0] ?? null;
  const rendered = renderTemplate(body, preview, allowed);
  const scope = props.scopeLabel || "فقط لیدهای قابل‌دسترسی شما";
  const toggle = (id: string) => setSelected((s) => { const n = new Set(mode === "single" ? [] : s); if (s.has(id) && mode === "group") n.delete(id); else n.add(id); return n; });
  const insert = (key: string) => { const el = textarea.current; const start = el?.selectionStart ?? body.length; const end = el?.selectionEnd ?? body.length; const token = `{{${key}}}`; setBody(body.slice(0, start) + token + body.slice(end)); requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + token.length, start + token.length); }); };
  const effectiveTitle = title.trim() || (mode === "single" && selectedLeads[0] ? `پیامک برای ${leadTitle(selectedLeads[0])}` : "");
  const create = async () => {
    if (operation.busy || !summary.pending || !effectiveTitle || !validation.ok) return;
    const ids = rows.map((r) => r.lead.id); const key = JSON.stringify([effectiveTitle, body, templateId, ids]);
    if (keyRef.current.key !== key) keyRef.current = { key, id: makeRequestId() };
    const result = await operation.run(() => props.actions.createQueue({ requestId: keyRef.current.id, title: effectiveTitle, templateId: chosen?.body === body ? chosen.id : null, messageBody: chosen?.body === body ? undefined : body.trim(), leadIds: ids }));
    if (result?.status === "success" && result.data?.id) { props.actions.reload("queues"); props.actions.toast?.("صف آماده شد؛ هیچ پیامی ارسال نشده است."); go("queues", { queueId: result.data.id }); } else if (result?.status === "success") props.actions.toast?.("پاسخ میزبان شناسهٔ صف ندارد؛ وضعیت را بازخوانی کنید.", "error");
  };
  if (!can(props.capabilities, "prepareSingle") && !can(props.capabilities, "prepareGroup")) return <AccessNotice capability="prepareSingle" />;
  if (!can(props.capabilities, "viewLeads")) return <AccessNotice capability="viewLeads" />;
  return <div className="saza-comm-workflow">
    <SectionHead title="آماده‌سازی پیامک" subtitle="ابتدا گیرنده و متن را بررسی کنید؛ ارسال فقط با کلیک شما در گوشی انجام می‌شود." />
    <StepStrip current={step} steps={["انتخاب گیرنده", "متن پیام", "بازبینی", "اقدام دستی"]} />
    {step === 0 && <div className="saza-comm-panel saza-comm-step-panel"><div className="saza-comm-compose-top"><div className="saza-comm-segment" aria-label="نوع آماده‌سازی"><button type="button" aria-pressed={mode === "single"} className={mode === "single" ? "is-active" : ""} onClick={() => { go("compose", { mode: "single" }); setSelected(new Set(selectedLeads.slice(0, 1).map((l) => l.id))); }}>پیام تکی</button><button type="button" aria-pressed={mode === "group"} className={mode === "group" ? "is-active" : ""} disabled={!can(props.capabilities, "prepareGroup")} title={!can(props.capabilities, "prepareGroup") ? "مجوز ساخت صف گروهی در میزبان فعال نیست." : undefined} onClick={() => go("compose", { mode: "group" })}>صف گروهی</button></div><Badge tone="slate">{scope}</Badge></div>
      <label className="saza-comm-search"><Search size={17} aria-hidden="true" /><input type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="نام، شرکت، کد پیگیری یا شماره…" aria-label="جستجوی گیرنده" /></label>
      <div className="saza-comm-selection-info"><span><Users size={15} aria-hidden="true" /> {faNumber(selectedLeads.length)} گیرنده انتخاب شده</span>{mode === "group" && <Btn size="small" kind="quiet" disabled={!visible.length} onClick={() => setSelected(new Set([...selected, ...visible.map((l) => l.id)]))}>انتخاب همهٔ نتایج ({faNumber(visible.length)})</Btn>}{selected.size > 0 && <button type="button" className="saza-comm-link" onClick={() => setSelected(new Set())}>پاک‌کردن انتخاب</button>}</div>
      {props.leadsPagination && <p className="saza-comm-muted">جست‌وجو در پرونده‌های بارگذاری‌شده انجام می‌شود؛ برای جست‌وجوی همهٔ موارد، صفحه‌های بعدی را هم بارگذاری کنید.</p>}
      {consentBusy && <Notice tone="info">در حال بررسی وضعیت رضایت گیرندگان…</Notice>}
      {consentMsg && <Notice tone="warn"><strong>وضعیت رضایت دریافت نشد.</strong> {consentMsg} <Btn size="small" kind="quiet" onClick={() => void loadMissingConsents(true)}>تلاش دوباره</Btn></Notice>}
      <ResourceGate resource={props.leads} retry={() => props.actions.reload("leads")} empty={<Empty title="لیدی در دسترس نیست" text="فهرست لیدهای قابل‌دسترسی از میزبان دریافت نشده است." />}>
        {() => visible.length ? <ul className="saza-comm-select-list">{visible.map((l) => <li key={l.id}><label><input type={mode === "single" ? "radio" : "checkbox"} name="sms-recipient" checked={selected.has(l.id)} onChange={() => toggle(l.id)} /><Avatar name={leadTitle(l)} /><span><strong>{leadTitle(l)}</strong><small>{l.companyName || l.city || "بدون شرکت"}</small></span><span className="saza-comm-phone" dir="ltr">{normalizeMobile(l.mobilePhone) ? toPersianDigits(normalizeMobile(l.mobilePhone)) : <Badge tone="rose">بدون شمارهٔ معتبر</Badge>}</span></label></li>)}</ul> : <Empty title="گیرنده‌ای پیدا نشد" />}
      </ResourceGate>
      <LeadPageControl pagination={props.leadsPagination} loadMore={props.actions.loadMoreLeads} />
    </div>}
    {step === 1 && <div className="saza-comm-compose-grid"><section className="saza-comm-panel"><SectionHead title="متن پیام" subtitle={`${faNumber(selectedLeads.length)} گیرنده انتخاب شده`} /><Field label="قالب آماده"><select className="saza-comm-input" value={templateId} onChange={(e) => { setTemplateId(e.target.value); const t = templates.find((x) => x.id === e.target.value); if (t) setBody(t.body); }}><option value="">متن دلخواه</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select></Field><Field label="متن پیام" required hint={`${faNumber(validation.length)} از ۲٬۰۰۰ نویسه · حدود ${faNumber(smsSegments(body).segments)} بخش پیامک`}><textarea ref={textarea} className="saza-comm-input saza-comm-textarea" rows={7} value={body} maxLength={2050} onChange={(e) => setBody(e.target.value)} placeholder="سلام {{name}} عزیز، …" aria-invalid={!!body && !validation.ok} /></Field><div className="saza-comm-variable-row"><span>درج فیلد لید:</span>{TEMPLATE_VARIABLES.filter((v) => v.serverAccepted).map((v) => <button type="button" className="saza-comm-chip" key={v.key} onClick={() => insert(v.key)} aria-label={`درج ${v.label}`}><code dir="ltr">{`{{${v.key}}}`}</code></button>)}</div>{body && !validation.ok && <Notice tone="error">{validation.errors.join(" ")}</Notice>}<Details title="متغیرهای پشتیبانی‌شده"><p>فقط <code dir="ltr">{"{{name}}"}</code> (fullName) و <code dir="ltr">{"{{company}}"}</code> (companyName) در سرور مرجع مجازند. متغیرهای دیگر تا گسترش قرارداد سرور غیرفعال‌اند.</p></Details></section>
      <aside className="saza-comm-panel saza-comm-preview"><SectionHead title="پیش‌نمایش زنده" action={<Eye size={18} aria-hidden="true" />} /><Field label="پیش‌نمایش برای"><select className="saza-comm-input" value={preview?.id ?? ""} onChange={(e) => setPreviewId(e.target.value)}>{selectedLeads.map((l) => <option key={l.id} value={l.id}>{leadTitle(l)}</option>)}</select></Field><div className="saza-comm-phone-preview"><Avatar name={preview ? leadTitle(preview) : "گیرنده"} small /><span>{preview ? leadTitle(preview) : "گیرنده"}<small dir="ltr">{preview?.mobilePhone ? toPersianDigits(preview.mobilePhone) : "شماره ثبت نشده"}</small></span></div><div className="saza-comm-bubble" dir="auto">{rendered.text || "متن پیام شما اینجا دیده می‌شود."}</div><p className="saza-comm-muted">این پیش‌نمایش فقط متن را نشان می‌دهد؛ ارسال انجام نمی‌شود.</p></aside></div>}
    {step === 2 && <section className="saza-comm-panel"><SectionHead title="بازبینی گیرندگان" subtitle="شماره، رضایت و متن هر گیرنده را بررسی کنید." /><div className="saza-comm-review-summary"><strong>{faNumber(summary.kept)} گیرنده</strong><Badge tone="green">{faNumber(summary.pending)} آماده</Badge>{summary.skipped > 0 && <Badge tone="orange">{faNumber(summary.skipped)} نیازمند بررسی</Badge>}</div>{!consents && <Notice tone="warn">دادهٔ رضایت به ماژول داده نشده است؛ وضعیت همهٔ گیرندگان «نامعلوم» است و پیامک برایشان باز نمی‌شود.</Notice>}{summary.overLimit && <Notice tone="error">حداکثر ۱٬۰۰۰ گیرنده در هر صف مجاز است.</Notice>}
      <ul className="saza-comm-review-list">{rows.map((r) => <RecipientReview key={r.lead.id} row={r} onRemove={() => setRemoved((s) => new Set(s).add(r.lead.id))} />)}</ul>
      {removed.size > 0 && <Details title={`${faNumber(removed.size)} گیرنده حذف شده`}><div className="saza-comm-inline">{selectedLeads.filter((l) => removed.has(l.id)).map((l) => <Btn key={l.id} size="small" onClick={() => setRemoved((s) => { const n = new Set(s); n.delete(l.id); return n; })}>{leadTitle(l)} — بازگرداندن</Btn>)}</div></Details>}
      {summary.pending === 0 && <Notice tone="warn">هیچ گیرندهٔ آماده‌ای نیست. شماره یا رضایت را در پروندهٔ لید اصلاح کنید، یا موارد نامعتبر را حذف کنید.</Notice>}
      {mode === "group" && <Field label="عنوان صف" required><input className="saza-comm-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={150} placeholder="مثلاً پیگیری نمایشگاه آذر" /></Field>}
      <OperationFeedback result={operation.result} retry={() => void create()} refresh={() => props.actions.reload("queues")} />
    </section>}
    <footer className="saza-comm-workflow-footer"><Btn kind="quiet" onClick={() => step ? setStep(step - 1) : go("overview")} disabled={operation.busy}><ArrowRight size={15} aria-hidden="true" />{step ? "مرحلهٔ قبل" : "بازگشت"}</Btn><span className="saza-comm-muted">{step < 2 ? `${faNumber(selectedLeads.length)} گیرنده انتخاب شده` : "ساخت صف، پیامک ارسال نمی‌کند."}</span>{step < 2 ? <Btn kind="primary" disabled={step === 0 ? !selectedLeads.length : !validation.ok} onClick={() => setStep(step + 1)}>{step === 0 ? "ادامه به متن پیام" : "بازبینی گیرندگان"}<ArrowLeft size={15} aria-hidden="true" /></Btn> : <Btn kind="primary" disabled={operation.busy || !summary.pending || summary.overLimit || !effectiveTitle || !validation.ok} onClick={() => void create()}>{operation.busy ? "در حال آماده‌سازی…" : mode === "single" ? "آماده‌سازی پیام" : "ساخت صف و ادامه"}<Check size={16} aria-hidden="true" /></Btn>}</footer>
  </div>;
}
function RecipientReview({ row, onRemove }: { row: PreparedRecipient; onRemove: () => void }) {
  return <li><div className="saza-comm-recipient-row"><Avatar name={leadTitle(row.lead)} small /><div><strong>{leadTitle(row.lead)}</strong><small dir="ltr">{row.phone ? toPersianDigits(row.phone) : "بدون شماره"}</small></div><Badge tone={row.decision === "pending" ? "green" : "orange"}>{row.skipReason ? SKIP_REASON_LABEL[row.skipReason] : "آماده"}</Badge><button type="button" className="saza-comm-icon-btn" aria-label={`حذف ${leadTitle(row.lead)}`} onClick={onRemove}><X size={15} /></button></div><Details title="پیش‌نمایش متن"><div className="saza-comm-bubble" dir="auto">{row.preview}</div></Details></li>;
}

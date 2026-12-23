"use client";

import { Check, Copy, ListChecks, MessageSquare, Pause, Play, Plus, Send, ShieldCheck, SkipForward, Square, Trash2, X } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import type { Lead, Session } from "@/types/crm";
import { Badge, Button, Empty, Failure, Heading, Loading, Modal, PanelHead, json, reason, request, useRemote, type OnToast } from "./ui";

type Template = { id: string; title: string; body: string; active: number | string; createdBy?: string };
type TemplateResponse = { data: Template[]; providerAvailable?: boolean; manualPhoneHandoff?: boolean };
type CampaignRow = { id: string; title: string; status: "active" | "paused" | "completed" | "cancelled"; createdAt: string; pending: number; sentReported: number; skipped: number };
type CampaignResponse = { data: CampaignRow[] };
type CampaignRecipient = { recipientId: string; leadId: string; status: "pending" | "sent_reported" | "skipped"; skipReason: string | null; fullName: string; companyName: string | null };
type CampaignDetailResponse = { data: { id: string; title: string; status: CampaignRow["status"]; recipients: CampaignRecipient[]; total: number; pending: number; sentReported: number; skipped: number }; manualPhoneHandoff: true; deliveryVerified: false };
type SmsDraftResponse = { data: { recipientId: string; leadId: string; name: string; phone: string; message: string }; manualPhoneHandoff: true; deliveryVerified: false };

const phpMode = process.env.NEXT_PUBLIC_PHP === "1";
const statusLabel: Record<CampaignRow["status"], string> = { active: "در حال اجرا", paused: "متوقف", completed: "پایان‌یافته", cancelled: "لغوشده" };
const skipLabel: Record<string, string> = { consent_unknown: "رضایت ثبت نشده", consent_revoked: "رضایت لغو شده", invalid_phone: "شماره همراه نامعتبر", duplicate_phone: "شماره تکراری", operator_skipped: "کنارگذاشته‌شده توسط اپراتور" };

function normalizePhone(value: string) {
  const digits = value.replace(/[۰-۹٠-٩]/g, (digit) => {
    const fa = "۰۱۲۳۴۵۶۷۸۹".indexOf(digit);
    return String(fa >= 0 ? fa : "٠١٢٣٤٥٦٧٨٩".indexOf(digit));
  });
  const raw = digits.replace(/[\s()-]/g, "");
  if (/^09\d{9}$/.test(raw)) return raw;
  if (/^(?:\+98|0098|98)9\d{9}$/.test(raw)) return `0${raw.replace(/^(?:\+98|0098|98)/, "")}`;
  return raw;
}

export function SmsCenter({ session, toast }: { session: Session; toast: OnToast }) {
  const [revision, setRevision] = useState(0);
  const [tab, setTab] = useState<"campaigns" | "templates">("campaigns");
  const [campaignId, setCampaignId] = useState("");
  const [editingId, setEditingId] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const requestId = useRef("");
  const canManageTemplates = !!(session.rights.sms_templates || session.rights.manage);
  const templates = useRemote<TemplateResponse>(phpMode ? "/api/sms/templates" : null, revision);
  const campaigns = useRemote<CampaignResponse>(phpMode ? "/api/sms/campaigns" : null, revision);
  const reset = () => { requestId.current = ""; setEditingId(""); setTitle(""); setBody(""); setActive(true); };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      if (!editingId && !requestId.current) requestId.current = crypto.randomUUID();
      await request("/api/sms/templates", json(editingId ? "PATCH" : "POST", { id: editingId || undefined, title, body, active, requestId: requestId.current }));
      reset(); setRevision((value) => value + 1); toast("قالب ذخیره شد.");
    } catch (error) { toast(reason(error), "error"); }
    finally { setBusy(false); }
  };
  const duplicateTemplate = async (template: Template) => {
    if (busy) return;
    setBusy(true);
    try {
      await request(`/api/sms/templates/${encodeURIComponent(template.id)}/duplicate`, json("POST", { requestId: crypto.randomUUID() }));
      setRevision((value) => value + 1);
      toast("یک نسخهٔ غیرفعال از قالب ساخته شد.");
    } catch (error) { toast(reason(error), "error"); }
    finally { setBusy(false); }
  };
  const deleteTemplate = async (template: Template) => {
    if (busy || !window.confirm(`قالب «${template.title}» حذف شود؟ متن ذخیره‌شده در صف‌های قبلی حفظ می‌شود.`)) return;
    setBusy(true);
    try {
      await request(`/api/sms/templates/${encodeURIComponent(template.id)}`, json("DELETE", {}));
      if (editingId === template.id) reset();
      setRevision((value) => value + 1);
      toast("قالب حذف شد.");
    } catch (error) { toast(reason(error), "error"); }
    finally { setBusy(false); }
  };

  return <div className="page-stack"><Heading title="مرکز پیامک" subtitle="قالب‌ها، صف دستی پیامک گوشی و سابقه اقدام اپراتور"/>
    <section className="panel s4-panel"><PanelHead title="مدیریت پیامک" icon={<MessageSquare size={19}/>}/>
      <div className="s4-notice"><strong>ارسال از گوشی شما انجام می‌شود.</strong> این سامانه پیام را خودکار ارسال نمی‌کند و تحویل پیامک را تأیید نمی‌کند. هر گیرنده جداگانه در برنامه پیامک گوشی باز می‌شود و نتیجه فقط پس از اقدام اپراتور ثبت می‌شود.</div>
      {!phpMode && <p>این بخش به بک‌اند PHP و مهاجرت‌های ۰۰۹ و ۰۱۰ نیاز دارد.</p>}
      <div className="s4-tabs" role="tablist" aria-label="بخش‌های مرکز پیامک">
        <button type="button" role="tab" aria-selected={tab === "campaigns"} className={`s4-tab${tab === "campaigns" ? " is-active" : ""}`} onClick={() => setTab("campaigns")}><ListChecks size={15}/> صف‌های دستی</button>
        <button type="button" role="tab" aria-selected={tab === "templates"} className={`s4-tab${tab === "templates" ? " is-active" : ""}`} onClick={() => setTab("templates")}><MessageSquare size={15}/> قالب‌ها</button>
      </div>
      {tab === "campaigns" ? <>
        {campaigns.loading && <Loading/>}{campaigns.error && <Failure message={campaigns.error} retry={campaigns.reload}/>}
        {campaigns.data && !campaigns.data.data.length && <Empty title="صفی ثبت نشده است" text="از فهرست لیدها چند پروندهٔ مجاز را انتخاب کنید و «ساخت صف پیامک» را بزنید."/>}
        {!!campaigns.data?.data.length && <ul className="s4-list">{campaigns.data.data.map((campaign) => <li className="s4-item" key={campaign.id}>
          <div className="s4-row-between"><strong>{campaign.title}</strong><Badge tone={campaign.status === "active" ? "violet" : campaign.status === "completed" ? "teal" : "slate"}>{statusLabel[campaign.status]}</Badge></div>
          <p className="s4-muted">در انتظار: {campaign.pending} · اقدام ثبت‌شده: {campaign.sentReported} · کنارگذاشته‌شده: {campaign.skipped}</p>
          <div><Button size="small" kind="soft" onClick={() => setCampaignId(campaign.id)}>بازکردن صف و مدیریت</Button></div>
        </li>)}</ul>}
      </> : <>
        {templates.loading && <Loading/>}{templates.error && <Failure message={templates.error} retry={templates.reload}/>}
        {templates.data && !templates.data.data.length && <Empty title="قالبی ثبت نشده است" text="قالب‌های آماده در اینجا ذخیره می‌شوند و با متغیرهای مجاز برای هر لید شخصی‌سازی خواهند شد."/>}
        {templates.data && <ul className="s4-list">{templates.data.data.map((template) => <li className="s4-item" key={template.id}>
          <div className="s4-row-between"><strong>{template.title}</strong><Badge tone={Number(template.active) ? "teal" : "slate"}>{Number(template.active) ? "فعال" : "غیرفعال"}</Badge></div>
          <p>{template.body}</p>
          {canManageTemplates && <div className="s4-row">
            <Button size="small" onClick={() => { setEditingId(template.id); setTitle(template.title); setBody(template.body); setActive(Boolean(Number(template.active))); }}>ویرایش قالب</Button>
            <Button size="small" kind="soft" disabled={busy} onClick={() => void duplicateTemplate(template)}><Copy size={14}/> ساخت کپی</Button>
            <Button size="small" kind="danger" disabled={busy} onClick={() => void deleteTemplate(template)}><Trash2 size={14}/> حذف</Button>
          </div>}
        </li>)}</ul>}
        {canManageTemplates && <form className="s4-form" onSubmit={save}>
          <h3>{editingId ? "ویرایش قالب" : "قالب جدید"}</h3>
          <label className="field">عنوان<input className="input" required maxLength={150} value={title} onChange={(event) => { requestId.current = ""; setTitle(event.target.value); }}/></label>
          <label className="field">متن<textarea className="input" required maxLength={2000} value={body} onChange={(event) => { requestId.current = ""; setBody(event.target.value); }}/></label>
          <small>متغیرهای مجاز: <code dir="ltr">{"{{name}}"}</code> و <code dir="ltr">{"{{company}}"}</code></small>
          <label><input type="checkbox" checked={active} onChange={(event) => { requestId.current = ""; setActive(event.target.checked); }}/> فعال</label>
          <div className="s4-row"><Button kind="primary" type="submit" disabled={busy || !title.trim() || !body.trim()}>{busy ? "در حال ذخیره…" : "ذخیره قالب"}</Button>{editingId && <Button onClick={reset}>انصراف</Button>}</div>
        </form>}
      </>}
    </section>
    {campaignId && <CampaignDialog id={campaignId} close={() => { setCampaignId(""); setRevision((n) => n + 1); }} toast={toast}/>}
  </div>;
}

export function SmsCampaignComposer({ leadIds, close, toast }: { leadIds: string[]; close: () => void; toast: OnToast }) {
  const templates = useRemote<TemplateResponse>(phpMode ? "/api/sms/templates" : null);
  const [title, setTitle] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [messageBody, setMessageBody] = useState("");
  const [created, setCreated] = useState<{ id: string; total: number; pending: number; skipped: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const requestId = useRef("");
  const formRef = useRef<HTMLFormElement>(null);
  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || leadIds.length < 1 || leadIds.length > 1000) return;
    setBusy(true);
    try {
      if (!requestId.current) requestId.current = crypto.randomUUID();
      const result = await request<{ data: { id: string; total: number; pending: number; skipped: number } }>("/api/sms/campaigns", json("POST", { requestId: requestId.current, title, templateId: templateId || null, messageBody: templateId ? undefined : messageBody, leadIds }));
      setCreated(result.data);
      toast("صف دستی ساخته شد؛ پیام خودکار ارسال نشده است.");
    } catch (error) { toast(reason(error), "error"); }
    finally { setBusy(false); }
  };
  return <Modal title={created ? "صف پیامک آماده است" : "ساخت صف پیامک دستی"} subtitle={`${leadIds.length} پروندهٔ انتخاب‌شده`} icon={<MessageSquare size={20}/>} onClose={close} busy={busy} footer={created ? <Button kind="primary" onClick={close}>رفتن به مرکز پیامک</Button> : <><Button onClick={close} disabled={busy}>انصراف</Button><Button kind="primary" onClick={() => formRef.current?.requestSubmit()} disabled={busy || leadIds.length > 1000 || !title.trim() || (templateId === "" && !messageBody.trim())}>ساخت صف</Button></>}>
    {created ? <div className="s4-form"><div className="s4-kpi-grid"><div className="s4-kpi"><span>تعداد انتخاب‌شده</span><strong>{created.total}</strong></div><div className="s4-kpi"><span>قابل اقدام پس از کنترل</span><strong>{created.pending}</strong></div><div className="s4-kpi"><span>کنارگذاشته‌شده</span><strong>{created.skipped}</strong></div></div><div className="s4-notice">برای هر پرونده باید رضایت فعال و شمارهٔ همراه معتبر باشد. گیرنده‌های فاقد این شرایط از صف ارسال دستی کنار گذاشته شده‌اند؛ در بخش جزئیات علت هر مورد دیده می‌شود.</div><p className="s4-muted">هیچ پیامکی از طرف سامانه ارسال نشده است. برای ادامه به «مرکز پیامک» بروید و هر گیرنده را جداگانه در گوشی باز کنید.</p></div> : <form ref={formRef} id="sms-campaign-create" className="s4-form" onSubmit={create}>
      {leadIds.length > 1000 && <div className="s4-warn">حداکثر ۱٬۰۰۰ پرونده در هر صف پذیرفته می‌شود. انتخاب را کوچک‌تر کنید.</div>}
      <div className="s4-notice">ساخت صف فقط پرونده‌های انتخاب‌شده را ثبت می‌کند. هر پیام در اپ پیامک گوشی باز می‌شود و ارسال نهایی با اپراتور است.</div>
      {templates.error && <Failure message={templates.error} retry={templates.reload}/>}
      <label className="field">عنوان صف<input className="input" required maxLength={150} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="مثلاً پیگیری نمایشگاه آذر"/></label>
      <label className="field">قالب آماده<select className="input" value={templateId} onChange={(event) => setTemplateId(event.target.value)}><option value="">متن دلخواه</option>{templates.data?.data.filter((item) => Number(item.active)).map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      {!templateId && <label className="field">متن پیام<textarea className="input" required maxLength={2000} value={messageBody} onChange={(event) => setMessageBody(event.target.value)}/><small>{messageBody.length} از ۲۰۰۰ نویسه</small></label>}
    </form>}
  </Modal>;
}

export function SmsComposer({ lead, session, close, toast }: { lead: Lead; session: Session; close: () => void; toast: OnToast }) {
  const [message, setMessage] = useState("");
  const [source, setSource] = useState("written");
  const [documented, setDocumented] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const phone = normalizePhone(lead.mobilePhone || "");
  const validPhone = /^09\d{9}$/.test(phone);
  const templates = useRemote<TemplateResponse>(phpMode ? "/api/sms/templates" : null);
  const preference = useRemote<{ data: { status: "unknown" | "granted" | "revoked"; source: string | null } }>(phpMode ? `/api/sms/preferences/${lead.id}` : null, revision);
  const select = (id: string) => {
    const template = templates.data?.data.find((item) => item.id === id && Number(item.active));
    if (template) setMessage(template.body.replaceAll("{{name}}", lead.fullName).replaceAll("{{company}}", lead.companyName || ""));
  };
  const saveConsent = async (status: "granted" | "revoked") => {
    if (!documented || busy) return;
    setBusy(true);
    try {
      await request(`/api/sms/preferences/${lead.id}`, json("PATCH", { status, source, documented: true }));
      setDocumented(false); setRevision((n) => n + 1); toast(status === "granted" ? "رضایت مستند ثبت شد." : "لغو رضایت ثبت شد.");
    } catch (error) { toast(reason(error), "error"); }
    finally { setBusy(false); }
  };
  const consentGranted = preference.data?.data.status === "granted";
  const link = `sms:${phone}?body=${encodeURIComponent(message)}`;
  return <Modal title="آماده‌سازی پیامک" subtitle={lead.fullName} icon={<MessageSquare size={20}/>} onClose={close} busy={busy} footer={<Button onClick={close}>بستن</Button>}>
    <div className="s4-form"><div className="s4-notice">برنامه پیامک گوشی باز می‌شود؛ پیش از ارسال، گیرنده و متن را بررسی کنید. سامانه از ارسال یا تحویل پیام مطلع نمی‌شود.</div>
      {preference.loading && <Loading label="بررسی رضایت ثبت‌شده…"/>}{preference.error && <Failure message={preference.error} retry={preference.reload}/>}
      {!preference.loading && preference.data && <div className={consentGranted ? "s4-notice" : "s4-warn"}><strong>وضعیت رضایت: </strong>{consentGranted ? "رضایت ثبت و فعال است." : preference.data.data.status === "revoked" ? "رضایت لغو شده است." : "وضعیت رضایت نامشخص است."}</div>}
      <label className="field">قالب<select className="input" defaultValue="" onChange={(event) => select(event.target.value)}><option value="">متن دلخواه</option>{templates.data?.data.filter((item) => Number(item.active)).map((template) => <option key={template.id} value={template.id}>{template.title}</option>)}</select></label>
      <label className="field">متن پیام<textarea className="input" value={message} maxLength={2000} onChange={(event) => setMessage(event.target.value)}/></label>
      <small>{message.length} نویسه · گیرنده: {lead.mobilePhone || "شماره همراه ثبت نشده است"}</small>
      {preference.data && <div className="s4-card-soft"><strong>مدیریت رضایت مخاطب</strong><p className="s4-muted">فقط وضعیت مستند در سوابق را ثبت کنید. انتخاب این گزینه به‌تنهایی رضایت مخاطب ایجاد نمی‌کند.</p>
        <label className="field">منبع رضایت<select className="input" value={source} onChange={(event) => setSource(event.target.value)}><option value="written">مکتوب</option><option value="phone">تلفنی</option><option value="in_person">حضوری</option><option value="existing_record">سابقهٔ مستند</option></select></label>
        <label><input type="checkbox" checked={documented} onChange={(event) => setDocumented(event.target.checked)}/> تأیید می‌کنم وضعیت انتخاب‌شده مستند است.</label>
        <div className="s4-row">{!consentGranted && <Button size="small" kind="primary" disabled={!documented || busy} onClick={() => void saveConsent("granted")}>ثبت رضایت فعال</Button>}{consentGranted && <Button size="small" kind="danger" disabled={!documented || busy} onClick={() => void saveConsent("revoked")}>ثبت لغو رضایت</Button>}</div>
      </div>}
      {consentGranted && validPhone && message.trim() ? <a className="btn btn-primary" href={link}><Send size={16}/> بازکردن پیام در گوشی</a> : <p>برای ادامه، رضایت فعال، شماره همراه معتبر و متن پیام لازم است.</p>}
    </div>
  </Modal>;
}

function CampaignDialog({ id, close, toast }: { id: string; close: () => void; toast: OnToast }) {
  const [revision, setRevision] = useState(0);
  const [draft, setDraft] = useState<SmsDraftResponse["data"] | null>(null);
  const [busy, setBusy] = useState(false);
  const detail = useRemote<CampaignDetailResponse>(`/api/sms/campaigns/${id}`, revision);
  const refresh = () => { setDraft(null); setRevision((n) => n + 1); };
  const action = async (body: unknown, url = `/api/sms/campaigns/${id}`) => {
    if (busy) return;
    setBusy(true);
    try { await request(url, json("PATCH", body)); refresh(); }
    catch (error) { toast(reason(error), "error"); }
    finally { setBusy(false); }
  };
  const openDraft = async (recipientId: string) => {
    if (busy) return;
    setBusy(true);
    try { const response = await request<SmsDraftResponse>(`/api/sms/campaigns/${id}/recipients/${recipientId}/draft`); setDraft(response.data); }
    catch (error) { toast(reason(error), "error"); }
    finally { setBusy(false); }
  };
  const status = detail.data?.data.status;
  const campaign = detail.data?.data;
  return <Modal title={campaign?.title || "صف پیامک"} subtitle={campaign ? `${statusLabel[campaign.status]} · ${campaign.pending} در انتظار · ${campaign.sentReported} اقدام ثبت‌شده · ${campaign.skipped} کنارگذاشته‌شده` : "مدیریت صف دستی"} icon={<ListChecks size={20}/>} onClose={close} wide busy={busy} footer={<div className="s4-row">{status === "active" && <Button disabled={busy} onClick={() => void action({ action: "pause" })}><Pause size={15}/> توقف صف</Button>}{status === "paused" && <Button disabled={busy} kind="primary" onClick={() => void action({ action: "resume" })}><Play size={15}/> ادامه صف</Button>}{(status === "active" || status === "paused") && <Button disabled={busy} kind="danger" onClick={() => { if (window.confirm("صف متوقف شود و گیرندگان باقی‌مانده برای ارسال دستی در دسترس نباشند؟")) void action({ action: "cancel" }); }}><Square size={14}/> لغو صف</Button>}<Button kind="soft" onClick={close}>بستن</Button></div>}>
    {detail.loading && <Loading/>}{detail.error && <Failure message={detail.error} retry={detail.reload}/>}
    {campaign && <div className="s4-form"><div className="s4-notice">هر گیرنده را در گوشی جداگانه باز کنید. «اقدام ثبت‌شده» فقط گزارش اپراتور است و به معنای تحویل تأییدشده نیست.</div>
      {draft && <div className="s4-card-soft"><div className="s4-row-between"><strong>پیش‌نویس برای {draft.name}</strong><span dir="ltr">{draft.phone}</span></div><textarea className="input" readOnly value={draft.message}/><div className="s4-row"><a className="btn btn-primary" href={`sms:${draft.phone}?body=${encodeURIComponent(draft.message)}`}><Send size={16}/> بازکردن در برنامه پیامک</a><Button kind="soft" disabled={busy} onClick={() => void action({ status: "sent_reported", confirmedByOperator: true }, `/api/sms/campaigns/${id}/recipients/${draft.recipientId}`)}><Check size={15}/> ثبت اقدام پس از ارسال</Button><Button disabled={busy} onClick={() => void action({ status: "skipped" }, `/api/sms/campaigns/${id}/recipients/${draft.recipientId}`)}><SkipForward size={15}/> رد کردن</Button><Button kind="quiet" onClick={() => setDraft(null)}>بستن پیش‌نویس</Button></div></div>}
      {!campaign.recipients.length && !detail.loading && <Empty title="گیرنده‌ای در محدودهٔ دسترسی شما نیست"/>}
      <ul className="s4-list">{campaign.recipients.map((recipient) => <li className="s4-item" key={recipient.recipientId}>
        <div className="s4-row-between"><strong>{recipient.fullName}</strong><Badge tone={recipient.status === "pending" ? "violet" : recipient.status === "sent_reported" ? "teal" : "slate"}>{recipient.status === "pending" ? "در انتظار" : recipient.status === "sent_reported" ? "اقدام اپراتور ثبت شد" : skipLabel[recipient.skipReason || ""] || "کنارگذاشته‌شده"}</Badge></div>
        <p className="s4-muted">{recipient.companyName || "بدون شرکت"}{recipient.skipReason ? ` · ${skipLabel[recipient.skipReason] || recipient.skipReason}` : ""}</p>
        {recipient.status === "pending" && campaign.status === "active" && <Button size="small" disabled={busy} onClick={() => void openDraft(recipient.recipientId)}><Send size={14}/> آماده‌سازی این پیام</Button>}
      </li>)}</ul>
    </div>}
  </Modal>;
}

"use client";

import { MessageSquare } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import type { Lead, Session } from "@/types/crm";
import { Button, Empty, Failure, Heading, Loading, Modal, PanelHead, json, reason, request, useRemote, type OnToast } from "./ui";

type Template = { id: string; title: string; body: string; active: number | string };
type TemplateResponse = { data: Template[]; providerAvailable: boolean };

export function SmsCenter({ session, toast }: { session: Session; toast: OnToast }) {
  const [revision, setRevision] = useState(0);
  const [id, setId] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const requestId = useRef("");
  const templates = useRemote<TemplateResponse>(process.env.NEXT_PUBLIC_PHP === "1" ? "/api/sms/templates" : null, revision);
  const reset = () => { requestId.current = ""; setId(""); setTitle(""); setBody(""); setActive(true); };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      if (!id && !requestId.current) requestId.current = crypto.randomUUID();
      await request("/api/sms/templates", json(id ? "PATCH" : "POST", { id, title, body, active, requestId: requestId.current }));
      reset(); setRevision((value) => value + 1); toast("قالب ذخیره شد.");
    } catch (error) { toast(reason(error), "error"); }
    finally { setBusy(false); }
  };
  return <div className="page-stack"><Heading title="مرکز پیامک" subtitle="مدیریت قالب‌ها و آماده‌سازی پیام"/>
    <section className="panel s4-panel"><PanelHead title="قالب‌های پیامک" icon={<MessageSquare size={19}/>}/>
      <div className="s4-notice">پیام‌های تکی در برنامه پیامک گوشی آماده می‌شوند و ارسال نهایی را خودتان انجام می‌دهید. ارسال گروهی خودکار و گزارش تحویل در دسترس نیست.</div>
      {process.env.NEXT_PUBLIC_PHP !== "1" && <p>این بخش به بک‌اند PHP نیاز دارد.</p>}
      {templates.loading && <Loading/>}{templates.error && <Failure message={templates.error} retry={templates.reload}/>}
      {templates.data && !templates.data.data.length && <Empty title="قالبی ثبت نشده است"/>}
      {templates.data && <ul className="s4-list">{templates.data.data.map((template) => <li className="s4-item" key={template.id}><strong>{template.title}</strong> · {Number(template.active) ? "فعال" : "غیرفعال"}<p>{template.body}</p>{session.rights.manage && <Button size="small" onClick={() => { setId(template.id); setTitle(template.title); setBody(template.body); setActive(Boolean(Number(template.active))); }}>ویرایش</Button>}</li>)}</ul>}
      {session.rights.manage && <form className="s4-form" onSubmit={save}>
        <h3>{id ? "ویرایش قالب" : "قالب جدید"}</h3>
        <label className="field">عنوان<input className="input" required maxLength={150} value={title} onChange={(event) => { requestId.current = ""; setTitle(event.target.value); }}/></label>
        <label className="field">متن<textarea className="input" required maxLength={2000} value={body} onChange={(event) => { requestId.current = ""; setBody(event.target.value); }}/></label>
        <small>متغیرهای مجاز: {"{{name}}"} و {"{{company}}"}</small>
        <label><input type="checkbox" checked={active} onChange={(event) => { requestId.current = ""; setActive(event.target.checked); }}/> فعال</label>
        <div className="s4-row"><Button kind="primary" type="submit" disabled={busy || !title.trim() || !body.trim()}>ذخیره قالب</Button>{id && <Button onClick={reset}>انصراف از ویرایش</Button>}</div>
      </form>}
    </section>
  </div>;
}

export function SmsComposer({ lead, close }: { lead: Lead; close: () => void }) {
  const [message, setMessage] = useState("");
  const phone = (lead.mobilePhone || "").replace(/[۰-۹٠-٩]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit) >= 0 ? "۰۱۲۳۴۵۶۷۸۹".indexOf(digit) : "٠١٢٣٤٥٦٧٨٩".indexOf(digit))).replace(/[\s()-]/g, "");
  const validPhone = /^\+?[0-9]{8,15}$/.test(phone);
  const templates = useRemote<TemplateResponse>(process.env.NEXT_PUBLIC_PHP === "1" ? "/api/sms/templates" : null);
  const select = (id: string) => {
    const template = templates.data?.data.find((item) => item.id === id && Number(item.active));
    if (template) setMessage(template.body.replaceAll("{{name}}", lead.fullName).replaceAll("{{company}}", lead.companyName || ""));
  };
  return <Modal title="آماده‌سازی پیامک" subtitle={lead.fullName} onClose={close} footer={<Button onClick={close}>بستن</Button>}>
    <div className="s4-form"><div className="s4-notice">برنامه پیامک گوشی باز می‌شود؛ پیش از ارسال، گیرنده و متن را بررسی کنید. سامانه از ارسال یا تحویل پیام مطلع نمی‌شود.</div>
      {templates.error && <Failure message={templates.error} retry={templates.reload}/>}
      <label className="field">قالب<select className="input" defaultValue="" onChange={(event) => select(event.target.value)}><option value="">متن دلخواه</option>{templates.data?.data.filter((item) => Number(item.active)).map((template) => <option key={template.id} value={template.id}>{template.title}</option>)}</select></label>
      <label className="field">متن پیام<textarea className="input" value={message} maxLength={2000} onChange={(event) => setMessage(event.target.value)}/></label>
      <small>{message.length} نویسه · گیرنده: {lead.mobilePhone || "شماره همراه ثبت نشده است"}</small>
      {validPhone && message.trim() ? <a className="btn btn-primary" href={`sms:${phone}?body=${encodeURIComponent(message)}`}>باز کردن پیام در گوشی</a> : <p>برای باز کردن پیامک، شماره همراه معتبر و متن پیام لازم است.</p>}
    </div>
  </Modal>;
}

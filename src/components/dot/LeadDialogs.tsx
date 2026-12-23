"use client";

import { Archive, ArchiveRestore, ArrowLeft, ArrowRight, Building2, CalendarClock, Check, ClipboardList, ContactRound, Copy, FileText, Fingerprint, History, MessageSquare, MessageSquarePlus, Phone, PhoneCall, Plus, Send, SquarePen, UserRoundCheck } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { dialPhone, displayDate, faNumber, formatJalaliDate, isUuid, normalizeDay, toPersianDigits } from "@/lib/jalali";
import { cleanName, columns, entityField, entityTypes, fieldLabel, leadTitle, roles, stageForOutcome, stageLabel, stages, type Comment, type Field, type Lead, type Report, type Role, type Session, type User } from "@/types/crm";
import { DateBadge } from "./Dashboard";
import JalaliPicker from "./JalaliPicker";
import { Avatar, Badge, Button, Empty, Failure, Hint, IconButton, Loading, Modal, Stage, json, reason, request, useRemote, type OnToast } from "./ui";
import { CaseExtras, useUnsavedGuard } from "./CaseExtras";
import { SmsComposer } from "./SmsCenter";

const groups = [
  { title: "اطلاعات تماس", icon: ContactRound, keys: ["trackingCode", "fullName", "mobilePhone", "position", "companyName", "companyAddress", "landlinePhone", "leadSource", "province", "city"] },
  { title: "مشخصات پروژه", icon: Building2, keys: ["projectAddress", "projectStage", "projectUsage", "floorsCount", "unitsCount", "areaSqm", "neededProduct", "paymentTerms", "description"] },
  { title: "اطلاعات پیگیری", icon: CalendarClock, keys: ["contactStage", "priority", "nextAction", "nextActionDate", "notes", "lostReason"] },
] satisfies { title: string; icon: typeof ContactRound; keys: Field[] }[];
const multiline = new Set<Field>(["description", "notes", "lostReason", "projectAddress", "companyAddress"]);
const detailPhone = (item: Lead) => dialPhone(item.mobilePhone) || dialPhone(item.landlinePhone);

type Common = { close: () => void; toast: OnToast; saved: () => void };

export function Dossier({ id, session, revision, close, edit, follow, toast, saved }: Common & { id: string; session: Session; revision: number; edit: (lead: Lead) => void; follow: (lead: Lead) => void }) {
  const [view, setView] = useState("data");
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [chatBump, setChatBump] = useState(0);
  const [showSms, setShowSms] = useState(false);
  const [past, setPast] = useState<{ page: number; rows: Report[]; more: boolean } | null>(null);
  const response = useRemote<{ data: Lead; followups: Report[]; hasMore: boolean }>(`/api/leads/${id}`, revision);
  const config = session.settings.config;
  const hiddenSet = new Set(config.columns.hidden);
  const lead = response.data?.data;
  const archived = lead?.status === "archived";
  const history = past?.rows ?? response.data?.followups ?? [];
  const more = past ? past.more : !!response.data?.hasMore;
  const direct = lead ? detailPhone(lead) : null;
  const mobile = dialPhone(lead?.mobilePhone);

  const updateArchive = async () => {
    if (!lead) return;
    setPending(true); setError("");
    try {
      const res = archived ? await request<{ message: string }>("/api/leads/batch", json("POST", { action: "restore", ids: [id] })) : await request<{ message: string }>(`/api/leads/${id}`, { method: "DELETE" });
      toast(res.message); saved(); close();
    } catch (err) { setError(reason(err)); } finally { setPending(false); }
  };

  const loadHistory = async () => {
    setPending(true); setError("");
    const page = (past?.page || 1) + 1;
    try {
      const next = await request<{ followups: Report[]; hasMore: boolean }>(`/api/leads/${id}?page=${page}`);
      setPast({ page, rows: [...history, ...next.followups.filter((row) => !history.some((p) => p.id === row.id))], more: next.hasMore });
    } catch (err) { setError(reason(err)); } finally { setPending(false); }
  };

  const showChat = config.modules.dossierChat;
  const showComments = config.modules.reportComments;

  return <Modal title={lead ? leadTitle(lead) : "پرونده لید"} subtitle={lead ? (lead.companyName || "اطلاعات و سابقه ارتباط") : undefined} icon={<ContactRound size={21}/>} wide onClose={close} busy={pending} footer={showChat && view === "chat" && lead ? <ChatComposer leadId={id} onSent={() => setChatBump((n) => n + 1)} /> : undefined}>
    {(error || response.error) && <Failure message={error || response.error} retry={response.error ? response.reload : undefined}/>}
    {!lead && !response.error && <Loading/>}
    {lead && <div className="dialog-stack">
      <div className="dossier-toolbar">
        <div className="dossier-pills">
          <Stage stage={lead.contactStage} status={lead.status}/>
          {lead.trackingCode && <Badge tone="slate"><bdi dir="ltr">{lead.trackingCode}</bdi></Badge>}
          {lead.priority && <Badge tone={lead.priority === "فوری" ? "orange" : "slate"}>اولویت {lead.priority}</Badge>}
        </div>
        <div className="dossier-actions">
          {direct && !archived && <a className="btn btn-secondary btn-small" href={`tel:${direct}`}><Phone size={15}/> تماس</a>}
          {mobile && !archived && session.rights.sms && <IconButton label="آماده‌سازی پیامک" onClick={() => setShowSms(true)}><MessageSquare size={16}/></IconButton>}
          {!archived && <Button size="small" onClick={() => edit(lead)}><SquarePen size={15}/> ویرایش</Button>}
          {!archived && <Button size="small" kind="primary" onClick={() => follow(lead)}><PhoneCall size={15}/> ثبت پیگیری</Button>}
        </div>
      </div>
      {confirm ? <div className="archive-confirm"><div><strong>{archived ? "بازیابی پرونده" : "بایگانی پرونده"}</strong><p>شناسه، اطلاعات و همه گزارش‌های این پرونده حفظ می‌شوند.</p></div><div><Button size="small" onClick={() => setConfirm(false)} disabled={pending}>انصراف</Button><Button size="small" kind={archived ? "primary" : "danger"} onClick={updateArchive} disabled={pending}>تأیید</Button></div></div> : null}
      <div className="dossier-summary"><div><span className="mini-icon tone-violet"><CalendarClock size={18}/></span><span><small>اقدام بعدی</small><strong>{lead.nextAction || "تعیین نشده"}</strong></span><DateBadge lead={lead} relative/></div><div><span className="mini-icon tone-teal"><UserRoundCheck size={18}/></span><span><small>مسئول پرونده</small><strong>{cleanName(lead.assigneeName) || "بدون مسئول"}</strong></span></div></div>
      <div className="tabs dialog-tabs">
        <button type="button" className={view === "data" ? "tab-active" : ""} onClick={() => setView("data")} aria-pressed={view === "data"}><FileText size={16}/> اطلاعات پرونده</button>
        <button type="button" className={view === "history" ? "tab-active" : ""} onClick={() => setView("history")} aria-pressed={view === "history"}><History size={16}/> تاریخچه پیگیری</button>
        {showChat && <button type="button" className={view === "chat" ? "tab-active" : ""} onClick={() => setView("chat")} aria-pressed={view === "chat"}><MessageSquare size={16}/> گفتگوی تیم</button>}
      </div>
      {showChat && view === "chat" ? <ChatThread leadId={id} revision={revision + chatBump} session={session} /> : view === "data" ? <>
        {groups.map((group) => {
          const visibleKeys = group.keys.filter((k) => !hiddenSet.has(k));
          if (!visibleKeys.length) return null;
          return <section key={group.title} className="dossier-group"><h3><group.icon size={17}/>{group.title}</h3><dl>{visibleKeys.map((key) => <div key={key} className={multiline.has(key) ? "wide-field" : ""}><dt>{fieldLabel(key, config)}</dt><dd>{lead[key] ? (key.endsWith("Phone") ? <bdi dir="ltr">{toPersianDigits(lead[key])}</bdi> : key === "nextActionDate" ? formatJalaliDate(lead[key]) : lead[key]) : <span className="muted">—</span>}</dd></div>)}</dl></section>;
        })}
        <div className="dossier-id">
          <div>
            <Fingerprint size={15} />
            <span>شناسه یکتای پرونده (UUID)</span>
            <code dir="ltr">{lead.id}</code>
            <IconButton label="کپی شناسه" onClick={async () => { try { await navigator.clipboard.writeText(lead.id); toast("شناسه پرونده کپی شد."); } catch { toast("کپی خودکار انجام نشد.", "error"); } }}><Copy size={15}/></IconButton>
          </div>
          {session.rights.archive && !confirm && <Button size="small" onClick={() => setConfirm(true)}>{archived ? <ArchiveRestore size={16}/> : <Archive size={16}/>} {archived ? "بازیابی" : "بایگانی پرونده"}</Button>}
        </div>
      </> : <><div className="timeline">{history.length ? history.map((report) => <article key={report.id}><span className="timeline-icon tone-violet"><PhoneCall size={15}/></span><div><header><strong>{report.callOutcome}</strong><time>{displayDate(report.createdAt)}</time></header><small>{cleanName(report.userName) || "کارشناس"}{report.stageAtTime ? ` · ${stageLabel(report.stageAtTime)}` : ""}</small>{report.notes && <p>{report.notes}</p>}{(report.nextAction || report.nextActionDate) && <div className="timeline-next"><CalendarClock size={15}/> {report.nextAction || "موعد بعدی"}<span>{formatJalaliDate(report.nextActionDate)}</span></div>}{showComments && <ReportComments leadId={id} reportId={report.id} revision={revision} />}</div></article>) : <Empty title="گزارشی ثبت نشده است" text="با ثبت اولین پیگیری، سابقه این پرونده آغاز می‌شود." icon={<ClipboardList size={24}/>}/>} {more && <Button onClick={loadHistory} disabled={pending}>مشاهده گزارش‌های قدیمی‌تر</Button>}</div><CaseExtras lead={lead} session={session} revision={revision} onChanged={saved} toast={toast}/></>}
    {showSms && <SmsComposer lead={lead} session={session} toast={toast} close={() => setShowSms(false)}/>}
    </div>}
  </Modal>;
}

export function LeadForm({ lead, session, team, close, done }: { lead?: Lead; session: Session; team: User[]; close: () => void; done: (lead: Lead, message: string) => void }) {
  const config = session.settings.config;
  const hiddenSet = new Set(config.columns.hidden);
  const requiredSet = new Set(config.columns.required);
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Partial<Record<Field | "assignedTo" | "accountType" | "id", string>>>({});
  const formDirty = Object.keys(draft).length > 0;
  useUnsavedGuard(formDirty);
  const requestClose = () => { if (formDirty && !window.confirm("تغییرات ذخیره‌نشده از بین می‌روند. از فرم خارج می‌شوید؟")) return; close(); };
  const [busy, setBusy] = useState(false);
  const [entityTouched, setEntityTouched] = useState(false);
  const [error, setError] = useState("");
  const update = (key: Field | "assignedTo" | "accountType" | "id", value: string) => setDraft((current) => ({ ...current, [key]: value }));
  const value = (key: Field | "assignedTo" | "accountType" | "id") => draft[key] ?? (key === "id" ? "" : lead?.[key] ?? "");
  const entityChoice = value("accountType");
  const suggested = entityChoice === entityTypes[0] || entityChoice === entityTypes[1] ? entityChoice : value("companyName").trim() ? entityTypes[1] : entityTypes[0];
  const members = team.filter((member) => member.status === "active" || member.id === lead?.assignedTo);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const changed = Object.fromEntries(Object.entries(draft).filter(([key, val]) => val.trim() !== (key === "id" ? "" : (lead?.[key as Field | "assignedTo" | "accountType"] ?? ""))));
    if (lead && !Object.keys(changed).length) { setError("هنوز تغییری برای ذخیره ایجاد نشده است."); return; }
    if (!lead && !columns.some(([key]) => value(key).trim())) { setError("حداقل یکی از فیلدهای پرونده را تکمیل کنید."); return; }
    if (!lead && draft.id?.trim() && !isUuid(draft.id.trim())) { setError("قالب UUID اختصاصی معتبر نیست."); return; }
    for (const reqKey of requiredSet) {
      if (hiddenSet.has(reqKey)) continue;
      if (!value(reqKey as Field).trim()) {
        setError(`تکمیل فیلد «${fieldLabel(reqKey, config)}» طبق تنظیمات مدیرعامل الزامی است.`);
        return;
      }
    }
    setBusy(true); setError("");
    try {
      const res = await request<{ data: Lead; message: string }>(lead ? `/api/leads/${lead.id}` : "/api/leads", json(lead ? "PUT" : "POST", { ...changed, ...(lead ? { version: lead.updatedAt } : {}) }));
      done(res.data, res.message);
    } catch (err) { setError(reason(err)); } finally { setBusy(false); }
  };

  const active = groups[step];
  const dropdownFor = (key: Field): string[] | null => {
    if (key === "contactStage") return config.forms.contactStages;
    if (key === "priority") return config.forms.priorities;
    if (key === "projectStage") return config.forms.projectStages;
    if (key === "projectUsage") return config.forms.projectUsages;
    return null;
  };

  return <Modal title={lead ? "ویرایش پرونده" : "ثبت پرونده جدید"} subtitle={lead ? leadTitle(lead) : "هر بخش را اکنون یا بعداً تکمیل کنید."} icon={lead ? <SquarePen size={21}/> : <Plus size={23}/>} onClose={requestClose} wide busy={busy} footer={<><Button onClick={requestClose} disabled={busy}>انصراف</Button>{step < 2 && <Button kind="soft" onClick={() => setStep(step + 1)} disabled={busy}>بخش بعدی <ArrowLeft size={15}/></Button>}<Button type="submit" form="lead-entry" kind="primary" disabled={busy}><Check size={17}/>{busy ? "در حال ذخیره…" : lead ? "ذخیره تغییرات" : "ثبت پرونده"}</Button></>}>
    <form id="lead-entry" onSubmit={save} className="dialog-stack">
      {error && <Failure message={error}/>}
      <div className="step-strip" aria-label="بخش‌های پرونده">{groups.map((group, i) => <button type="button" key={group.title} className={i === step ? "step-active" : ""} aria-pressed={i === step} onClick={() => setStep(i)}><group.icon size={17}/><span>{group.title}</span></button>)}</div>
      <div className="field-grid">
        {step === 0 && !hiddenSet.has("accountType") && (
          <label className="field">
            <span>{fieldLabel(entityField[0], config)}</span>
            <select className="input" value={suggested} onChange={(event) => { setEntityTouched(true); update("accountType", event.target.value); }}>
              <option value={entityTypes[0]}>{entityTypes[0]}</option>
              <option value={entityTypes[1]}>{entityTypes[1]}</option>
            </select>
            <small className="field-hint">{entityTouched ? "نوع انتخابی شما حفظ می‌شود." : "با وارد کردن نام شرکت، نوع حقوقی پیشنهاد می‌شود."}</small>
          </label>
        )}
        {step === 0 && !lead && config.excel.allowCustomUuidOnCreate && (
          <label className="field">
            <span>UUID اختصاصی (اختیاری)</span>
            <div className="row-icons" style={{ gap: 6 }}>
              <input className="input" dir="ltr" value={value("id")} onChange={(e) => update("id", e.target.value)} placeholder="خالی = تولید خودکار UUID v4" />
              <Button size="small" kind="soft" onClick={() => update("id", crypto.randomUUID())}>تولید</Button>
            </div>
          </label>
        )}
        {active.keys.filter((k) => !hiddenSet.has(k)).map((key) => {
          const list = dropdownFor(key);
          const title = fieldLabel(key, config);
          const isReq = requiredSet.has(key);
          const current = value(key);
          if (key === "nextActionDate") {
            return (
              <div key={key} className="field">
                <span>{title}{isReq ? " *" : ""}</span>
                <JalaliPicker value={current} label={title} onChange={(next) => update(key, next)} />
              </div>
            );
          }
          return <label key={key} className={`field${multiline.has(key) ? " field-wide" : ""}`}><span>{title}{isReq ? " *" : ""}</span>
            {key === "companyName" ? <input className="input" value={current} onChange={(event) => { update(key, event.target.value); if (!entityTouched && !value("accountType")) update("accountType", event.target.value.trim() ? entityTypes[1] : entityTypes[0]); }}/> : list ? <select className="input" value={current} onChange={(event) => update(key, event.target.value)}><option value="">انتخاب نشده</option>{current && !list.includes(current) && <option>{current}</option>}{list.map((option) => <option key={option} value={option}>{key === "contactStage" ? stageLabel(option) : option}</option>)}</select> : multiline.has(key) ? <textarea className="input" rows={2} value={current} maxLength={8000} onChange={(event) => update(key, event.target.value)}/> : <input className="input" value={current} onChange={(event) => update(key, event.target.value)} dir={key.endsWith("Phone") || key === "trackingCode" ? "auto" : undefined} inputMode={key.endsWith("Phone") ? "tel" : undefined} placeholder={key === "trackingCode" && !lead ? `خودکار با پیشوند ${config.excel.trackingPrefix}` : undefined} maxLength={key === "trackingCode" ? 120 : 8000}/>}
          </label>;
        })}
        {step === 2 && session.rights.assign && <label className="field"><span>مسئول پیگیری</span><select className="input" value={value("assignedTo")} onChange={(event) => update("assignedTo", event.target.value)}><option value="">بدون مسئول</option>{members.map((member) => <option key={member.id} value={member.id}>{cleanName(member.name)}{member.status !== "active" ? " (غیرفعال)" : ""}</option>)}</select></label>}
      </div>
    </form>
  </Modal>;
}

export function FollowupDialog({ lead, session, close, saved, toast }: Common & { lead: Lead; session: Session }) {
  const formsCfg = session.settings.config.forms;
  const stageOptions = formsCfg.contactStages;
  const outcomeOptions = formsCfg.callOutcomes;
  const actionPresets = formsCfg.quickActions;

  const [step, setStep] = useState(0);
  const [outcome, setOutcome] = useState("");
  const [stage, setStage] = useState(lead.contactStage || "");
  const [notes, setNotes] = useState("");
  const [lost, setLost] = useState(lead.lostReason || "");
  const [plan, setPlan] = useState(true);
  const [action, setAction] = useState("");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [requestId] = useState(() => crypto.randomUUID());
  const closed = stage === stages[5] || stage === stages[6];
  const needDate = session.settings.requireFollowupDate && !closed;
  const direct = detailPhone(lead);
  const updateStage = (value: string) => { setStage(value); if (value === stages[5] || value === stages[6]) setPlan(false); else if (session.settings.requireFollowupDate) setPlan(true); };
  const progress = async () => {
    setError("");
    if (step === 0) {
      if (!outcome) { setError("ابتدا نتیجه تماس را انتخاب کنید."); return; }
      if (stage === stages[6] && !lost.trim()) { setError("دلیل از دست رفتن مشتری را وارد کنید."); return; }
    }
    if (step === 1 && plan) {
      if (!date.trim() && !action.trim() && !needDate) { setError("اقدام بعدی را بنویسید یا گزینهٔ زمان‌بندی را بردارید."); return; }
      if ((needDate && !date.trim()) || (date.trim() && !normalizeDay(date))) { setError("تاریخ اقدام را به‌صورت معتبر وارد کنید."); return; }
      if (date.trim() && !action.trim()) { setError("اقدام بعدی را وارد کنید."); return; }
    }
    if (step < 2) { setStep(step + 1); return; }
    setBusy(true);
    try {
      const res = await request<{ message: string }>(`/api/leads/${lead.id}/followup`, json("POST", { requestId, callOutcome: outcome, stageAtTime: stage, notes, lostReason: lost, nextAction: plan ? action : "", nextActionDate: plan ? date : "" }));
      toast(res.message); saved(); close();
    } catch (err) { setError(reason(err)); } finally { setBusy(false); }
  };
  return <Modal title="ثبت گزارش پیگیری" subtitle={leadTitle(lead)} icon={<PhoneCall size={20}/>} onClose={close} busy={busy} footer={<><Button disabled={busy} onClick={() => { if (!step) close(); else { setStep(step - 1); setError(""); } }}>{step ? <><ArrowRight size={15}/> مرحله قبل</> : "انصراف"}</Button><Button disabled={busy} kind="primary" onClick={progress}>{step === 2 ? <><Check size={17}/> {busy ? "در حال ثبت…" : "ثبت نهایی گزارش"}</> : <>ادامه <ArrowLeft size={16}/></>}</Button></>}>
    <div className="dialog-stack">
      <div className="step-strip report-steps">{["نتیجه تماس", "اقدام بعدی", "مرور و ثبت"].map((name, index) => <span key={name} className={step === index ? "step-active" : step > index ? "step-done" : ""}><i>{step > index ? <Check size={13}/> : faNumber(index + 1)}</i>{name}</span>)}</div>
      {error && <Failure message={error}/>}
      {step === 0 && <>
        {direct && <div className="call-strip"><Avatar name={leadTitle(lead)} tone="violet"/><span><strong>{leadTitle(lead)}</strong><small dir="ltr">{toPersianDigits(direct)}</small></span><a href={`tel:${direct}`} className="btn btn-secondary btn-small"><Phone size={15}/> تماس مستقیم</a></div>}
        <fieldset className="outcomes"><legend>نتیجه تماس <span>*</span></legend><div>{outcomeOptions.map((item) => <label className={`outcome-option${outcome === item ? " option-selected" : ""}`} key={item}><input type="radio" name="outcome" checked={outcome === item} onChange={() => { setOutcome(item); if (stageForOutcome[item]) updateStage(stageForOutcome[item]); else if (stage === stages[5] || stage === stages[6]) { updateStage(lead.contactStage || ""); } }}/>{item}</label>)}</div></fieldset>
        <label className="field">مرحله ارتباط<select className="input" value={stage} onChange={(e) => updateStage(e.target.value)}><option value="">بدون تعیین مرحله</option>{stage && !stageOptions.includes(stage) && <option>{stage}</option>}{stageOptions.map((item) => <option key={item} value={item}>{stageLabel(item)}</option>)}</select></label>
        {stage === stages[6] && <label className="field">دلیل از دست رفتن مشتری <input className="input" maxLength={2000} value={lost} onChange={(e) => setLost(e.target.value)} placeholder="مثلاً عدم توافق بر سر قیمت"/></label>}
        <label className="field">خلاصه مکالمه<textarea rows={3} className="input" value={notes} maxLength={8000} onChange={(e) => setNotes(e.target.value)} placeholder="نیاز مشتری، توافق‌ها و نکات مهم تماس..."/></label>
      </>}
      {step === 1 && <>
        <label className="toggle-row"><span><strong>برای ادامه ارتباط زمان‌بندی شود</strong><small>{needDate ? "این گزینه در تنظیمات سازمان الزامی است." : "اقدام و موعد بعدی را برای صف پیگیری مشخص کنید."}</small></span><input type="checkbox" role="switch" checked={plan} disabled={needDate} onChange={(e) => setPlan(e.target.checked)}/></label>
        {plan ? <>
          <label className="field">اقدام بعدی<input className="input" value={action} maxLength={2000} onChange={(e) => setAction(e.target.value)} placeholder="مثلاً بررسی تأیید پیش‌فاکتور"/></label>
          <div className="preset-row">{actionPresets.map((item) => <Button size="small" kind="soft" key={item} onClick={() => setAction(item)}>{item}</Button>)}</div>
          <div className="field">
            <span>موعد اقدام بعدی {needDate ? "(الزامی)" : "(اختیاری)"}</span>
            <JalaliPicker value={date} label="موعد اقدام بعدی" onChange={setDate} />
          </div>
        </> : <Hint>موعد قبلی از صف اقدام خارج می‌شود. می‌توانید بعداً موعد تازه‌ای ثبت کنید.</Hint>}
      </>}
      {step === 2 && <div className="review-card"><h3><ClipboardList size={19}/> مرور گزارش</h3><dl><div><dt>نتیجه تماس</dt><dd>{outcome}</dd></div><div><dt>مرحله پرونده</dt><dd>{stageLabel(stage)}</dd></div><div><dt>اقدام بعدی</dt><dd>{plan && action ? action : "بدون اقدام"}</dd></div><div><dt>موعد بعدی</dt><dd>{plan && date ? formatJalaliDate(date) : "بدون موعد"}</dd></div>{notes && <div><dt>یادداشت</dt><dd>{notes}</dd></div>}</dl></div>}
    </div>
  </Modal>;
}

const commentTime = (value: string) => new Intl.DateTimeFormat("fa-IR", { timeZone: "Asia/Tehran", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(value));

function useComments(leadId: string, revision: number) {
  const res = useRemote<{ data: Comment[] }>(`/api/leads/${leadId}/comments`, revision);
  return { comments: res.data?.data || [], error: res.error, reload: res.reload };
}

function ReportComments({ leadId, reportId, revision }: { leadId: string; reportId: string; revision: number }) {
  const [bump, setBump] = useState(0);
  const { comments } = useComments(leadId, revision + bump);
  const [open, setOpen] = useState(false);
  const list = comments.filter((comment) => comment.reportId === reportId);
  return <div className="report-comments">
    <button type="button" className={`comment-toggle${list.length ? " has-comments" : ""}`} onClick={() => setOpen(!open)} aria-expanded={open}><MessageSquarePlus size={15}/> {list.length ? `${faNumber(list.length)} یادداشت` : "افزودن یادداشت"}</button>
    {open && <div className="comment-thread"><CommentComposer leadId={leadId} reportId={reportId} done={() => setBump((count) => count + 1)} />{list.map((comment) => <CommentBubble key={comment.id} comment={comment} />)}</div>}
  </div>;
}

function ChatThread({ leadId, revision, session }: { leadId: string; revision: number; session: Session }) {
  const [bump, setBump] = useState(0);
  const { comments, error, reload } = useComments(leadId, revision + bump);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = setInterval(() => setBump((value) => value + 1), 15000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [comments.length]);
  return <div className="chat-wrap">
    {error ? <Failure message={error} retry={reload}/> : !comments.length ? <Empty title="گفتگو آغاز نشده است" text="مدیر و کارشناس می‌توانند برای هماهنگی تماس یا تخصیص، پیام بگذارند." icon={<MessageSquare size={24}/>}/> : <div className="chat-scroll">{comments.map((comment) => <CommentBubble key={comment.id} comment={comment} mine={comment.userRole === session.user.role && comment.userName === session.user.name} />)}<div ref={end}/></div>}
    <p className="chat-hint">پیام‌ها برای همه اعضای این پرونده نمایش داده می‌شود؛ گزارش تماس در تب تاریخچه ثبت می‌شود.</p>
  </div>;
}

function CommentBubble({ comment, mine = false }: { comment: Comment; mine?: boolean }) {
  return <div className={`chat-bubble${mine ? " mine" : ""}`}><div className="bubble-head"><Avatar name={cleanName(comment.userName) || "سامانه"} size="small"/><span><strong>{cleanName(comment.userName) || "سامانه"}</strong><small>{comment.userRole ? roles[comment.userRole as Role] : "عضو تیم"}</small></span><time>{commentTime(comment.createdAt)}</time></div><p>{comment.body}</p></div>;
}

function CommentComposer({ leadId, reportId, done }: { leadId: string; reportId?: string | null; done: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true); setError("");
    try { await request(`/api/leads/${leadId}/comments`, json("POST", { body: text, reportId })); setText(""); done(); }
    catch (err) { setError(reason(err)); } finally { setBusy(false); }
  };
  return <div className="chat-composer">{error && <Failure message={error}/>}<textarea rows={2} className="input" value={text} maxLength={2000} placeholder="یادداشت یا پیام خود را بنویسید..." onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send(); } }}/><div className="composer-actions"><small>Ctrl + Enter برای ارسال</small><Button size="small" kind="primary" onClick={send} disabled={busy || !text.trim()}><Send size={15}/>{busy ? "در حال ارسال…" : "ارسال"}</Button></div></div>;
}

function ChatComposer({ leadId, onSent }: { leadId: string; onSent?: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true); setError("");
    try { await request(`/api/leads/${leadId}/comments`, json("POST", { body: text })); setText(""); onSent?.(); }
    catch (err) { setError(reason(err)); } finally { setBusy(false); }
  };
  return <div className="chat-composer footer-composer">{error && <Failure message={error}/>}<textarea rows={1} className="input" value={text} maxLength={2000} placeholder="پیام برای تیم این پرونده..." onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}/><Button kind="primary" onClick={send} disabled={busy || !text.trim()}><Send size={16}/>{busy ? "ارسال…" : "ارسال"}</Button></div>;
}

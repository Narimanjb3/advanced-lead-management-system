"use client";

import { Archive, ArrowLeft, BarChart3, CalendarClock, Check, CircleAlert, Columns3, ContactRound, FileSpreadsheet, Fingerprint, History, LayoutGrid, ListChecks, ListFilter, Palette, Plus, Settings2, ShieldCheck, SquarePen, UserRoundCheck, UserRoundCog, UsersRound } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ReportsPanel } from "@/components/dot/ReportsPanel";
import { ManagementReports } from "@/components/dot/ManagementReports";
import { PersonalActivityWorkspace } from "@/components/dot/PersonalActivityWorkspace";
import { TeamAccessManager } from "@/components/dot/TeamAccessManager";
import { displayDate, faNumber } from "@/lib/jalali";
import { cleanName, roles, stageLabel, type Activity, type Dashboard, type Role, type Session, type Settings, type User, type WorkspaceConfig } from "@/types/crm";
import { TrendChart } from "./Dashboard";
import { ColumnsExcelControl, DesignControl, FormsControl, ModulesControl, UuidControl } from "./SystemControls";
import { Avatar, Badge, Button, Empty, Failure, Heading, Hint, IconButton, Loading, Modal, Pager, PanelHead, json, reason, request, useRemote, type OnToast } from "./ui";

const eventGroups = [["", "همه عملیات"], ["lead", "پرونده و تخصیص"], ["report", "ثبت پیگیری"], ["excel", "اکسل و داده"], ["admin", "اعضا و مجوزها"]];
const eventIcon = (kind: string) => kind.startsWith("excel") ? FileSpreadsheet : kind.startsWith("report") ? CalendarClock : kind.startsWith("team") || kind.startsWith("settings") ? ShieldCheck : ContactRound;
const eventTone = (kind: string) => kind.startsWith("excel") ? "teal" : kind.startsWith("report") ? "blue" : kind.startsWith("team") || kind.startsWith("settings") ? "violet" : "slate";
const activityState = (state: unknown) => state === "failed" ? ["ناموفق", "rose"] : state === "review" ? ["نیاز به بررسی", "orange"] : ["ثبت شده", "green"];
const rowDate = (value: string) => `${displayDate(value)} · ${new Intl.DateTimeFormat("fa-IR", { timeZone: "Asia/Tehran", hour: "2-digit", minute: "2-digit" }).format(new Date(value))}`;
const metaLabels: Record<string, string> = { total: "کل ردیف‌ها", inserted: "ورود جدید", updated: "به‌روزرسانی", skipped: "ردشده", errors: "خطا", unchanged: "بدون تغییر", count: "تعداد پرونده‌ها", unassigned: "برداشت مسئولیت" };

export function ActivityPanel({ revision, kind, title = "سوابق عملیات", compact = false, openLead, canAdmin = false }: { revision: number; kind?: string; title?: string; compact?: boolean; openLead?: (id: string) => void; canAdmin?: boolean }) {
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<Activity | null>(null);
  const query = new URLSearchParams({ page: String(page), kind: kind ?? filter, limit: compact ? "5" : "10" });
  const result = useRemote<{ data: Activity[]; pagination: { page: number; limit: number; total: number; totalPages: number } }>(`/api/activity?${query}`, revision);
  return <section className="panel activity-panel"><PanelHead title={title} subtitle={compact ? "زمان اجرا، نتیجه و نام ثبت‌کننده" : "رویدادهای ثبت‌شده، با امکان فیلتر و مشاهده جزئیات"} icon={<History size={19}/>} action={kind === undefined ? <label className="activity-filter"><ListFilter size={16}/><select className="input" aria-label="نوع عملیات" value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }}>{eventGroups.filter(([key]) => canAdmin || key !== "admin").map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label> : undefined}/>
    {result.error ? <div className="panel-pad"><Failure message={result.error} retry={result.reload}/></div> : !result.data ? <Loading/> : !result.data.data.length ? <Empty title="هنوز رویدادی در این بخش ثبت نشده است" text="پس از انجام عملیات، نتیجه و جزئیات آن اینجا نمایش داده می‌شود." icon={<History size={22}/>}/> : <div className="event-list">{result.data.data.map((event) => {
      const Icon = eventIcon(event.kind);
      const [state, tone] = activityState(event.meta?.state);
      return <button type="button" key={event.id} className="event-row" onClick={() => setDetail(event)}><span className={`mini-icon tone-${eventTone(event.kind)}`}><Icon size={18}/></span><span className="event-main"><strong>{event.label}</strong><small dir="auto">{event.detail || "—"}</small></span><span className="event-who"><strong>{cleanName(event.actorName) || "سامانه"}</strong><small>{rowDate(event.createdAt)}</small></span><Badge tone={tone} dot>{state}</Badge><ArrowLeft size={15} className="event-arrow"/></button>;
    })}</div>}
    {!!result.data?.pagination.total && <Pager {...result.data.pagination} onPage={setPage}/>}
    {detail && <Modal title={detail.label} subtitle={rowDate(detail.createdAt)} icon={<History size={20}/>} onClose={() => setDetail(null)} footer={<><Button onClick={() => setDetail(null)}>بستن</Button>{detail.leadId && openLead && <Button kind="primary" onClick={() => { openLead(detail.leadId!); setDetail(null); }}>مشاهده پرونده <ArrowLeft size={16}/></Button>}</>}>
      <div className="dialog-stack"><div className="review-card"><dl><div><dt>ثبت‌کننده</dt><dd>{cleanName(detail.actorName) || "سامانه"}</dd></div><div><dt>جزئیات</dt><dd dir="auto">{detail.detail || "—"}</dd></div>{Object.entries(detail.meta ?? {}).filter(([name, val]) => name in metaLabels && typeof val === "number").map(([name, val]) => <div key={name}><dt>{metaLabels[name]}</dt><dd>{faNumber(val as number)}</dd></div>)}</dl></div>
        {typeof detail.meta?.reason === "string" && <Failure message={detail.meta.reason}/>}
        {Array.isArray(detail.meta?.issues) && !!detail.meta.issues.length && <div className="issue-list">{(detail.meta.issues as { row: number; reason: string }[]).slice(0, 15).map((row) => <p key={row.row}><strong>ردیف {faNumber(row.row)}</strong> {row.reason}</p>)}</div>}
      </div>
    </Modal>}
  </section>;
}

function TeamPanel({ team, editable, busy, error, reload, edit, add, filter }: { team: User[]; editable?: boolean; busy?: boolean; error?: string; reload?: () => void; edit?: (user: User) => void; add?: () => void; filter: (id: string) => void }) {
  return <section className="panel team-panel"><PanelHead title={editable ? "اعضای تیم و سطح دسترسی" : "عملکرد تیم فروش"} subtitle={editable ? "مدیریت نقش، وضعیت حساب و پرونده‌های تخصیص‌یافته" : "تعداد پرونده‌های تخصیص‌یافته، معوق و گزارش‌های ثبت‌شده"} icon={<UsersRound size={20}/>} action={editable ? <Button kind="primary" size="small" onClick={add}><Plus size={17}/> افزودن عضو</Button> : undefined}/>
    {error ? <div className="panel-pad"><Failure message={error} retry={reload}/></div> : !team.length ? busy ? <Loading/> : <Empty title="عضوی برای نمایش نیست"/> : <div className="team-list">{team.map((u, index) => <div className="team-row" key={u.id}>
      <div className="name-cell"><Avatar name={cleanName(u.name)} seed={index}/><span><strong>{cleanName(u.name)}</strong><small dir="ltr">{u.email}</small></span></div>
      <div className="team-tags"><Badge tone={u.role === "ceo" ? "violet" : u.role === "sales_manager" ? "blue" : "slate"}>{roles[u.role]}</Badge>{editable && <Badge tone={u.status === "active" ? "green" : "slate"} dot>{u.status === "active" ? "فعال" : "غیرفعال"}</Badge>}</div>
      <div className="team-counts"><button type="button" className="text-btn" onClick={() => filter(u.id)}>{faNumber(u.assignedCount ?? 0)} پرونده</button><span>{faNumber(u.overdueCount ?? 0)} معوق</span><span>{faNumber(u.loggedCount ?? 0)} گزارش</span></div>
      {editable && <IconButton label={`ویرایش ${cleanName(u.name)}`} onClick={() => edit?.(u)}><SquarePen size={17}/></IconButton>}
    </div>)}</div>}
  </section>;
}

export function ReportsView({ dashboard, session, revision, team, teamLoading, teamError, reloadTeam, openLead, openStage, filterTeam }: { dashboard: Dashboard | null; session: Session; revision: number; team: User[]; teamLoading: boolean; teamError?: string; reloadTeam: () => void; openLead: (id: string) => void; openStage: (stage: string) => void; filterTeam: (id: string) => void }) {
  const stages = dashboard?.stages || [];
  const max = Math.max(1, ...stages.map((stage) => stage.count));
  return <div className="view-stack"><Heading title={session.rights.reports ? "گزارش‌ها و سوابق" : "گزارش فردی و فعالیت‌های من"} subtitle={session.rights.reports ? "روند فروش، عملکرد افراد و تیم‌ها، پیگیری‌ها و سابقه اجرای فرآیندها را بررسی کنید." : "ثبت فعالیت روزانه، گزارش فردی و مشاهده شاخص‌های شخصی در محدوده پرونده‌های خود."}/>
    <ManagementReports session={session} team={team} openLead={openLead}/>
    <PersonalActivityWorkspace session={session} team={team} openLead={openLead}/>
    {session.rights.reports && <>
      <ReportsPanel team={team}/>
      <div className="overview-grid"><TrendChart series={dashboard?.series || []} full/><section className="panel pipeline-panel"><PanelHead title="توزیع مراحل فروش" subtitle="تعداد پرونده‌ها در هر مرحله" icon={<BarChart3 size={19}/>}/><div className="pipeline-list">{stages.length ? stages.map((item, index) => <button type="button" key={item.stage ?? "_"} onClick={() => openStage(item.stage ?? "__empty")}><span><strong>{stageLabel(item.stage)}</strong><small>{faNumber(item.count)}</small></span><i><em style={{ width: `${item.count * 100 / max}%`, opacity: Math.max(.45, 1 - index * .08) }}/></i></button>) : <Empty title="هنوز داده‌ای ثبت نشده است"/>}</div></section></div>
      <TeamPanel team={team} filter={filterTeam} busy={teamLoading} error={teamError} reload={reloadTeam}/>
      <ActivityPanel revision={revision} canAdmin={session.rights.manage} openLead={openLead}/>
    </>}
  </div>;
}

type BoolSettingKey = "managerCanImport" | "managerCanSync" | "managerCanExport" | "managerCanArchive" | "requireFollowupDate";
const settingLabels: Record<BoolSettingKey, [string, string]> = {
  managerCanImport: ["ورود اکسل", "اجازه افزودن پرونده‌های جدید از فایل"],
  managerCanSync: ["به‌روزرسانی اکسل", "اجازه تغییر پرونده‌های موجود با فایل تازه"],
  managerCanExport: ["خروجی گرفتن از پرونده‌ها", "اجازه تهیه فایل اکسل یا CSV"],
  managerCanArchive: ["بایگانی و بازیابی پرونده", "اجازه خروج پرونده‌ها از فهرست جاری و بازیابی آن‌ها"],
  requireFollowupDate: ["الزام ثبت موعد پیگیری", "گزارش پرونده فعال باید تاریخ اقدام بعدی داشته باشد."],
};

type ControlTab = "team" | "modules" | "forms" | "columns" | "design" | "uuids";
const controlTabs: { id: ControlTab; label: string; icon: typeof UsersRound }[] = [
  { id: "team", label: "اعضا و دسترسی‌ها", icon: UsersRound },
  { id: "modules", label: "کنترل بخش‌ها", icon: LayoutGrid },
  { id: "forms", label: "فرم‌ها و گزینه‌ها", icon: ListChecks },
  { id: "columns", label: "ستون‌ها و اکسل", icon: Columns3 },
  { id: "design", label: "دیزاین و ظاهر", icon: Palette },
  { id: "uuids", label: "مدیریت UUID", icon: Fingerprint },
];

export function ControlView({ session, dashboard, team, revision, teamLoading, teamError, reloadTeam, refresh, toast, openUnassigned, openDue, openArchive, filterTeam, openLead }: {
  session: Session; dashboard: Dashboard | null; team: User[]; revision: number; teamLoading: boolean; teamError: string; reloadTeam: () => void; refresh: () => void; toast: OnToast; openUnassigned: () => void; openDue: () => void; openArchive: () => void; filterTeam: (id: string) => void; openLead: (id: string) => void;
}) {
  const [tab, setTab] = useState<ControlTab>("team");
  const [member, setMember] = useState<User | "new" | null>(null);
  const [inviting, setInviting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedSettings, setSavedSettings] = useState<Settings | null>(null);
  const settings = savedSettings || session.settings;

  const updateBool = async (key: BoolSettingKey) => {
    setSaving(true);
    try {
      const response = await request<{ settings: Settings; message: string }>("/api/workspace", json("PATCH", { [key]: !settings[key] }));
      setSavedSettings(response.settings);
      toast(response.message);
      refresh();
    } catch (err) { toast(reason(err), "error"); } finally { setSaving(false); }
  };

  const updateConfig = async (patch: Partial<WorkspaceConfig>, msg?: string) => {
    setSaving(true);
    try {
      const response = await request<{ settings: Settings; message: string }>("/api/workspace", json("PATCH", { config: patch }));
      setSavedSettings(response.settings);
      toast(msg || response.message);
      refresh();
    } catch (err) { toast(reason(err), "error"); } finally { setSaving(false); }
  };

  const resetAllConfig = async () => {
    setSaving(true);
    try {
      const response = await request<{ settings: Settings; message: string }>("/api/workspace", json("PATCH", { resetConfig: true }));
      setSavedSettings(response.settings);
      toast("تمامی تنظیمات به حالت پیش‌فرض بازنشانی شد.");
      refresh();
    } catch (err) { toast(reason(err), "error"); } finally { setSaving(false); }
  };

  const s = dashboard?.summary;
  const row = (key: BoolSettingKey) => <label key={key} className="toggle-row"><span><strong>{settingLabels[key][0]}</strong><small>{settingLabels[key][1]}</small></span><input type="checkbox" role="switch" checked={settings[key]} disabled={saving} onChange={() => updateBool(key)}/></label>;

  return <div className="view-stack">
    <Heading title="مرکز کنترل مدیرعامل" subtitle="کنترل کامل اعضا، بخش‌ها، فرم‌ها، ستون‌های اکسل، دیزاین و مدیریت UUIDهای سامانه." actions={<Badge tone="violet" dot>دسترسی مدیرعامل</Badge>}/>

    <div className="panel control-tabs-panel">
      <div className="tabs record-tabs" role="tablist" aria-label="بخش‌های کنترل مدیرعامل">
        {controlTabs.map((item) => {
          const Icon = item.icon;
          return (
            <button
              type="button"
              role="tab"
              key={item.id}
              aria-selected={tab === item.id}
              className={tab === item.id ? "tab-active" : ""}
              onClick={() => setTab(item.id)}
            >
              <Icon size={16} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>

    {tab === "team" && (
      <>
        <div className="control-quick">
          {[
            { title: "پرونده بدون مسئول", value: s?.unassigned, icon: UserRoundCheck, tone: "violet", onClick: openUnassigned },
            { title: "پیگیری معوق", value: s?.overdue, icon: CircleAlert, tone: "orange", onClick: openDue },
            { title: "پرونده بایگانی‌شده", value: s?.archived, icon: Archive, tone: "blue", onClick: openArchive },
          ].map(({ title, value, icon: Icon, tone, onClick }) => <button type="button" className="panel control-shortcut" key={title} onClick={onClick}><span className={`metric-icon tone-${tone}`}><Icon size={21}/></span><span><strong>{value === undefined ? "—" : faNumber(value)}</strong><small>{title}</small></span><ArrowLeft size={17}/></button>)}
        </div>
        <TeamPanel team={team} editable add={() => setMember("new")} edit={setMember} filter={filterTeam} busy={teamLoading} error={teamError} reload={reloadTeam}/>
        <section className="panel settings-panel"><PanelHead title="دعوت عضو جدید" subtitle="لینک اختصاصی یک‌بارمصرف با اعتبار ۴۸ ساعت" icon={<UsersRound size={20}/>} action={<Button kind="primary" size="small" onClick={() => setInviting(true)}>ایجاد لینک دعوت</Button>}/></section>
        <TeamAccessManager session={session} team={team} onChanged={refresh} toast={toast}/>
        <div className="work-grid"><section className="panel settings-panel"><PanelHead title="مجوزهای مدیر فروش" subtitle="این مجوزها برای همه اعضای دارای نقش مدیر فروش اعمال می‌شود." icon={<ShieldCheck size={21}/>}/><div className="settings-list">{(["managerCanImport", "managerCanSync", "managerCanExport", "managerCanArchive"] as const).map(row)}</div></section>
        <section className="panel settings-panel"><PanelHead title="قوانین گردش کار" subtitle="کنترل کیفیت ثبت و پیگیری پرونده‌ها" icon={<Settings2 size={20}/>}/><div className="settings-list">{row("requireFollowupDate")}<Hint>کارشناس فروش فقط پرونده‌های تخصیص‌یافته به خودش را می‌بیند. ورود و تغییر نقش در این نسخه آزمایشی است.</Hint></div></section></div>
        <ActivityPanel revision={revision} canAdmin kind="admin" title="تغییرات اعضا و تنظیمات" compact openLead={openLead}/>
      </>
    )}

    {tab === "modules" && <ModulesControl config={settings.config} saving={saving} onSave={updateConfig} />}
    {tab === "forms" && <FormsControl config={settings.config} saving={saving} onSave={updateConfig} />}
    {tab === "columns" && <ColumnsExcelControl config={settings.config} saving={saving} onSave={updateConfig} />}
    {tab === "design" && <DesignControl config={settings.config} saving={saving} onSave={updateConfig} onResetAll={resetAllConfig} />}
    {tab === "uuids" && <UuidControl revision={revision} refresh={refresh} toast={toast} openLead={openLead} />}

    {member && <MemberDialog member={member === "new" ? undefined : member} close={() => setMember(null)} onSave={(message) => { setMember(null); refresh(); toast(message); }}/>}
    {inviting && <InvitationDialog close={() => setInviting(false)}/>}
  </div>;
}

function InvitationDialog({ close }: { close: () => void }) {
  const [role, setRole] = useState("sales_rep");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const create = async () => {
    setBusy(true); setError("");
    try {
      const result = await request<{ token: string }>("/api/invitations", json("POST", { role }));
      setLink(`${window.location.origin}${window.location.pathname}#invite=${result.token}`);
    } catch (err) { setError(reason(err)); } finally { setBusy(false); }
  };
  return <Modal title="دعوت عضو جدید" subtitle="لینک را فقط برای فرد موردنظر ارسال کنید." onClose={close} busy={busy}>
    <div className="dialog-stack"><label className="field">سمت عضو<select className="input" value={role} disabled={busy || !!link} onChange={event => setRole(event.target.value)}><option value="sales_rep">کارشناس فروش</option><option value="sales_manager">مدیر فروش</option><option value="general_manager">مدیر کل</option><option value="system_admin">مدیر سیستم</option></select></label>
      {error && <Failure message={error}/>}
      {link ? <><Hint>این لینک یک‌بار و تا ۴۸ ساعت قابل استفاده است. هر کسی که لینک را داشته باشد می‌تواند با سمت انتخاب‌شده ثبت‌نام کند.</Hint><label className="field">لینک دعوت<input className="input" dir="ltr" readOnly value={link} onFocus={event => event.currentTarget.select()}/></label><Button onClick={() => navigator.clipboard.writeText(link).catch(() => setError("لینک را به‌صورت دستی کپی کنید."))}>کپی لینک</Button></> : <Button kind="primary" disabled={busy} onClick={create}>{busy ? "در حال ساخت…" : "ساخت لینک"}</Button>}
    </div>
  </Modal>;
}

function MemberDialog({ member, close, onSave }: { member?: User; close: () => void; onSave: (message: string) => void }) {
  const [name, setName] = useState(cleanName(member?.name));
  const [password,setPassword]=useState("");
  const [email, setEmail] = useState(member?.email || "");
  const [phone, setPhone] = useState(member?.phone || "");
  const [role, setRole] = useState<Role>(member?.role || "sales_rep");
  const [status, setStatus] = useState(member?.status || "active");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError("");
    try { onSave((await request<{ message: string }>("/api/users", json(member ? "PATCH" : "POST", { id: member?.id, ...(password?{password}:{}), name, email, phone, role, status }))).message); }
    catch (err) { setError(reason(err)); } finally { setBusy(false); }
  };
  return <Modal title={member ? "ویرایش عضو تیم" : "افزودن عضو تیم"} subtitle="تنظیم نقش و وضعیت حساب در فضای کاری دمو" icon={<UserRoundCog size={20}/>} busy={busy} onClose={close} footer={<><Button onClick={close} disabled={busy}>انصراف</Button><Button kind="primary" type="submit" form="member-form" disabled={busy}><Check size={16}/> ذخیره عضو</Button></>}>
    <form id="member-form" onSubmit={save} className="dialog-stack">
      {error && <Failure message={error}/>}
      <label className="field">نام و نام خانوادگی<input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120}/></label>
      {process.env.NEXT_PUBLIC_PHP==="1" && <label className="field">رمز جدید (حداقل ۱۴ نویسه)<input className="input" type="password" autoComplete="new-password" required={!member} minLength={14} value={password} onChange={e=>setPassword(e.target.value)}/></label>}
      <label className="field">ایمیل<input className="input" dir="ltr" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={200} placeholder="name@example.com"/></label>
      <label className="field">تلفن<input className="input" dir="auto" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={50}/></label>
      <div className="field-grid"><label className="field">نقش<select className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>{(Object.keys(roles) as Role[]).map((r) => <option key={r} value={r}>{roles[r]}</option>)}</select></label><label className="field">وضعیت<select className="input" value={status} onChange={(e) => setStatus(e.target.value)}><option value="active">فعال</option><option value="inactive">غیرفعال</option></select></label></div>
      {status === "inactive" && <Hint>با غیرفعال کردن عضو، پرونده‌های جاری او بدون مسئول می‌شوند تا بتوانید دوباره تخصیص دهید.</Hint>}
    </form>
  </Modal>;
}

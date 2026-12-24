"use client";

import { ArrowLeft, Bell, CalendarClock, CheckCircle2, CircleHelp, ContactRound, Eye, EyeOff, FileUp, LockKeyhole, LogIn, Search, ShieldCheck, UserRound, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import Shell, { allowed, views, type View } from "@/components/dot/Shell";
import { ForgotPasswordPanel } from "@/components/dot/AuthRecovery";
import DashboardView from "@/components/dot/Dashboard";
import LeadWorkspace from "@/components/dot/LeadWorkspace";
import { CommunicationsHost } from "@/components/dot/communications/CommunicationsHost";
import { OrganizationChart } from "@/components/dot/OrganizationChart";
import { Dossier, FollowupDialog, LeadForm } from "@/components/dot/LeadDialogs";
import { DataExport, DataUpload } from "@/components/dot/DataWorkspace";
import { ControlView, ReportsView } from "@/components/dot/Management";
import { Avatar, Badge, Button, Empty, Failure, Hint, IconButton, Loading, Modal, json, reason, request, useRemote, type OnToast } from "@/components/dot/ui";
import { cleanName, leadTitle, roles, themePalettes, type Dashboard, type Lead, type ListResult, type Session, type User } from "@/types/crm";

const readView = (hash: string) => {
  const raw = hash.replace(/^#/, "");
  const [key, params = ""] = raw.split("?", 2);
  return { view: Object.hasOwn(views, key) ? key as View : "home" as View, params };
};
const inviteFromHash = () => typeof window === "undefined" ? "" : /^#invite=([0-9a-f]{64})$/.exec(window.location.hash)?.[1] ?? "";
let inviteSnapshot = inviteFromHash();
const readInviteToken = () => inviteSnapshot;
const subscribeToHash = (onChange: () => void) => {
  const update = () => { inviteSnapshot = inviteFromHash(); onChange(); };
  window.addEventListener("hashchange", update);
  window.addEventListener("popstate", update);
  return () => { window.removeEventListener("hashchange", update); window.removeEventListener("popstate", update); };
};
const noServerInvite = () => "";
type Layer = { type: "search" | "profile" | "help" | "new" } | { type: "dossier"; id: string } | { type: "edit" | "follow"; lead: Lead; back?: string };

export default function Page() {
  const [route, setRoute] = useState({ view: "home" as View, params: "" });
  const [layer, setLayer] = useState<Layer | null>(null);
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState<{ text: string; status: "success" | "error" } | null>(null);
  const inviteFlow = !!useSyncExternalStore(subscribeToHash, readInviteToken, noServerInvite);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const workspace = useRemote<Session>("/api/workspace", revision);
  const session = workspace.data;
  const profile = session?.user.id;
  const stats = useRemote<Dashboard>(profile ? `/api/stats?profile=${profile}` : null, revision);
  const team = useRemote<{ data: User[] }>(session?.rights.reports ? `/api/users?profile=${profile}` : null, revision);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  const toast: OnToast = useCallback((text, status = "success") => {
    if (timeout.current) clearTimeout(timeout.current);
    setNotice({ text, status });
    timeout.current = setTimeout(() => setNotice(null), 4500);
  }, []);
  const go = useCallback((view: View, filters: Record<string, string> = {}) => {
    const params = new URLSearchParams(filters).toString();
    const hash = view === "home" ? "" : `#${view}${params ? `?${params}` : ""}`;
    if (window.location.hash !== hash) window.history.pushState(null, "", `${window.location.pathname}${window.location.search}${hash}`);
    setRoute({ view, params });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);
  const view = route.view;
  useEffect(() => {
    const location = () => { setRoute(readView(window.location.hash)); window.scrollTo({ top: 0, behavior: "instant" }); };
    location();
    window.addEventListener("popstate", location); window.addEventListener("hashchange", location);
    return () => { window.removeEventListener("popstate", location); window.removeEventListener("hashchange", location); };
  }, []);
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      const element = e.target as HTMLElement | null;
      const typing = element?.matches("input, textarea, select, [contenteditable='true']");
      if (!layer && !document.querySelector("dialog[open]") && ((e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing))) { e.preventDefault(); setLayer({ type: "search" }); }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [layer]);
  const design = session?.settings?.config?.design;
  useEffect(() => {
    const brand = design?.brandName || "SAZA CRM";
    document.title = `${brand} | ${views[view].text}`;
  }, [view, design?.brandName]);
  useEffect(() => {
    if (!design) return;
    const root = document.documentElement;
    const palette = themePalettes[design.theme] || themePalettes.violet;
    root.style.setProperty("--purple", palette.purple);
    root.style.setProperty("--purple-dark", palette.dark);
    root.style.setProperty("--purple-light", palette.light);
    root.style.setProperty("--banner-from", palette.bannerFrom);
    root.style.setProperty("--banner-to", palette.bannerTo);
    root.dataset.density = design.density;
    root.dataset.radius = design.radius;
  }, [design]);
  useEffect(() => () => { if (timeout.current) clearTimeout(timeout.current); }, []);

  const openLead = (id: string) => setLayer({ type: "dossier", id });
  const newLead = () => setLayer({ type: "new" });
  const close = () => setLayer(null);
  const dueList = (queue = "all") => go("followups", queue === "all" ? {} : { queue });
  const leadList = (scope = "all") => go("leads", scope === "all" ? {} : { scope });
  const members = team.data?.data || [];
  const canSee = allowed(view, session);
  if (process.env.NEXT_PUBLIC_PHP === "1" && inviteFlow) return <SignIn/>;
  if (process.env.NEXT_PUBLIC_PHP === "1" && workspace.loading) return <main className="auth-screen" dir="rtl"><Loading label="در حال بررسی حساب کاربری…"/></main>;
  if (process.env.NEXT_PUBLIC_PHP === "1" && workspace.errorStatus === 401) return <SignIn/>;
  return <>
    <Shell view={view} session={session} due={stats.data?.summary.today} overdue={stats.data?.summary.overdue} go={go} openSearch={() => setLayer({ type: "search" })} openProfile={() => process.env.NEXT_PUBLIC_PHP === "1" ? (confirm("از حساب خارج شوید؟") && request("/api/auth/logout",json("POST",{})).then(()=>location.reload()).catch(err=>toast(reason(err),"error"))) : setLayer({type:"profile"})} openQueue={dueList} openHelp={() => setLayer({ type: "help" })}>
      {workspace.error && <Failure message={workspace.error} retry={workspace.reload}/>}
      {view === "home" ? <DashboardView dashboard={stats.data} error={stats.error} retry={stats.reload} session={session} newLead={newLead} leadList={leadList} dueList={dueList} importData={() => go("import")} openLead={openLead}/> :
        !session ? <section className="panel"><Loading/></section> : !canSee ? <section className="panel"><Empty title="این بخش برای نقش فعلی در دسترس نیست" text="می‌توانید نمای کلی یا پرونده‌های در دسترس خود را باز کنید." icon={<ShieldCheck size={24}/>} action={<Button onClick={() => go("home")}>بازگشت به داشبورد</Button>}/></section> :
        view === "leads" || view === "followups" ? <LeadWorkspace key={`${profile}-${view}-${route.params}`} mode={view} initial={new URLSearchParams(route.params)} revision={revision} session={session} team={members} summary={stats.data?.summary} openLead={openLead} logCall={(lead) => setLayer({ type: "follow", lead })} newLead={newLead} refresh={refresh} toast={toast}/> :
        view === "sms" ? <CommunicationsHost session={session} toast={toast} openLead={openLead}/> :
        view === "import" || view === "sync" ? <DataUpload key={`${profile}-${view}`} mode={view} revision={revision} refresh={refresh} toast={toast} canInsert={session.rights.import}/> :
        view === "export" ? <DataExport key={profile} team={members} revision={revision} refresh={refresh} toast={toast}/> :
        view === "reports" ? <ReportsView key={profile} dashboard={stats.data} session={session} team={members} teamLoading={team.loading} teamError={team.error} reloadTeam={team.reload} revision={revision} openLead={openLead} openStage={(stage) => go("leads", { stage })} filterTeam={(assignedTo) => go("leads", { assignedTo })}/> :
        view === "organization" ? <OrganizationChart session={session} toast={toast} onChanged={refresh} openAssignedLeads={(userId) => go("leads", { assignedTo: userId })} openMemberManagement={() => go("control")}/> :
        <ControlView key={profile} session={session} dashboard={stats.data} team={members} teamLoading={team.loading} teamError={team.error} reloadTeam={team.reload} revision={revision} refresh={refresh} toast={toast} openUnassigned={() => leadList("unassigned")} openDue={() => dueList("overdue")} openArchive={() => leadList("archive")} filterTeam={(assignedTo) => go("leads", { assignedTo })} openLead={openLead}/>
      }
    </Shell>
    {notice && <div role={notice.status === "error" ? "alert" : "status"} className={`toast toast-${notice.status}`}><CheckCircle2 size={20}/><span>{notice.text}</span><IconButton label="بستن پیام" onClick={() => setNotice(null)}><X size={16}/></IconButton></div>}
    {layer?.type === "search" && <SearchDialog close={close} openLead={openLead} all={(search) => { close(); go("leads", search ? { search } : {}); }} />}
    {layer?.type === "profile" && <ProfileDialog session={session} close={close} choose={async (id, name) => { await request("/api/workspace", json("POST", { profileId: id })); refresh(); go("home"); close(); toast(`پروفایل دمو: ${cleanName(name)}`); }}/>}
    {layer?.type === "help" && <Modal title="راهنمای SAZA CRM" subtitle="شروع سریع در فضای کاری" icon={<CircleHelp size={22}/>} onClose={close} footer={<Button kind="primary" onClick={close}>متوجه شدم</Button>}><div className="dialog-stack help-list"><div><ContactRound size={20}/><span><strong>پرونده و تخصیص</strong><p>از فهرست پرونده‌ها یک سرنخ را باز کنید. برای تخصیص گروهی چند ردیف را انتخاب کنید.</p></span></div><div><CalendarClock size={20}/><span><strong>صف پیگیری و ثبت گزارش</strong><p>پیگیری‌های امروز و معوق را بررسی کنید. ثبت گزارش شامل نتیجه تماس، موعد بعدی و مرور نهایی است.</p></span></div><div><FileUp size={20}/><span><strong>مدیریت فایل‌ها</strong><p>ورود، به‌روزرسانی و خروجی اکسل هرکدام صفحه جدا دارند. نتیجه عملیات در همان صفحه و بخش سوابق دیده می‌شود.</p></span></div></div></Modal>}
    {session && layer?.type === "dossier" && <Dossier key={layer.id} id={layer.id} session={session} revision={revision} close={close} edit={(lead) => setLayer({ type: "edit", lead, back: lead.id })} follow={(lead) => setLayer({ type: "follow", lead, back: lead.id })} saved={refresh} toast={toast}/>}
    {session && (layer?.type === "edit" || layer?.type === "new") && <LeadForm lead={layer.type === "edit" ? layer.lead : undefined} session={session} team={members} close={() => layer.type === "edit" && layer.back ? openLead(layer.back) : close()} done={(lead, text) => { refresh(); toast(text); openLead(lead.id); }}/ >}
    {session && layer?.type === "follow" && <FollowupDialog lead={layer.lead} session={session} close={() => layer.back ? openLead(layer.back) : close()} saved={refresh} toast={toast}/>}
  </>;
}

function SearchDialog({ close, openLead, all }: { close: () => void; openLead: (id: string) => void; all: (query: string) => void }) {
  const [query, setQuery] = useState("");
  const res = useRemote<ListResult>(query.trim() ? `/api/leads?${new URLSearchParams({ search: query.trim(), limit: "6" })}` : null, 0, 180);
  return <Modal title="جستجوی سریع" subtitle="نام، شرکت، کد پیگیری یا شماره تماس را بنویسید." icon={<Search size={20}/>} onClose={close} footer={<Button kind="soft" onClick={() => all(query)}>جستجو در همه پرونده‌ها <ArrowLeft size={16}/></Button>}>
    <form className="record-search dialog-search" onSubmit={(e) => { e.preventDefault(); all(query); }}><Search size={18}/><input type="search" autoFocus aria-label="جستجوی سریع" placeholder="جستجو در پرونده‌ها..." value={query} onChange={(e) => setQuery(e.target.value)}/></form>
    {res.error && <Failure message={res.error} retry={res.reload}/>}
    {res.loading && <Loading label="در حال جستجو…"/>}
    {!query.trim() ? <Empty title="چه پرونده‌ای را پیدا کنیم؟" icon={<Search size={24}/>}/> : res.data?.data.length ? <div className="quick-results">{res.data.data.map((lead, index) => <button type="button" key={lead.id} onClick={() => openLead(lead.id)}><Avatar name={leadTitle(lead)} seed={index}/><span><strong>{leadTitle(lead)}</strong><small>{lead.companyName || lead.trackingCode || "بدون شرکت"}</small></span><ArrowLeft size={16}/></button>)}</div> : res.data && <Empty title="نتیجه‌ای پیدا نشد"/>}
  </Modal>;
}

function ProfileDialog({ session, close, choose }: { session: Session | null; close: () => void; choose: (id: string, name: string) => Promise<void> }) {
  const [tab, setTab] = useState("profiles");
  const [working, setWorking] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState(false);
  const change = async (member: User) => { setWorking(member.id); setError(""); try { await choose(member.id, member.name); } catch (err) { setError(reason(err)); } finally { setWorking(null); } };
  const mock = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); event.currentTarget.reset(); setFeedback(true); };
  return <Modal title="پروفایل فضای کاری" subtitle="ورود و ثبت‌نام فقط برای نمایش رابط کاربری است." icon={<ShieldCheck size={21}/>} onClose={close} busy={!!working}>
    <div className="dialog-stack"><div className="tabs dialog-tabs">{[["profiles", "پروفایل‌های دمو"], ["login", "ورود"], ["register", "ثبت‌نام"]].map(([key, label]) => <button type="button" key={key} className={tab === key ? "tab-active" : ""} aria-pressed={tab === key} onClick={() => { setTab(key); setFeedback(false); }}>{label}</button>)}</div>
      {error && <Failure message={error}/>}
      {tab === "profiles" ? <><Hint>برای آزمایش دسترسی‌ها، یک نقش فعال را انتخاب کنید. رمز عبور لازم نیست.</Hint>{!session ? <Loading/> : <div className="quick-results role-list">{session.profiles.map((member, index) => <button type="button" key={member.id} disabled={!!working} onClick={() => change(member)}><Avatar name={cleanName(member.name)} seed={index}/><span><strong>{cleanName(member.name)}</strong><small>{roles[member.role]}</small></span>{session.user.id === member.id ? <Badge tone="violet" dot>نقش فعلی</Badge> : <ArrowLeft size={16}/>}</button>)}</div>}</> : <form onSubmit={mock} className="dialog-stack" autoComplete="off">
        {tab === "register" && <label className="field">نام و نام خانوادگی<input className="input" placeholder="نام آزمایشی" autoComplete="off"/></label>}
        <label className="field">ایمیل یا نام کاربری<input className="input" placeholder="name@example.com" autoComplete="off" dir="ltr"/></label>
        <label className="field">رمز عبور نمایشی<input className="input" type="password" autoComplete="new-password" placeholder="••••••••" dir="ltr"/></label>
        {feedback && <Hint>این فرم نمایشی است؛ هیچ اطلاعاتی ارسال یا ذخیره نشد.</Hint>}
        <Button type="submit" kind="primary">{tab === "login" ? <LogIn size={17}/> : <UserRound size={17}/>} {tab === "login" ? "نمایش ورود" : "نمایش ثبت‌نام"}</Button>
      </form>}
    </div>
  </Modal>;
}
function SignIn() {
  const [error, setError] = useState("");
  const invite = useSyncExternalStore(subscribeToHash, readInviteToken, noServerInvite);
  const [registered, setRegistered] = useState(false);
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (invite) window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, [invite]);
  const invitationPending = !!invite && !registered;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setError("");
    setBusy(true);
    try { await request("/api/auth/login", json("POST", Object.fromEntries(data))); location.reload(); }
    catch (err) { setError(reason(err)); setBusy(false); }
  };
  const register = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (data.password !== data.confirmPassword) { setError("رمز عبور و تکرار آن یکسان نیستند."); return; }
    setError(""); setBusy(true);
    try { await request("/api/auth/invitations/accept", json("POST", { ...data, token: invite })); setRegistered(true); }
    catch (err) { setError(reason(err)); } finally { setBusy(false); }
  };
  return <main className="auth-screen" dir="rtl">
    <section className="auth-card" aria-labelledby="auth-title">
      <div className="auth-brand"><span className="auth-mark" aria-hidden="true"><LockKeyhole size={25}/></span><span><strong>SAZA CRM</strong><small>مدیریت ارتباط با مشتریان</small></span></div>
      <div className="auth-heading"><span>خوش آمدید</span><h1 id="auth-title">{invitationPending ? "ثبت‌نام با دعوت‌نامه" : "ورود به فضای کاری"}</h1><p>{invitationPending ? "اطلاعات خود را وارد کنید؛ سمت شما توسط مدیر انتخاب شده است." : "برای دسترسی به پرونده‌ها و پیگیری‌های تیم وارد حساب خود شوید."}</p></div>
      {registered && <Hint>حساب شما ساخته شد. با ایمیل و رمز خود وارد شوید.</Hint>}
      <form className="auth-form" onSubmit={invitationPending ? register : submit}>
        {invitationPending && <><label className="field">نام و نام خانوادگی<input className="input auth-input" name="name" autoComplete="name" maxLength={200} required disabled={busy}/></label><label className="field">شماره تماس<input className="input auth-input" dir="ltr" name="phone" type="tel" autoComplete="tel" maxLength={40} required disabled={busy}/></label></>}
        <label className="field">ایمیل<input className="input auth-input" dir="ltr" name="email" type="email" autoComplete="username" placeholder="name@example.com" required disabled={busy}/></label>
        <label className="field">رمز عبور<span className="auth-password"><input className="input auth-input" dir="ltr" name="password" type={visible ? "text" : "password"} autoComplete="current-password" required disabled={busy}/><button type="button" aria-label={visible ? "پنهان کردن رمز عبور" : "نمایش رمز عبور"} aria-pressed={visible} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={19}/> : <Eye size={19}/>}</button></span></label>
        {invitationPending && <><label className="field">تکرار رمز عبور<input className="input auth-input" dir="ltr" name="confirmPassword" type="password" autoComplete="new-password" minLength={14} required disabled={busy}/></label><Hint>رمز عبور باید حداقل ۱۴ کاراکتر و حداکثر ۷۲ بایت باشد.</Hint></>}
        {error && <div className="auth-error" role="alert">{error}</div>}
        <Button type="submit" kind="primary" className="auth-submit" disabled={busy}><LogIn size={18}/>{busy ? "در حال انجام…" : invitationPending ? "ساخت حساب" : "ورود به حساب"}</Button>
      </form>
      {!invitationPending && <><ForgotPasswordPanel/><p className="auth-note">حساب کاربری ندارید؟ برای دریافت لینک دعوت با مدیر فضای کاری تماس بگیرید.</p></>}
    </section>
  </main>;
}

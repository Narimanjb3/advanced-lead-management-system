"use client";

import { ArrowLeft, Bell, CalendarClock, ChevronDown, ChevronLeft, CircleHelp, ContactRound, DatabaseBackup, FileDown, FileUp, GitBranch, History, House, LayoutDashboard, Menu, MessageSquare, PanelRightClose, PanelRightOpen, Search, ShieldCheck, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { faNumber } from "@/lib/jalali";
import { cleanName, roles, type Session } from "@/types/crm";
import { Avatar, Brand, IconButton } from "./ui";

export type View = "home" | "leads" | "followups" | "sms" | "import" | "sync" | "export" | "reports" | "organization" | "control";
export const views: Record<View, { text: string; icon: LucideIcon; group: string }> = {
  home: { text: "نمای کلی", icon: LayoutDashboard, group: "فضای کاری" },
  leads: { text: "پرونده‌های لید", icon: ContactRound, group: "فضای کاری" },
  followups: { text: "مرکز پیگیری", icon: CalendarClock, group: "فضای کاری" },
  sms: { text: "مرکز ارتباطات", icon: MessageSquare, group: "فضای کاری" },
  import: { text: "ورود اکسل", icon: FileUp, group: "مدیریت داده‌ها" },
  sync: { text: "به‌روزرسانی اکسل", icon: DatabaseBackup, group: "مدیریت داده‌ها" },
  export: { text: "خروجی اکسل", icon: FileDown, group: "مدیریت داده‌ها" },
  reports: { text: "گزارش‌ها و سوابق", icon: History, group: "مدیریت سازمان" },
  organization: { text: "چارت سازمانی", icon: GitBranch, group: "مدیریت سازمان" },
  control: { text: "مرکز کنترل مدیرعامل", icon: ShieldCheck, group: "مدیریت سازمان" },
};
export function allowed(view: View, session: Session | null) {
  if (view === "import") return !!session?.rights.import;
  if (view === "sync") return !!session?.rights.sync;
  if (view === "export") return !!session?.rights.export;
  if (view === "reports") return !!(session?.rights.reports || session?.rights.personal_reports);
  if (view === "sms") return !!session?.rights.sms;
  if (view === "organization") return !!session?.rights.org_chart;
  if (view === "control") return !!session?.rights.manage;
  return true;
}

export default function Shell({ view, session, due, overdue, go, openSearch, openProfile, openQueue, openHelp, children }: { view: View; session: Session | null; due?: number; overdue?: number; go: (view: View) => void; openSearch: () => void; openProfile: () => void; openQueue: (filter: string) => void; openHelp: () => void; children: ReactNode }) {
  const [drawer, setDrawer] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [alerts, setAlerts] = useState(false);
  const notification = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLDialogElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const drawerClose = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const panel = drawerRef.current;
    if (!drawer || !panel) return;
    const wide = window.matchMedia("(min-width: 1061px)");
    if (wide.matches) return;
    const resize = (event: MediaQueryListEvent) => { if (event.matches) setDrawer(false); };
    wide.addEventListener("change", resize);
    panel.showModal(); drawerClose.current?.focus();
    return () => { wide.removeEventListener("change", resize); panel.close(); };
  }, [drawer]);
  useEffect(() => {
    if (!alerts) return;
    function close(event: PointerEvent) { if (!notification.current?.contains(event.target as Node)) setAlerts(false); }
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") setAlerts(false); };
    document.addEventListener("pointerdown", close); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", key); };
  }, [alerts]);
  const change = (next: View) => { setDrawer(false); setAlerts(false); go(next); };
  const profile = () => { setDrawer(false); openProfile(); };
  const help = () => { setDrawer(false); openHelp(); };
  const name = cleanName(session?.user.name) || "حساب کاربری";
  const status = session ? roles[session.user.role] : "فضای کاری";
  const groups = ["فضای کاری", "مدیریت داده‌ها", "مدیریت سازمان"];
  const design = session?.settings?.config?.design;
  const nav = (mode: "drawer" | "desktop") => <>
    <div className="side-brand"><Brand onClick={() => change("home")} name={design?.brandName} subtitle={design?.brandSubtitle}/>{mode === "drawer" && <button ref={drawerClose} className="icon-btn" aria-label="بستن منو" onClick={() => setDrawer(false)}><X size={18}/></button>}</div>
    {mode === "desktop" && <button type="button" className="sidebar-toggle" aria-label={collapsed ? "باز کردن منوی کناری" : "جمع کردن منوی کناری"} aria-expanded={!collapsed} onClick={() => setCollapsed((current) => !current)}>{collapsed ? <PanelRightOpen size={17}/> : <PanelRightClose size={17}/>}<span>{collapsed ? "باز کردن منو" : "جمع کردن منو"}</span></button>}
    <nav className="side-nav" aria-label="منوی اصلی">{groups.map((group) => {
      const entries = (Object.entries(views) as [View, typeof views[View]][]).filter(([route, item]) => item.group === group && allowed(route, session));
      return entries.length ? <div className="nav-group" key={group}><div className="nav-label">{group}</div>{entries.map(([route, item]) => <button type="button" key={route} className={`nav-item${view === route ? " is-active" : ""}`} title={mode === "desktop" && collapsed ? item.text : undefined} aria-current={view === route ? "page" : undefined} onClick={() => change(route)}><item.icon size={18}/><span>{item.text}</span>{route === "followups" && !!due && <b>{faNumber(due)}</b>}</button>)}</div> : null;
    })}</nav>
    <div className="side-foot">
      <button type="button" className="nav-item side-help" onClick={help}><CircleHelp size={18}/><span>راهنمای سامانه</span></button>
      <div className="demo-chip"><span className="demo-dot"/> {process.env.NEXT_PUBLIC_PHP==="1"?"سازا":"محیط آزمایشی"}</div>
      <button type="button" className="side-profile" onClick={profile}><Avatar name={name} tone="violet"/><span><strong>{name}</strong><small>{status}</small></span><ChevronDown size={14}/></button>
    </div>
  </>;
  return <div className={`app-shell${collapsed ? " sidebar-collapsed" : ""}`}>
    <aside className="sidebar">{nav("desktop")}</aside>
    <dialog ref={drawerRef} className="side-dialog" aria-label="منوی اصلی" onCancel={(e) => { e.preventDefault(); setDrawer(false); menuRef.current?.focus(); }} onClick={(e) => { if (e.target === e.currentTarget) setDrawer(false); }}><aside className="drawer-panel">{nav("drawer")}</aside></dialog>
    <div className="app-workspace">
      <header className="topbar"><div className="topbar-inner"><div className="top-crumbs">
        <button ref={menuRef} type="button" className="icon-btn top-mobile-menu" onClick={() => setDrawer(true)} aria-label="باز کردن منو"><Menu size={21}/></button>
        <div className="breadcrumbs"><House size={16}/><span>{views[view].group}</span><ChevronLeft className="crumb-divider" size={13}/><strong>{views[view].text}</strong></div>
      </div><div className="top-actions">
        <button type="button" className="top-search" onClick={openSearch} aria-label="جستجوی سریع در پرونده‌ها"><Search size={17}/><span>جستجو در پرونده‌ها...</span><kbd dir="ltr">Ctrl K</kbd></button>
        <span className="top-divider"/>
        <div className="notification-wrap" ref={notification}>
          <IconButton className="bell-button" label="اعلان‌ها" aria-expanded={alerts} onClick={() => setAlerts(!alerts)}><Bell size={19}/>{(!!due || !!overdue) && <i/>}</IconButton>
          {alerts && <div className="notifications" role="region" aria-label="اعلان‌ها"><div className="notifications-head"><strong>اعلان‌های پیگیری</strong><IconButton label="بستن اعلان‌ها" onClick={() => setAlerts(false)}><X size={15}/></IconButton></div>
            <button type="button" onClick={() => { setAlerts(false); openQueue("today"); }}><span className="mini-icon tone-violet"><CalendarClock size={17}/></span><span><strong>پیگیری‌های امروز</strong><small>{faNumber(due ?? 0)} پرونده در صف امروز</small></span><ArrowLeft size={15}/></button>
            <button type="button" onClick={() => { setAlerts(false); openQueue("overdue"); }}><span className="mini-icon tone-orange"><Bell size={17}/></span><span><strong>پیگیری‌های معوق</strong><small>{faNumber(overdue ?? 0)} پرونده نیازمند اقدام</small></span><ArrowLeft size={15}/></button>
          </div>}
        </div>
        <button type="button" className="top-avatar" aria-label="پروفایل کاربری" onClick={profile}><Avatar name={name} tone="violet"/></button>
      </div></div></header>
      <main className="content" id="main-content">{children}</main>
      <footer className="main-footer"><span dir="auto">{design?.brandName || "SAZA CRM"}</span><span><i/> فضای کاری</span></footer>
    </div>
    <nav className="mobile-bar" aria-label="دسترسی سریع">{(["home", "leads", "followups"] as View[]).map((route) => { const Entry = views[route].icon; return <button type="button" key={route} aria-current={view === route ? "page" : undefined} onClick={() => change(route)}><Entry size={21}/><span>{route === "home" ? "داشبورد" : route === "leads" ? "پرونده‌ها" : "پیگیری‌ها"}</span></button>; })}<button type="button" onClick={() => setDrawer(true)}><Menu size={21}/><span>منو</span></button></nav>
  </div>;
}

"use client";

import { ChevronDown, ChevronLeft, GitBranch, Save, Search, ShieldCheck, UsersRound } from "lucide-react";
import { useMemo, useState, type CSSProperties } from "react";
import { faNumber } from "@/lib/jalali";
import { cleanName, roleLabel, type Session } from "@/types/crm";
import { Badge, Button, Empty, Failure, Loading, PanelHead, json, reason, request, useRemote, type OnToast } from "./ui";
import "./Stage4Panels.css";

type OrgMember = { id: string; name: string; role: string; status: string | null; managerId: string | null; teamId: string | null; teamName: string | null; unitName: string | null };
type TeamOption = { id: string; name: string; unitName: string | null; status: string };

export function OrganizationChart({ session, toast, onChanged }: { session: Session; toast: OnToast; onChanged: () => void }) {
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState("");
  const [drafts, setDrafts] = useState<Record<string, { managerId: string; teamId: string }>>({});
  const [busyId, setBusyId] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const members = useRemote<{ data: OrgMember[] }>("/api/org-chart", revision);
  const teams = useRemote<{ data: TeamOption[] }>(session.rights.org_chart_manage ? "/api/teams" : null, revision);
  const rows = useMemo(() => members.data?.data || [], [members.data]);
  const byId = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows]);
  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return rows;
    const keep = new Set<string>();
    for (const row of rows) {
      if ([row.name, row.teamName, row.unitName, roleLabel(row.role)].some((value) => value?.toLocaleLowerCase().includes(needle))) {
        let current: OrgMember | undefined = row;
        const seen = new Set<string>();
        while (current && !seen.has(current.id)) { keep.add(current.id); seen.add(current.id); current = current.managerId ? byId.get(current.managerId) : undefined; }
      }
    }
    return rows.filter((row) => keep.has(row.id));
  }, [rows, query, byId]);
  const children = useMemo(() => {
    const grouped = new Map<string, OrgMember[]>();
    for (const row of visible) {
      const parent = row.managerId && byId.has(row.managerId) ? row.managerId : "";
      grouped.set(parent, [...(grouped.get(parent) || []), row]);
    }
    return grouped;
  }, [visible, byId]);
  const unitSummary = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of visible) counts.set(row.unitName || "بدون واحد سازمانی", (counts.get(row.unitName || "بدون واحد سازمانی") || 0) + 1);
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b, "fa"));
  }, [visible]);
  const draft = (row: OrgMember) => drafts[row.id] || { managerId: row.managerId || "", teamId: row.teamId || "" };
  const save = async (row: OrgMember) => {
    const next = draft(row);
    if (next.managerId === (row.managerId || "") && next.teamId === (row.teamId || "")) return;
    setBusyId(row.id);
    try {
      await request(`/api/org-chart/users/${row.id}`, json("PATCH", { managerId: next.managerId, teamId: next.teamId }));
      setDrafts((current) => { const copy = { ...current }; delete copy[row.id]; return copy; });
      setRevision((value) => value + 1); onChanged(); toast("جایگاه سازمانی ذخیره و برای ممیزی ثبت شد.");
    } catch (error) { toast(reason(error), "error"); }
    finally { setBusyId(""); }
  };
  const tree = (parentId: string, depth: number, path: Set<string>) => (children.get(parentId) || []).map((row) => {
    if (path.has(row.id)) return null;
    const nextPath = new Set(path); nextPath.add(row.id);
    const value = draft(row);
    const changed = value.managerId !== (row.managerId || "") || value.teamId !== (row.teamId || "");
    const proposedManager = value.managerId ? byId.get(value.managerId) : undefined;
    const proposedTeam = teams.data?.data.find((team) => team.id === value.teamId);
    const directReports = children.get(row.id) || [];
    const folded = !query && collapsed.has(row.id);
    return <li className="org-node" key={row.id} style={{ "--org-depth": depth } as CSSProperties}>
      <article className="org-card">
        <div className="org-person">{directReports.length > 0 && <button type="button" className="org-toggle" aria-label={`${folded ? "باز کردن" : "بستن"} زیرمجموعه ${cleanName(row.name)}`} aria-expanded={!folded} onClick={() => setCollapsed((current) => { const next = new Set(current); if (next.has(row.id)) next.delete(row.id); else next.add(row.id); return next; })}>{folded ? <ChevronLeft size={16}/> : <ChevronDown size={16}/>}</button>}<span className="org-avatar" aria-hidden="true">{cleanName(row.name).slice(0, 1) || "؟"}</span><span className="org-person-copy"><strong>{cleanName(row.name) || "بدون نام"}</strong><small>{roleLabel(row.role)} · {row.status === "active" ? "فعال" : "غیرفعال"} · {faNumber(directReports.length)} گزارش مستقیم</small></span><Badge tone={row.status === "active" ? "teal" : "slate"}>{row.teamName || "بدون تیم"}</Badge></div>
        {session.rights.org_chart_manage && row.id !== session.user.id && <div className="org-controls">
          <label className="field">مدیر مستقیم<select className="input" value={value.managerId} disabled={busyId === row.id} onChange={(event) => setDrafts((current) => ({ ...current, [row.id]: { ...draft(row), managerId: event.target.value } }))}><option value="">بدون مدیر مستقیم</option>{rows.filter((candidate) => candidate.id !== row.id && candidate.status === "active").map((candidate) => <option key={candidate.id} value={candidate.id}>{cleanName(candidate.name)} · {roleLabel(candidate.role)}</option>)}</select></label>
          <label className="field">تیم<select className="input" value={value.teamId} disabled={busyId === row.id || teams.loading || !!teams.error} onChange={(event) => setDrafts((current) => ({ ...current, [row.id]: { ...draft(row), teamId: event.target.value } }))}><option value="">بدون تیم</option>{teams.data?.data.filter((team) => team.status === "active").map((team) => <option key={team.id} value={team.id}>{team.name}{team.unitName ? ` · ${team.unitName}` : ""}</option>)}</select></label>
          <Button size="small" kind="primary" disabled={!changed || busyId === row.id} onClick={() => void save(row)}><Save size={15}/>{busyId === row.id ? "در حال ذخیره…" : "ذخیره جایگاه"}</Button>
        </div>}
        {changed && <div className="s4-notice org-change-preview" role="status"><strong>پیش‌نمایش انتخاب:</strong> مدیر مستقیم: {proposedManager ? cleanName(proposedManager.name) : "بدون مدیر"} · تیم: {proposedTeam?.name || "بدون تیم"}. این تغییر تا زمان ذخیره فقط محلی است.</div>}
        {row.unitName && <small className="org-unit">واحد سازمانی: {row.unitName}</small>}
      </article>
      {directReports.length > 0 && !folded && <ul className="org-tree-children">{tree(row.id, depth + 1, nextPath)}</ul>}
    </li>;
  });

  return <section className="panel s4-panel" aria-label="چارت سازمانی">
    <PanelHead title="چارت سازمانی" subtitle="مدیر مستقیم و تیم هر عضو را در محدوده مجاز مشاهده و تنظیم کنید." icon={<GitBranch size={19}/>}/>
    <div className="s4-notice"><ShieldCheck size={16}/> رابطه مدیر مستقیم برای سازمان‌دهی است. تغییر تیم می‌تواند محدوده نقش‌هایی را که مجوز تیم یا واحد دارند تغییر دهد؛ مدیر فروش و کارشناس فروش همچنان فقط لیدهای مستقیماً تخصیص‌یافته به خود را می‌بینند.</div>
    <label className="org-search"><Search size={16}/><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="جستجوی نام، نقش، تیم یا واحد…" aria-label="جستجو در چارت سازمانی"/></label>
    {!!visible.length && <div className="org-tools"><div className="org-unit-summary" aria-label="تعداد اعضا بر اساس واحد">{unitSummary.map(([unit, count]) => <span key={unit}><strong>{unit}</strong><small>{faNumber(count)} عضو</small></span>)}</div><div className="s4-row"><Button size="small" kind="quiet" onClick={() => setCollapsed(new Set())}>باز کردن همه شاخه‌ها</Button><Button size="small" kind="quiet" onClick={() => setCollapsed(new Set(visible.filter((row) => (children.get(row.id)?.length || 0) > 0).map((row) => row.id)))}>بستن همه شاخه‌ها</Button></div></div>}
    {members.loading && <Loading label="دریافت چارت سازمانی…"/>}
    {members.error && <Failure message={members.error} retry={members.reload}/>}
    {teams.error && session.rights.org_chart_manage && <Failure message={`فهرست تیم‌ها دریافت نشد: ${teams.error}`} retry={teams.reload}/>}
    {!members.loading && !members.error && !rows.length && <Empty title="عضوی در محدوده دسترسی نیست" text="پس از افزودن اعضا، جایگاه‌های سازمانی در این صفحه نمایش داده می‌شوند." icon={<UsersRound size={24}/>}/>}
    {!!rows.length && !visible.length && <Empty title="نتیجه‌ای پیدا نشد" text="عبارت جستجو را کوتاه‌تر کنید."/>}
    {!!visible.length && <ul className="org-tree" aria-label="درخت سازمانی">{tree("", 0, new Set())}</ul>}
    {session.rights.org_chart_manage && <p className="s4-muted">ذخیره هر ردیف به‌صورت جداگانه انجام می‌شود. سرور تغییرات خارج از محدوده و حلقه در زنجیره مدیران را رد می‌کند.</p>}
  </section>;
}

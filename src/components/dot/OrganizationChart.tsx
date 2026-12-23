"use client";

import { ArrowLeft, ChevronDown, ChevronLeft, Eye, GitBranch, Minus, Plus, Save, Search, ShieldCheck, UsersRound, X } from "lucide-react";
import { useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type PointerEvent } from "react";
import { faNumber } from "@/lib/jalali";
import { filterOrganizationMembers, type OrganizationMemberRecord } from "@/lib/organization-chart";
import { cleanName, roleLabel, type Session } from "@/types/crm";
import { Badge, Button, Empty, Failure, Loading, PanelHead, json, reason, request, useRemote, type OnToast } from "./ui";
import "./Stage4Panels.css";

type OrgMember = OrganizationMemberRecord;
type TeamOption = { id: string; name: string; unitName: string | null; status: string };
type OrgFilterStatus = "all" | "active" | "inactive";

export function OrganizationChart({
  session,
  toast,
  onChanged,
  openAssignedLeads,
  openMemberManagement,
}: {
  session: Session;
  toast: OnToast;
  onChanged: () => void;
  openAssignedLeads: (userId: string) => void;
  openMemberManagement: () => void;
}) {
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState("");
  const [teamFilter, setTeamFilter] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<OrgFilterStatus>("all");
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [drafts, setDrafts] = useState<Record<string, { managerId: string; teamId: string }>>({});
  const [busyId, setBusyId] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [draggedMemberId, setDraggedMemberId] = useState("");
  const [dropTargetId, setDropTargetId] = useState("");
  const panStart = useRef<{ pointerId: number; x: number; y: number; originX: number; originY: number } | null>(null);
  const members = useRemote<{ data: OrgMember[] }>("/api/org-chart", revision);
  const teams = useRemote<{ data: TeamOption[] }>(session.rights.org_chart_manage ? "/api/teams" : null, revision);
  const rows = useMemo(() => members.data?.data || [], [members.data]);
  const byId = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows]);
  const filtersActive = !!query.trim() || !!teamFilter || !!roleFilter || statusFilter !== "all";
  const filtered = useMemo(() => filterOrganizationMembers(rows, {
    query,
    teamId: teamFilter,
    role: roleFilter,
    status: statusFilter,
  }, roleLabel), [rows, query, teamFilter, roleFilter, statusFilter]);
  const visible = filtered.visible;
  const visibleIds = useMemo(() => new Set(visible.map((row) => row.id)), [visible]);
  const children = useMemo(() => {
    const grouped = new Map<string, OrgMember[]>();
    for (const row of visible) {
      const parent = row.managerId && visibleIds.has(row.managerId) ? row.managerId : "";
      grouped.set(parent, [...(grouped.get(parent) || []), row]);
    }
    return grouped;
  }, [visible, visibleIds]);
  const allChildren = useMemo(() => {
    const grouped = new Map<string, OrgMember[]>();
    for (const row of rows) if (row.managerId) grouped.set(row.managerId, [...(grouped.get(row.managerId) || []), row]);
    return grouped;
  }, [rows]);
  const teamOptions = useMemo(() => [...new Map(rows.filter((row) => row.teamId).map((row) => [row.teamId!, { id: row.teamId!, name: row.teamName || "بدون نام", unitName: row.unitName }])).values()]
    .sort((a, b) => a.name.localeCompare(b.name, "fa")), [rows]);
  const roleOptions = useMemo(() => [...new Set(rows.map((row) => row.role))]
    .sort((a, b) => roleLabel(a).localeCompare(roleLabel(b), "fa")), [rows]);
  const unitSummary = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of filtered.matched) {
      const unit = row.unitName || "بدون واحد سازمانی";
      counts.set(unit, (counts.get(unit) || 0) + 1);
    }
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b, "fa"));
  }, [filtered.matched]);
  const selectedMember = selectedMemberId ? byId.get(selectedMemberId) : undefined;
  const selectedManager = selectedMember?.managerId ? byId.get(selectedMember.managerId) : undefined;
  const canOpenSelectedLeads = !!selectedMember && (selectedMember.id === session.user.id || !!session.rights.reports || !!session.rights.assign || !!session.rights.manage);
  const canOpenMemberManagement = !!(session.rights.users || session.rights.manage);
  const draft = (row: OrgMember) => drafts[row.id] || { managerId: row.managerId || "", teamId: row.teamId || "" };
  const resetFilters = () => { setQuery(""); setTeamFilter(""); setRoleFilter(""); setStatusFilter("all"); };

  const startPan = (event: PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button,input,select,a,textarea,[draggable=true]")) return;
    panStart.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, originX: pan.x, originY: pan.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const movePan = (event: PointerEvent<HTMLDivElement>) => {
    const start = panStart.current;
    if (!start || start.pointerId !== event.pointerId) return;
    setPan({ x: start.originX + event.clientX - start.x, y: start.originY + event.clientY - start.y });
  };
  const stopPan = (event: PointerEvent<HTMLDivElement>) => {
    if (panStart.current?.pointerId === event.pointerId) panStart.current = null;
  };
  const chartKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button,input,select,a,textarea")) return;
    if (event.key === "+" || event.key === "=") { event.preventDefault(); setZoom((value) => Math.min(1.6, Number((value + 0.1).toFixed(2)))); }
    else if (event.key === "-") { event.preventDefault(); setZoom((value) => Math.max(0.6, Number((value - 0.1).toFixed(2)))); }
    else if (event.key === "Home" || event.key === "0") { event.preventDefault(); setZoom(1); setPan({ x: 0, y: 0 }); }
    else if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      const delta = event.shiftKey ? 60 : 24;
      setPan((value) => ({ x: value.x + (event.key === "ArrowLeft" ? delta : event.key === "ArrowRight" ? -delta : 0), y: value.y + (event.key === "ArrowUp" ? delta : event.key === "ArrowDown" ? -delta : 0) }));
    }
  };
  const startMemberDrag = (event: DragEvent<HTMLDivElement>, memberId: string) => {
    if (!session.rights.org_chart_manage || memberId === session.user.id) { event.preventDefault(); return; }
    setDraggedMemberId(memberId);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", memberId);
  };
  const dropMemberOnManager = (event: DragEvent<HTMLElement>, managerId: string) => {
    if (!session.rights.org_chart_manage) return;
    event.preventDefault();
    event.stopPropagation();
    const memberId = event.dataTransfer.getData("text/plain") || draggedMemberId;
    setDraggedMemberId("");
    setDropTargetId("");
    if (!memberId || memberId === managerId || memberId === session.user.id || !byId.has(memberId) || !byId.has(managerId)) return;
    const seen = new Set<string>();
    let currentManagerId: string | null = managerId;
    while (currentManagerId && !seen.has(currentManagerId)) {
      if (currentManagerId === memberId) {
        toast("این جابه‌جایی چرخهٔ مدیر ایجاد می‌کند و ذخیره نشد.", "error");
        return;
      }
      seen.add(currentManagerId);
      const currentManager = byId.get(currentManagerId);
      currentManagerId = currentManager ? draft(currentManager).managerId || null : null;
    }
    const row = byId.get(memberId);
    if (!row) return;
    setDrafts((current) => ({ ...current, [memberId]: { ...(current[memberId] || { managerId: row.managerId || "", teamId: row.teamId || "" }), managerId } }));
    setSelectedMemberId(memberId);
  };
  const save = async (row: OrgMember) => {
    const next = draft(row);
    if (next.managerId === (row.managerId || "") && next.teamId === (row.teamId || "")) return;
    setBusyId(row.id);
    try {
      await request(`/api/org-chart/users/${row.id}`, json("PATCH", { managerId: next.managerId, teamId: next.teamId }));
      setDrafts((current) => { const copy = { ...current }; delete copy[row.id]; return copy; });
      setRevision((value) => value + 1);
      onChanged();
      toast("جایگاه سازمانی ذخیره و برای ممیزی ثبت شد.");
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
    const visibleReports = children.get(row.id) || [];
    const directReports = allChildren.get(row.id) || [];
    const folded = !filtersActive && collapsed.has(row.id);
    const selected = selectedMemberId === row.id;
    return <li className="org-node" key={row.id} style={{ "--org-depth": depth } as CSSProperties}>
      <article className="org-card" data-selected={selected || undefined} data-drop-target={dropTargetId === row.id ? "true" : undefined} onDragEnter={(event) => { event.stopPropagation(); if (session.rights.org_chart_manage && draggedMemberId && draggedMemberId !== row.id) setDropTargetId(row.id); }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null) && dropTargetId === row.id) setDropTargetId(""); }} onDragOver={(event) => { if (session.rights.org_chart_manage && draggedMemberId && draggedMemberId !== row.id) event.preventDefault(); }} onDrop={(event) => dropMemberOnManager(event, row.id)}>
        <div className="org-person" draggable={session.rights.org_chart_manage && row.id !== session.user.id} onDragStart={(event) => startMemberDrag(event, row.id)} onDragEnd={() => { setDraggedMemberId(""); setDropTargetId(""); }}>
          {visibleReports.length > 0 && <button type="button" className="org-toggle" aria-label={`${folded ? "باز کردن" : "بستن"} زیرمجموعهٔ ${cleanName(row.name)}`} aria-expanded={!folded} onClick={() => setCollapsed((current) => { const next = new Set(current); if (next.has(row.id)) next.delete(row.id); else next.add(row.id); return next; })}>{folded ? <ChevronLeft size={16}/> : <ChevronDown size={16}/>}</button>}
          <span className="org-avatar" aria-hidden="true">{cleanName(row.name).slice(0, 1) || "؟"}</span>
          <button type="button" className="org-member-button" aria-pressed={selected} onClick={() => setSelectedMemberId(row.id)} aria-label={`جزئیات ${cleanName(row.name)}`}>
            <strong>{cleanName(row.name) || "بدون نام"}</strong>
            <small>{roleLabel(row.role)} · {row.status === "active" ? "فعال" : "غیرفعال"} · {faNumber(directReports.length)} گزارش مستقیم</small>
          </button>
          <Button size="small" kind="quiet" aria-label={`انتخاب ${cleanName(row.name)}`} onClick={() => setSelectedMemberId(row.id)}><Eye size={15}/></Button>
          <Badge tone={row.status === "active" ? "teal" : "slate"}>{row.teamName || "بدون تیم"}</Badge>
        </div>
        {session.rights.org_chart_manage && row.id !== session.user.id && <div className="org-controls">
          <label className="field">مدیر مستقیم<select className="input" value={value.managerId} disabled={busyId === row.id} onChange={(event) => setDrafts((current) => ({ ...current, [row.id]: { ...draft(row), managerId: event.target.value } }))}><option value="">بدون مدیر مستقیم</option>{rows.filter((candidate) => candidate.id !== row.id && candidate.status === "active").map((candidate) => <option key={candidate.id} value={candidate.id}>{cleanName(candidate.name)} · {roleLabel(candidate.role)}</option>)}</select></label>
          <label className="field">تیم<select className="input" value={value.teamId} disabled={busyId === row.id || teams.loading || !!teams.error} onChange={(event) => setDrafts((current) => ({ ...current, [row.id]: { ...draft(row), teamId: event.target.value } }))}><option value="">بدون تیم</option>{teams.data?.data.filter((team) => team.status === "active").map((team) => <option key={team.id} value={team.id}>{team.name}{team.unitName ? ` · ${team.unitName}` : ""}</option>)}</select></label>
          <Button size="small" kind="primary" disabled={!changed || busyId === row.id} onClick={() => void save(row)}><Save size={15}/>{busyId === row.id ? "در حال ذخیره…" : "ذخیره جایگاه"}</Button>
        </div>}
        {changed && <div className="s4-notice org-change-preview" role="status"><strong>پیش‌نمایش تغییر:</strong> مدیر مستقیم: {proposedManager ? cleanName(proposedManager.name) : "بدون مدیر"} · تیم: {proposedTeam?.name || "بدون تیم"}. تا زمان ذخیره، تغییر فقط محلی است.</div>}
        {row.unitName && <small className="org-unit">واحد سازمانی: {row.unitName}</small>}
      </article>
      {visibleReports.length > 0 && !folded && <ul className="org-tree-children">{tree(row.id, depth + 1, nextPath)}</ul>}
    </li>;
  });

  return <section className="panel s4-panel" aria-label="چارت سازمانی">
    <PanelHead title="چارت سازمانی" subtitle="ساختار مدیران و تیم‌ها را پیدا کنید، بررسی کنید و با مجوز سازمانی ویرایش کنید." icon={<GitBranch size={19}/>}/>
    <div className="s4-notice"><ShieldCheck size={16}/> چارت جایگاه مدیر و تیم را نمایش می‌دهد؛ عضویت سازمانی به‌تنهایی دسترسی لید ایجاد نمی‌کند. مدیر فروش و کارشناس فروش همچنان فقط پرونده‌های تخصیص‌یافتهٔ مستقیم را می‌بینند.</div>
    <label className="org-search"><Search size={16}/><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="جست‌وجوی نام، مدیر، نقش، تیم یا واحد…" aria-label="جست‌وجو در چارت سازمانی"/><span aria-live="polite">{faNumber(filtered.matched.length)} نتیجه</span></label>
    <div className="org-filterbar" aria-label="فیلترهای چارت سازمانی">
      <label className="field">تیم<select className="input" value={teamFilter} onChange={(event) => setTeamFilter(event.target.value)}><option value="">همهٔ تیم‌ها</option>{teamOptions.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}<option value="__unassigned">بدون تیم</option></select></label>
      <label className="field">نقش<select className="input" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}><option value="">همهٔ نقش‌ها</option>{roleOptions.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}</select></label>
      <label className="field">وضعیت<select className="input" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as OrgFilterStatus)}><option value="all">همهٔ وضعیت‌ها</option><option value="active">فعال</option><option value="inactive">غیرفعال</option></select></label>
      {filtersActive && <Button size="small" kind="quiet" onClick={resetFilters}><X size={15}/>پاک‌کردن فیلترها</Button>}
    </div>
    {!!visible.length && <div className="org-tools">
      <div className="org-unit-summary" aria-label="تعداد نتایج بر اساس واحد">{unitSummary.map(([unit, count]) => <span key={unit}><strong>{unit}</strong><small>{faNumber(count)} عضو منطبق</small></span>)}</div>
      <div className="s4-row"><Button size="small" kind="quiet" onClick={() => setCollapsed(new Set())}>باز کردن همهٔ شاخه‌ها</Button><Button size="small" kind="quiet" onClick={() => setCollapsed(new Set(visible.filter((row) => (children.get(row.id)?.length || 0) > 0).map((row) => row.id)))}>بستن همهٔ شاخه‌ها</Button><span className="org-zoom-tools"><Button size="small" kind="quiet" aria-label="کوچک‌نمایی چارت" disabled={zoom <= 0.6} onClick={() => setZoom((value) => Math.max(0.6, Number((value - 0.1).toFixed(2))))}><Minus size={14}/></Button><span aria-live="polite">{faNumber(Math.round(zoom * 100))}٪</span><Button size="small" kind="quiet" aria-label="بزرگ‌نمایی چارت" disabled={zoom >= 1.6} onClick={() => setZoom((value) => Math.min(1.6, Number((value + 0.1).toFixed(2))))}><Plus size={14}/></Button><Button size="small" kind="quiet" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}>بازنشانی نما</Button></span></div>
    </div>}
    {selectedMember && <aside className="org-selection" aria-label={`جزئیات ${cleanName(selectedMember.name)}`}>
      <div className="org-selection-heading"><div><span className="org-avatar" aria-hidden="true">{cleanName(selectedMember.name).slice(0, 1) || "؟"}</span><span><strong>{cleanName(selectedMember.name)}</strong><small>{roleLabel(selectedMember.role)} · {selectedMember.status === "active" ? "فعال" : "غیرفعال"}</small></span></div><Button size="small" kind="quiet" aria-label="بستن جزئیات عضو" onClick={() => setSelectedMemberId("")}><X size={16}/></Button></div>
      <dl className="org-selection-facts"><div><dt>تیم</dt><dd>{selectedMember.teamName || "بدون تیم"}</dd></div><div><dt>واحد</dt><dd>{selectedMember.unitName || "بدون واحد"}</dd></div><div><dt>مدیر مستقیم</dt><dd>{selectedManager ? cleanName(selectedManager.name) : "بدون مدیر"}</dd></div><div><dt>گزارش مستقیم</dt><dd>{faNumber(allChildren.get(selectedMember.id)?.length || 0)} نفر</dd></div></dl>
      <div className="org-selection-actions">{canOpenSelectedLeads && <Button size="small" kind="soft" onClick={() => openAssignedLeads(selectedMember.id)}>پرونده‌های این عضو<ArrowLeft size={15}/></Button>}{canOpenMemberManagement && <Button size="small" kind="quiet" onClick={openMemberManagement}>مدیریت اعضا و دسترسی‌ها<ArrowLeft size={15}/></Button>}</div>
      <small className="org-selection-note">نمایش پرونده‌ها از مسیر معمول فهرست لید انجام می‌شود و مجوزهای سمت سرور همچنان اعمال می‌شوند.</small>
    </aside>}
    {members.loading && <Loading label="دریافت چارت سازمانی…"/>}
    {members.error && <Failure message={members.error} retry={members.reload}/>}
    {teams.error && session.rights.org_chart_manage && <Failure message={`فهرست تیم‌ها دریافت نشد: ${teams.error}`} retry={teams.reload}/>}
    {!members.loading && !members.error && !rows.length && <Empty title="عضوی در محدودهٔ دسترسی نیست" text="پس از افزودن اعضا، جایگاه‌های سازمانی در این صفحه نمایش داده می‌شوند." icon={<UsersRound size={24}/>}/>}
    {!!rows.length && !visible.length && <Empty title="نتیجه‌ای پیدا نشد" text="فیلترها را پاک کنید یا عبارت جست‌وجو را کوتاه‌تر کنید." action={<Button kind="soft" onClick={resetFilters}>پاک‌کردن فیلترها</Button>}/>}
    {!!visible.length && <div className="org-viewport" tabIndex={0} role="region" aria-label="نمای تعاملی چارت سازمانی؛ با کلیدهای جهت‌نما حرکت، با مثبت و منفی بزرگ‌نمایی، و با Home بازنشانی کنید" onPointerDown={startPan} onPointerMove={movePan} onPointerUp={stopPan} onPointerCancel={stopPan} onKeyDown={chartKeyDown}><div className="org-canvas" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}><ul className="org-tree" aria-label="درخت سازمانی">{tree("", 0, new Set())}</ul></div></div>}
    {session.rights.org_chart_manage && <p className="s4-muted">تغییر مدیر یا تیم ابتدا در پیش‌نمایش محلی دیده می‌شود و با دکمهٔ ذخیره به API واقعی فرستاده می‌شود. سرور مجوز، محدوده و حلقهٔ مدیران را دوباره بررسی می‌کند.</p>}
  </section>;
}

"use client";

import { History, Pencil, Plus, ShieldCheck, UserMinus, UsersRound, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Badge, Button, Empty, Failure, Loading, PanelHead, json, reason, request, useRemote, type OnToast } from "@/components/dot/ui";
import { faNumber } from "@/lib/jalali";
import { roleLabel, type DataScope, type Session, type User } from "@/types/crm";
import "./Stage4Panels.css";

const phpMode = process.env.NEXT_PUBLIC_PHP === "1";

type TeamRow = { id: string; name: string; unitName: string | null; managerUserId: string | null; managerName: string | null; status: string; memberCount: number; activeLeadsCount: number };
type RoleRow = { id: string; roleKey: string; label: string; dataScope: DataScope; permissions: Record<string, boolean>; isSystem: boolean; memberCount?: number };
type AuditRow = { id: string; targetUserName: string | null; actorName: string | null; eventType: string; reason: string | null; createdAt: string };

const scopeLabels: Record<DataScope, string> = { self: "فقط پرونده‌های خود", team: "اعضای تیم", unit: "واحد سازمانی", all: "کل سازمان" };
const permLabels: [string, string][] = [
  ["create", "ایجاد پرونده"], ["edit", "ویرایش پرونده"], ["assign", "تخصیص کارشناس"], ["archive", "بایگانی/بازیابی"],
  ["reports", "گزارش مدیریتی"], ["personal_reports", "گزارش فردی"], ["activities", "ثبت فعالیت"], ["followups", "مدیریت پیگیری"],
  ["import", "ورود اکسل"], ["sync", "به‌روزرسانی اکسل"], ["export", "خروجی اکسل"], ["teams", "مدیریت تیم‌ها"], ["audit", "مشاهده ممیزی"],
  ["sms", "استفاده از مرکز پیامک"], ["sms_templates", "مدیریت قالب پیامک"], ["org_chart", "مشاهده چارت سازمانی"], ["org_chart_manage", "ویرایش چارت سازمانی"],
];

export function TeamAccessManager({ session, team, onChanged, toast }: { session: Session; team: User[]; onChanged: () => void; toast: OnToast }) {
  const [sub, setSub] = useState<"teams" | "roles" | "handover" | "audit">("teams");
  const [bump, setBump] = useState(0);
  const [busy, setBusy] = useState(false);

  const [teamName, setTeamName] = useState("");
  const [unitName, setUnitName] = useState("");
  const [teamMgr, setTeamMgr] = useState("");

  const [roleKey, setRoleKey] = useState("custom_");
  const [roleTitle, setRoleTitle] = useState("");
  const [roleScope, setRoleScope] = useState<DataScope>("team");
  const [rolePerms, setRolePerms] = useState<Record<string, boolean>>({ personal_reports: true, activities: true, followups: true, reports: true });
  const [editingRoleKey, setEditingRoleKey] = useState<string | null>(null);
  const [retiringRoleKey, setRetiringRoleKey] = useState("");
  const [replacementRoleKey, setReplacementRoleKey] = useState("");
  const [retireReason, setRetireReason] = useState("");

  const [deactivateId, setDeactivateId] = useState("");
  const [transferTo, setTransferTo] = useState("");
  const [handoverReason, setHandoverReason] = useState("");

  const teamsRes = useRemote<{ data: TeamRow[] }>(phpMode ? "/api/teams" : null, bump);
  const rolesRes = useRemote<{ data: RoleRow[] }>(phpMode ? "/api/roles" : null, bump);
  const auditRes = useRemote<{ data: AuditRow[] }>(phpMode && (session.rights.audit || session.rights.manage) ? "/api/access-audit" : null, bump);
  const activeMembers = team.filter((u) => u.status === "active");

  if (!phpMode) {
    return <section className="panel s4-panel">
      <PanelHead title="مدیریت تیم‌ها، نقش‌های چهارگانه/سفارشی و انتقال امن پرونده‌ها" subtitle="نیازمند اتصال به بک‌اند PHP و مهاجرت ۰۰۶" icon={<ShieldCheck size={19}/>}/>
      <div className="s4-notice">این بخش به مسیرهای واقعی <code>/api/teams</code>، <code>/api/roles</code>، <code>/api/users/&#123;id&#125;/deactivate</code> و <code>/api/access-audit</code> در <code>php-backend</code> (مهاجرت <code>006_rbac_activities_followups.sql</code>) متصل است. در حالت توسعه Next.js بدون بک‌اند PHP، داده ساختگی نمایش داده نمی‌شود.</div>
    </section>;
  }

  const createTeam = async (event: FormEvent) => {
    event.preventDefault();
    if (!teamName.trim() || busy) return;
    setBusy(true);
    try {
      await request("/api/teams", json("POST", { name: teamName.trim(), unitName: unitName.trim(), managerUserId: teamMgr || null }));
      setTeamName(""); setUnitName(""); setTeamMgr("");
      setBump((n) => n + 1); onChanged();
      toast("تیم جدید با ثبت ممیزی ایجاد شد.");
    } catch (err) { toast(reason(err), "error"); }
    finally { setBusy(false); }
  };

  const resetRoleForm = () => {
    setEditingRoleKey(null); setRoleKey("custom_"); setRoleTitle(""); setRoleScope("team");
    setRolePerms({ personal_reports: true, activities: true, followups: true, reports: true });
  };

  const saveRole = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await request("/api/roles", json(editingRoleKey ? "PATCH" : "POST", { roleKey: (editingRoleKey || roleKey).trim(), label: roleTitle.trim(), dataScope: roleScope, permissions: rolePerms }));
      resetRoleForm();
      setBump((n) => n + 1);
      toast(editingRoleKey ? "تغییرهای نقش ذخیره و ممیزی شد." : "نقش سفارشی ثبت شد.");
    } catch (err) { toast(reason(err), "error"); }
    finally { setBusy(false); }
  };

  const editRole = (role: RoleRow) => {
    if (role.isSystem || !session.rights.manage) return;
    setEditingRoleKey(role.roleKey); setRoleKey(role.roleKey); setRoleTitle(role.label); setRoleScope(role.dataScope);
    setRolePerms({ ...role.permissions });
  };

  const retireRole = async (event: FormEvent) => {
    event.preventDefault();
    if (!retiringRoleKey || !replacementRoleKey || retireReason.trim().length < 4 || busy) return;
    if (!window.confirm("نقش بازنشسته می‌شود، اعضای فعال به نقش جایگزین منتقل و نشست‌هایشان باطل می‌شود. ادامه می‌دهید؟")) return;
    setBusy(true);
    try {
      const result = await request<{ data: { movedMembers: number; sessionsRevoked: number } }>(`/api/roles/${retiringRoleKey}/retire`, json("POST", { replacementRoleKey, reason: retireReason.trim() }));
      setRetiringRoleKey(""); setReplacementRoleKey(""); setRetireReason(""); setBump((n) => n + 1); onChanged();
      toast(`نقش بازنشسته شد؛ ${faNumber(result.data.movedMembers)} عضو منتقل و نشست‌ها باطل شد.`);
    } catch (err) { toast(reason(err), "error"); }
    finally { setBusy(false); }
  };

  const runHandover = async (event: FormEvent) => {
    event.preventDefault();
    if (!deactivateId || busy) return;
    if (!window.confirm("حساب انتخاب‌شده غیرفعال، نشست‌های آن باطل و پرونده‌ها/پیگیری‌های باز منتقل شوند؟")) return;
    setBusy(true);
    try {
      const res = await request<{ message: string; transferredLeads: number; transferredFollowups: number }>(`/api/users/${deactivateId}/deactivate`, json("POST", {
        transferTo: transferTo || null,
        allowUnassigned: !transferTo,
        reason: handoverReason.trim() || "انتقال امن هنگام غیرفعال‌سازی کاربر",
      }));
      setDeactivateId(""); setTransferTo(""); setHandoverReason("");
      setBump((n) => n + 1); onChanged();
      toast(`${res.message} (${faNumber(res.transferredLeads)} پرونده و ${faNumber(res.transferredFollowups)} پیگیری منتقل شد.)`);
    } catch (err) { toast(reason(err), "error"); }
    finally { setBusy(false); }
  };

  return <section className="panel s4-panel" aria-label="مدیریت تیم‌ها، نقش‌ها و ممیزی دسترسی">
    <PanelHead title="تیم‌ها، نقش‌های چهارگانه/سفارشی و انتقال امن کاربر" subtitle="کنترل دسترسی سمت سرور با محدوده داده (خود، تیم، واحد، سازمان)" icon={<ShieldCheck size={19}/>}/>
    <div className="s4-tabs" role="tablist">
      <button type="button" className={`s4-tab${sub === "teams" ? " is-active" : ""}`} onClick={() => setSub("teams")}><UsersRound size={15}/> تیم‌ها و واحدها</button>
      <button type="button" className={`s4-tab${sub === "roles" ? " is-active" : ""}`} onClick={() => setSub("roles")}><ShieldCheck size={15}/> نقش‌ها و ماتریس مجوز</button>
      <button type="button" className={`s4-tab${sub === "handover" ? " is-active" : ""}`} onClick={() => setSub("handover")}><UserMinus size={15}/> غیرفعال‌سازی و انتقال امن</button>
      <button type="button" className={`s4-tab${sub === "audit" ? " is-active" : ""}`} onClick={() => setSub("audit")}><History size={15}/> ممیزی تغییرات دسترسی</button>
    </div>

    {sub === "teams" && <div className="s4-grid-2">
      <div className="s4-card-soft">
        <h4><Plus size={16}/> ایجاد تیم جدید</h4>
        <form className="s4-form" onSubmit={createTeam}>
          <label className="field">نام تیم<input className="input" value={teamName} onChange={(e) => setTeamName(e.target.value)} required placeholder="مثلاً تیم فروش غرب"/></label>
          <label className="field">واحد سازمانی (اختیاری)<input className="input" value={unitName} onChange={(e) => setUnitName(e.target.value)} placeholder="مثلاً واحد پروژه‌های پیمانکاری"/></label>
          <label className="field">مدیر تیم<select className="input" value={teamMgr} onChange={(e) => setTeamMgr(e.target.value)}><option value="">تعیین نشده</option>{activeMembers.map((u) => <option key={u.id} value={u.id}>{u.name} ({roleLabel(u.role)})</option>)}</select></label>
          <Button type="submit" kind="primary" disabled={busy}>ثبت تیم</Button>
        </form>
      </div>
      <div className="s4-card">
        <h4>تیم‌های ثبت‌شده</h4>
        {teamsRes.loading && <Loading label="دریافت تیم‌ها…"/>}
        {teamsRes.error && <Failure message={teamsRes.error} retry={teamsRes.reload}/>}
        {teamsRes.data?.data.length ? <ul className="s4-list">{teamsRes.data.data.map((t) => <li className="s4-item" key={t.id}>
          <div className="s4-row-between"><strong>{t.name}</strong><Badge tone="violet">{t.unitName || "بدون واحد"}</Badge></div>
          <p className="s4-muted">مدیر: {t.managerName || "—"} · اعضای فعال: {faNumber(t.memberCount)} · پرونده فعال: {faNumber(t.activeLeadsCount)}</p>
        </li>)}</ul> : !teamsRes.loading && <Empty title="تیمی ثبت نشده است"/>}
      </div>
    </div>}

    {sub === "roles" && <div className="s4-grid-2">
      <div className="s4-card-soft">
        <h4>{editingRoleKey ? <Pencil size={16}/> : <Plus size={16}/>} {editingRoleKey ? "ویرایش نقش سفارشی" : "تعریف نقش سفارشی (فقط مدیر سیستم)"}</h4>
        <form className="s4-form" onSubmit={saveRole}>
          <label className="field">کلید نقش (با custom_ شروع شود)<input className="input" dir="ltr" value={roleKey} onChange={(e) => setRoleKey(e.target.value)} required disabled={!!editingRoleKey} placeholder="custom_team_auditor"/></label>
          <label className="field">عنوان فارسی نقش<input className="input" value={roleTitle} onChange={(e) => setRoleTitle(e.target.value)} required placeholder="بازرس گزارش تیم"/></label>
          <label className="field">محدوده دسترسی به داده<select className="input" value={roleScope} onChange={(e) => setRoleScope(e.target.value as DataScope)}>{(Object.entries(scopeLabels) as [DataScope, string][]).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <div className="s4-checks">{permLabels.map(([k, label]) => <label key={k}><input type="checkbox" checked={!!rolePerms[k]} onChange={(e) => setRolePerms({ ...rolePerms, [k]: e.target.checked })}/> {label}</label>)}</div>
          <div className="s4-row-between">
            <Button type="submit" kind="primary" disabled={busy || !session.rights.manage}>{busy ? "در حال ذخیره…" : editingRoleKey ? "ذخیره تغییرهای نقش" : "ایجاد نقش سفارشی"}</Button>
            {editingRoleKey && <Button type="button" kind="quiet" disabled={busy} onClick={resetRoleForm}><X size={15}/> انصراف از ویرایش</Button>}
          </div>
        </form>
      </div>
      <div className="s4-card">
        <h4>نقش‌های سیستمی و سفارشی</h4>
        {rolesRes.loading && <Loading label="دریافت نقش‌ها…"/>}
        {rolesRes.error && <Failure message={rolesRes.error} retry={rolesRes.reload}/>}
        {rolesRes.data?.data.length ? <ul className="s4-list">{rolesRes.data.data.map((r) => <li className="s4-item" key={r.roleKey}>
          <div className="s4-row-between"><strong>{r.label} <code dir="ltr" style={{ fontSize: 11 }}>{r.roleKey}</code></strong><span className="s4-row-between"><Badge tone={r.isSystem ? "slate" : "teal"}>{scopeLabels[r.dataScope] ?? r.dataScope}</Badge>{!r.isSystem && session.rights.manage && <Button size="small" kind="quiet" aria-label={`ویرایش نقش ${r.label}`} onClick={() => editRole(r)}><Pencil size={14}/> ویرایش</Button>}</span></div>
          <p className="s4-muted">اعضای فعال: {faNumber(r.memberCount ?? 0)} · مجوزهای فعال: {permLabels.filter(([k]) => r.permissions[k]).map(([, l]) => l).join("، ") || "هیچ"}</p>
          {!r.isSystem && session.rights.manage && <div className="s4-row"><Button size="small" kind="danger" disabled={busy} onClick={() => { setRetiringRoleKey(retiringRoleKey === r.roleKey ? "" : r.roleKey); setReplacementRoleKey(rolesRes.data?.data.find((candidate) => candidate.roleKey !== r.roleKey)?.roleKey || ""); setRetireReason(""); }}><UserMinus size={14}/> {retiringRoleKey === r.roleKey ? "بستن بازنشستگی" : "بازنشسته‌کردن نقش"}</Button></div>}
          {retiringRoleKey === r.roleKey && <form className="role-retire" onSubmit={retireRole}>
            <div className="s4-warn">اعضای فعال به نقش جایگزین منتقل می‌شوند و نشست‌های فعلی آن‌ها باطل می‌شود. سرور هرگونه افزایش مجوز یا محدودهٔ داده را رد می‌کند.</div>
            <label className="field">نقش جایگزین<select className="input" value={replacementRoleKey} onChange={(event) => setReplacementRoleKey(event.target.value)} required><option value="">انتخاب نقش…</option>{rolesRes.data?.data.filter((candidate) => candidate.roleKey !== r.roleKey).map((candidate) => <option key={candidate.roleKey} value={candidate.roleKey}>{candidate.label} · {scopeLabels[candidate.dataScope] ?? candidate.dataScope}</option>)}</select></label>
            <label className="field">علت بازنشستگی<input className="input" value={retireReason} onChange={(event) => setRetireReason(event.target.value)} minLength={4} maxLength={500} required placeholder="مثلاً ادغام نقش‌های مشابه"/></label>
            <div className="s4-row"><Button type="submit" size="small" kind="danger" disabled={busy || !replacementRoleKey || retireReason.trim().length < 4}>{busy ? "در حال انتقال…" : "تأیید بازنشستگی"}</Button><Button type="button" size="small" kind="quiet" disabled={busy} onClick={() => setRetiringRoleKey("")}>انصراف</Button></div>
          </form>}
        </li>)}</ul> : !rolesRes.loading && <Empty title="نقشی یافت نشد"/>}
      </div>
    </div>}

    {sub === "handover" && <div className="s4-card-soft">
      <h4><UserMinus size={16}/> غیرفعال‌سازی حساب و انتقال امن پرونده‌ها و پیگیری‌ها</h4>
      <p className="s4-muted">نشست کاربر غیرفعال‌شده فوراً باطل می‌شود و تمام پرونده‌های فعال و پیگیری‌های برنامه‌ریزی‌شده او با ثبت سابقه تاریخچه به کاربر مقصد منتقل می‌شوند.</p>
      <form className="s4-form" onSubmit={runHandover}>
        <div className="s4-grid">
          <label className="field">کاربر برای غیرفعال‌سازی<select className="input" value={deactivateId} onChange={(e) => setDeactivateId(e.target.value)} required><option value="">انتخاب کنید…</option>{activeMembers.filter((u) => u.id !== session.user.id).map((u) => <option key={u.id} value={u.id}>{u.name} — {roleLabel(u.role)} ({faNumber(u.assignedCount ?? 0)} پرونده)</option>)}</select></label>
          <label className="field">انتقال پرونده‌ها و پیگیری‌ها به<select className="input" value={transferTo} onChange={(e) => setTransferTo(e.target.value)}><option value="">بدون انتقال (رهاسازی بدون مسئول)</option>{activeMembers.filter((u) => u.id !== deactivateId).map((u) => <option key={u.id} value={u.id}>{u.name} ({roleLabel(u.role)})</option>)}</select></label>
        </div>
        <label className="field">دلیل انتقال / غیرفعال‌سازی<input className="input" value={handoverReason} onChange={(e) => setHandoverReason(e.target.value)} placeholder="مثلاً جابه‌جایی سازمانی یا پایان همکاری"/></label>
        <Button type="submit" kind="danger" disabled={busy || !deactivateId || !session.rights.manage}>اجرای غیرفعال‌سازی و انتقال امن</Button>
      </form>
    </div>}

    {sub === "audit" && <div className="s4-card">
      <h4>سوابق تغییرات حساس دسترسی، نقش، تیم و انتقال</h4>
      {auditRes.loading && <Loading label="دریافت سوابق ممیزی…"/>}
      {auditRes.error && <Failure message={auditRes.error} retry={auditRes.reload}/>}
      {auditRes.data?.data.length ? <ul className="s4-list">{auditRes.data.data.map((a) => <li className="s4-item" key={a.id}>
        <div className="s4-row-between"><strong>{a.eventType}</strong><small className="s4-muted">{a.createdAt.replace("T", " ").replace("Z", "")}</small></div>
        <p className="s4-muted">هدف: {a.targetUserName || "—"} · انجام‌دهنده: {a.actorName || "سامانه"}{a.reason ? ` · علت: ${a.reason}` : ""}</p>
      </li>)}</ul> : !auditRes.loading && <Empty title="رویداد ممیزی ثبت نشده است"/>}
    </div>}
  </section>;
}

"use client";

import { Bookmark, Check, Trash2, Users } from "lucide-react";
import { useState } from "react";
import { Button, IconButton, json, reason, request, useRemote, type OnToast } from "@/components/dot/ui";
import type { Session } from "@/types/crm";
import "./CaseExtras.css";

const phpMode = process.env.NEXT_PUBLIC_PHP === "1";
type SavedView = { id: string; name: string; scope: "personal" | "shared"; query: Record<string, unknown>; isDefault: boolean };

export function SavedViews({ query, session, onApply, toast }: { query: string; session: Session; onApply: (query: string) => void; toast: OnToast }) {
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [saving, setSaving] = useState(false);
  const [bump, setBump] = useState(0);
  const views = useRemote<{ data: SavedView[] }>(phpMode ? "/api/views" : null, bump);
  const canShare = session.rights.manage || session.rights.assign;

  const save = async () => {
    const title = name.trim();
    if (title.length < 2) return toast("نام نما حداقل ۲ نویسه باشد.", "error");
    setSaving(true);
    try {
      await request("/api/views", json("POST", { name: title, scope: shared ? "shared" : "personal", query }));
      setName("");
      toast("نمای فیلتر ذخیره شد.");
      setBump((n) => n + 1);
    } catch (err) { toast(reason(err), "error"); }
    finally { setSaving(false); }
  };
  const remove = async (id: string) => {
    if (!window.confirm("این نمای ذخیره‌شده حذف شود؟")) return;
    try { await request(`/api/views/${id}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: "{}" }); setBump((n) => n + 1); toast("نما حذف شد."); }
    catch (err) { toast(reason(err), "error"); }
  };

  if (!phpMode) return <div className="saved-views-bar"><small className="report-muted">ذخیره نماها پس از استقرار PHP/MariaDB و مهاجرت ۰۰۵ فعال می‌شود.</small></div>;

  return <div className="saved-views-bar" aria-label="نماهای ذخیره‌شده">
    <Bookmark size={16} />
    <select className="input" aria-label="باز کردن نمای ذخیره‌شده" defaultValue="" onChange={(e) => { if (e.target.value) onApply(e.target.value); e.currentTarget.value = ""; }}>
      <option value="" disabled>نماهای ذخیره‌شده…</option>
      {views.data?.data.map((view) => <option key={view.id} value={new URLSearchParams(view.query as Record<string, string>).toString()}>{view.scope === "shared" ? "مشترک · " : "شخصی · "}{view.name}</option>)}
    </select>
    <input className="input" style={{ minHeight: 36, maxWidth: 180 }} value={name} placeholder="نام نمای فعلی" onChange={(e) => setName(e.target.value)} />
    <label className="saved-view-chip" style={{ fontSize: 12, color: "#66637a" }}><input type="checkbox" checked={shared} disabled={!canShare} onChange={(e) => setShared(e.target.checked)} /><Users size={14}/> مشترک</label>
    <Button size="small" kind="soft" onClick={save} disabled={saving}><Check size={15}/>{saving ? "در حال ذخیره…" : "ذخیره این فیلتر"}</Button>
    {views.data?.data.slice(0, 4).map((view) => <span className="case-tag" key={view.id}><button type="button" onClick={() => onApply(new URLSearchParams(view.query as Record<string, string>).toString())}>{view.name}</button><IconButton label={`حذف نمای ${view.name}`} onClick={() => void remove(view.id)}><Trash2 size={12}/></IconButton></span>)}
  </div>;
}

"use client";

import { AlertCircle, ChevronLeft, ChevronRight, CircleHelp, Database, LoaderCircle, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { faNumber } from "@/lib/jalali";
import { cleanName, stageLabel } from "@/types/crm";

export function Brand({ onClick, name = "SAZA CRM", subtitle = "مدیریت ارتباط با مشتریان" }: { onClick?: () => void; name?: string; subtitle?: string }) {
  return <button type="button" className="brand" onClick={onClick} aria-label={`${name}، نمای کلی`}>
    <span className="brand-mark" aria-hidden="true"><svg width="25" height="25" viewBox="0 0 28 28" fill="none"><circle cx="8" cy="8" r="3.8" fill="white"/><circle cx="20" cy="8" r="3.8" fill="white"/><circle cx="8" cy="20" r="3.8" fill="white"/><circle cx="20" cy="20" r="3.8" fill="#cfc0ff"/></svg></span>
    <span><strong dir="auto">{name}</strong><small>{subtitle}</small></span>
  </button>;
}

export function Button({ kind = "secondary", size = "normal", className = "", type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "primary" | "secondary" | "quiet" | "danger" | "soft"; size?: "normal" | "small" }) {
  return <button type={type} className={`btn btn-${kind}${size === "small" ? " btn-small" : ""} ${className}`} {...props} />;
}
export function IconButton({ label, className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" aria-label={label} title={label} className={`icon-btn ${className}`} {...props} />;
}
export function Badge({ children, tone = "slate", dot = false }: { children: ReactNode; tone?: string; dot?: boolean }) {
  return <span className={`badge tone-${tone}`}>{dot && <i aria-hidden="true" />}{children}</span>;
}
export function Stage({ stage, status }: { stage?: string | null; status?: string }) {
  const tone = status === "archived" ? "slate" : status === "won" ? "green" : status === "lost" ? "rose" : stage?.includes("مذاکره") ? "violet" : stage?.includes("پیش") ? "orange" : stage?.includes("نیاز") ? "teal" : stage ? "blue" : "slate";
  return <Badge dot tone={tone}>{status === "archived" ? "بایگانی" : stageLabel(stage)}</Badge>;
}
export function Avatar({ name, size = "normal", seed, tone }: { name: string; size?: "small" | "normal" | "large"; seed?: number; tone?: string }) {
  const title = cleanName(name);
  const initials = title.split(/[\s\u200c]+/).filter(Boolean).slice(0, 2).map((s) => Array.from(s)[0]).join(" ") || "•";
  const colors = ["violet", "teal", "blue", "orange", "rose"];
  const index = seed ?? Array.from(title).reduce((sum, c) => sum + (c.codePointAt(0) || 0), 0);
  return <span aria-hidden="true" className={`avatar avatar-${size} tone-${tone ?? colors[index % colors.length]}`}>{initials}</span>;
}
export function Heading({ title, subtitle, actions }: { title: string; subtitle: string; actions?: ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1><p>{subtitle}</p></div>{actions && <div className="heading-actions">{actions}</div>}</div>;
}
export function PanelHead({ title, subtitle, action, icon }: { title: string; subtitle?: string; action?: ReactNode; icon?: ReactNode }) {
  return <div className="panel-head"><div className="panel-heading">{icon && <span className="panel-icon">{icon}</span>}<div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div></div>{action && <div className="panel-actions">{action}</div>}</div>;
}
export function Loading({ label = "در حال دریافت اطلاعات…" }: { label?: string }) {
  return <div className="state-box" role="status"><LoaderCircle className="spin" size={23}/><p>{label}</p></div>;
}
export function Empty({ title = "موردی پیدا نشد", text, action, icon }: { title?: string; text?: string; action?: ReactNode; icon?: ReactNode }) {
  return <div className="state-box"><span className="state-icon">{icon || <Database size={22}/>}</span><strong>{title}</strong>{text && <p>{text}</p>}{action}</div>;
}
export function Failure({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="message message-error" role="alert"><AlertCircle size={18}/><span>{message}</span>{retry && <button type="button" onClick={retry}>تلاش دوباره</button>}</div>;
}
export function Hint({ children }: { children: ReactNode }) {
  return <div className="message message-hint"><CircleHelp size={17}/><span>{children}</span></div>;
}
export function Modal({ title, subtitle, icon, children, onClose, wide = false, busy = false, footer }: { title: string; subtitle?: string; icon?: ReactNode; children: ReactNode; onClose: () => void; wide?: boolean; busy?: boolean; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog?.showModal();
    return () => { dialog?.close(); document.body.style.overflow = old; };
  }, []);
  return <dialog ref={ref} aria-label={title} className={`dialog${wide ? " dialog-wide" : ""}`} onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }} onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <div className="dialog-frame"><div className="dialog-head"><div className="panel-heading">{icon && <span className="panel-icon">{icon}</span>}<div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div></div><IconButton label="بستن" disabled={busy} onClick={onClose}><X size={18}/></IconButton></div>
    <div className="dialog-body">{children}</div>{footer && <div className="dialog-footer">{footer}</div>}</div>
  </dialog>;
}
export function Pager({ page, limit, total, totalPages, onPage }: { page: number; limit: number; total: number; totalPages: number; onPage: (n: number) => void }) {
  return <div className="pager"><span>{total ? `نمایش ${faNumber((page - 1) * limit + 1)} تا ${faNumber(Math.min(page * limit, total))} از ${faNumber(total)}` : "بدون نتیجه"}</span><div><IconButton label="صفحه قبل" onClick={() => onPage(page - 1)} disabled={page <= 1}><ChevronRight size={16}/></IconButton><strong>{faNumber(page)} <small>/</small> {faNumber(totalPages)}</strong><IconButton label="صفحه بعد" onClick={() => onPage(page + 1)} disabled={page >= totalPages}><ChevronLeft size={16}/></IconButton></div></div>;
}

export type OnToast = (message: string, type?: "success" | "error") => void;
export function reason(err: unknown) { return err instanceof Error ? err.message : "عملیات انجام نشد."; }
export class RequestError extends Error {
  constructor(message: string, public readonly status: number) { super(message); }
}
export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  if(process.env.NEXT_PUBLIC_PHP==="1" && init?.method && init.method!=="GET"){
    const token=document.cookie.match(/(?:^|; *)(?:__Host-)?crm_csrf=([a-f0-9]+)/)?.[1] || "";
    const headers = new Headers(init.headers);
    if (!headers.has("Content-Type") && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
    headers.set("X-CSRF-Token", token);
    init={...init,body:init.body??"{}",headers};
  }
  const response = await fetch((process.env.NEXT_PUBLIC_CRM_BASE_PATH || "") + url, { ...init, cache: "no-store" });
  if(process.env.NEXT_PUBLIC_PHP==="1" && response.status===401 && !["/api/workspace","/api/auth/login"].includes(url)) location.reload();
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || body === null) throw new RequestError((body as { error?: string } | null)?.error || "ارتباط با سامانه برقرار نشد. دوباره تلاش کنید.", response.status);
  return body as T;
}
export function json(method: string, data: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) };
}
export function useRemote<T>(url: string | null, revision = 0, debounce = 0) {
  const [state, setState] = useState<{ data: T | null; error: string; errorStatus: number | null; url: string | null; version: number }>({ data: null, error: "", errorStatus: null, url: null, version: -1 });
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((n) => n + 1), []);
  const token = revision * 1_000_000 + version;
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    const start = setTimeout(async () => {
      try {
        const data = await request<T>(url, { signal: controller.signal });
        if (!controller.signal.aborted) setState({ data, error: "", errorStatus: null, url, version: token });
      } catch (err) {
        if (!controller.signal.aborted) setState({ data: null, error: reason(err), errorStatus: err instanceof RequestError ? err.status : null, url, version: token });
      }
    }, debounce);
    return () => { clearTimeout(start); controller.abort(); };
  }, [url, token, debounce]);
  return { data: state.url === url ? state.data : null, error: state.url === url && state.version === token ? state.error : "", errorStatus: state.url === url && state.version === token ? state.errorStatus : null, loading: !!url && (state.url !== url || state.version !== token), reload };
}
export function saveBlob(blob: Blob, file: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href; a.download = file; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1500);
}
export async function fileDownload(url: string, fallback: string) {
  if(process.env.NEXT_PUBLIC_PHP==="1"){
    const {data}=await request<{data:Record<string,string>[]}>(url);
    const {exportColumns,idLabel}=await import("@/types/crm");
    const rows=[[idLabel,...exportColumns.map(pair=>pair[1])],...data.map(row=>[row.id,...exportColumns.map(([key])=>row[key]??"")])];
    if(fallback.endsWith(".csv")){
      const {csvCell}=await import("@/lib/spreadsheet");
      return saveBlob(new Blob(["\ufeff",rows.map(row=>row.map(csvCell).join(",")).join("\r\n")],{type:"text/csv"}),fallback);
    }
    const excel=await import("@e965/xlsx");
    const book=excel.utils.book_new();
    excel.utils.book_append_sheet(book,excel.utils.aoa_to_sheet(rows),"CRM");
    return saveBlob(new Blob([excel.write(book,{bookType:"xlsx",type:"array"})]),fallback);
  }
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    const text = await res.json().catch(() => null);
    throw new Error(text?.error || "دریافت فایل انجام نشد.");
  }
  const name = res.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] || fallback;
  saveBlob(await res.blob(), name);
}

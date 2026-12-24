"use client";
/** Scoped primitives. Icons are from lucide-react (verified dependency in reference package.json). */
import { AlertCircle, Check, ChevronDown, Copy, Inbox, LoaderCircle, ShieldCheck, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { attemptDeviceHandoff, browserHandoffEnvironment, CAPABILITY_REASONS, createSingleFlight, detectDeviceLinkSupport, faNumber, initials } from "./communications.logic";
import type { CommunicationsCapabilities, HandoffOutcome, HostResult, LeadsPagination, Resource } from "./communications.types";

export function Btn({ kind = "secondary", size = "normal", className = "", type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "primary" | "secondary" | "soft" | "quiet" | "danger"; size?: "normal" | "small" }) {
  return <button type={type} className={`saza-comm-btn saza-comm-btn--${kind} ${size === "small" ? "saza-comm-btn--small" : ""} ${className}`} {...props} />;
}
export function Badge({ children, tone = "slate", dot = false }: { children: ReactNode; tone?: "violet" | "green" | "orange" | "rose" | "slate"; dot?: boolean }) {
  return <span className={`saza-comm-badge saza-comm-tone-${tone}`}>{dot && <i aria-hidden="true" />}{children}</span>;
}
export function Avatar({ name, small = false }: { name: string; small?: boolean }) { return <span className={`saza-comm-avatar${small ? " is-small" : ""}`} aria-hidden="true">{initials(name)}</span>; }
export function Notice({ children, tone = "info", icon }: { children: ReactNode; tone?: "info" | "warn" | "error" | "success"; icon?: ReactNode }) {
  return <div className={`saza-comm-notice saza-comm-notice--${tone}`} role={tone === "error" ? "alert" : "status"}>{icon || (tone === "error" ? <AlertCircle size={17} aria-hidden="true" /> : tone === "success" ? <Check size={17} aria-hidden="true" /> : <ShieldCheck size={17} aria-hidden="true" />)}<div>{children}</div></div>;
}
export function AccessNotice({ capability }: { capability: keyof CommunicationsCapabilities }) { return <Notice tone="info"><strong>این عمل در دسترس نیست.</strong> {CAPABILITY_REASONS[capability]}</Notice>; }
export function Loading({ label = "در حال دریافت اطلاعات…" }: { label?: string }) { return <div className="saza-comm-state" role="status"><LoaderCircle size={23} className="saza-comm-spin" aria-hidden="true" /><p>{label}</p></div>; }
export function Empty({ title = "موردی پیدا نشد", text, action }: { title?: string; text?: string; action?: ReactNode }) { return <div className="saza-comm-state"><Inbox size={28} aria-hidden="true" /><strong>{title}</strong>{text && <p>{text}</p>}{action}</div>; }
export function Failure({ message, retry }: { message: string; retry?: () => void }) { return <div className="saza-comm-notice saza-comm-notice--error" role="alert"><AlertCircle size={17} aria-hidden="true" /><div>{message}</div>{retry && <button type="button" className="saza-comm-link" onClick={retry}>تلاش دوباره</button>}</div>; }
export function ResourceGate<T>({ resource, loadingLabel, empty, retry, children }: { resource: Resource<T[]>; loadingLabel?: string; empty: ReactNode; retry?: () => void; children: (data: T[]) => ReactNode }) {
  if (resource.status === "idle" || resource.status === "loading") return <Loading label={loadingLabel} />;
  if (resource.status === "error") return <Failure message={resource.error || "دریافت اطلاعات ممکن نشد."} retry={retry} />;
  if (resource.status === "uncertain") return <Notice tone="warn"><strong>نتیجهٔ دریافت نامشخص است.</strong> {resource.error || "وضعیت را بازخوانی کنید."}{retry && <button type="button" className="saza-comm-link" onClick={retry}>بازخوانی</button>}</Notice>;
  if (resource.status === "forbidden") return <Notice tone="info"><strong>دسترسی ندارید.</strong> {resource.error || "مجوز این داده در میزبان تأیید نشده است."}</Notice>;
  if (!resource.data?.length) return <>{empty}</>;
  return <>{children(resource.data)}</>;
}
/** Shared progressive paging for every lead picker/list in communications. */
export function LeadPageControl({ pagination, loadMore }: { pagination?: LeadsPagination; loadMore?: () => Promise<HostResult<void>> }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  if (!pagination) return null;
  const loaded = Math.min(pagination.page * pagination.limit, pagination.total);
  const hasMore = pagination.page < pagination.totalPages;
  const run = async () => {
    if (busy || !hasMore || !loadMore) return;
    setBusy(true); setError(null);
    try {
      const result = await loadMore();
      if (result.status !== "success") setError(result.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "خطای ناشناخته");
    } finally { setBusy(false); }
  };
  return <div className="saza-comm-inline" aria-live="polite">
    <span className="saza-comm-muted">{faNumber(loaded)} از {faNumber(pagination.total)} پروندهٔ قابل‌دسترسی بارگذاری شده</span>
    {error && <Notice tone="error">بارگذاری پرونده‌های بیشتر انجام نشد: {error}</Notice>}
    {hasMore && loadMore ? <Btn kind="secondary" size="small" disabled={busy} onClick={() => void run()}>{busy ? "در حال بارگذاری…" : `بارگذاری ${faNumber(pagination.limit)} پروندهٔ بعدی`}</Btn> : hasMore ? <span className="saza-comm-muted">بارگذاری صفحهٔ بعد از میزبان در دسترس نیست.</span> : <span className="saza-comm-muted">همهٔ پرونده‌های قابل‌دسترسی بارگذاری شده‌اند.</span>}
  </div>;
}
export function Field({ label, hint, required, children }: { label: ReactNode; hint?: ReactNode; required?: boolean; children: ReactNode }) { return <label className="saza-comm-field"><span className="saza-comm-field-label">{label}{required && <b aria-hidden="true"> *</b>}</span>{children}{hint && <small>{hint}</small>}</label>; }
export function SectionHead({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) { return <div className="saza-comm-section-head"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</div>; }
export function Details({ title, children, className = "", open }: { title: ReactNode; children: ReactNode; className?: string; open?: boolean }) { return <details open={open} className={`saza-comm-details ${className}`}><summary>{title}<ChevronDown size={15} aria-hidden="true" /></summary><div>{children}</div></details>; }

export function Dialog({ title, subtitle, children, footer, onClose, busy = false, wide = false }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode; onClose: () => void; busy?: boolean; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current; const prev = document.activeElement as HTMLElement | null; const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden"; d?.showModal();
    return () => { d?.close(); document.body.style.overflow = overflow; prev?.focus?.(); };
  }, []);
  return <dialog ref={ref} className={`saza-comm-dialog${wide ? " is-wide" : ""}`} aria-label={title} dir="rtl" onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }} onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <div className="saza-comm-dialog-frame"><div className="saza-comm-dialog-head"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button type="button" className="saza-comm-icon-btn" onClick={onClose} disabled={busy} aria-label="بستن"><X size={19} /></button></div><div className="saza-comm-dialog-body">{children}</div>{footer && <div className="saza-comm-dialog-foot">{footer}</div>}</div>
  </dialog>;
}
export function ConfirmDialog({ title, text, onConfirm, onClose, busy = false, danger = false, confirm = "تأیید", feedback }: { title: string; text: ReactNode; onConfirm: () => void; onClose: () => void; busy?: boolean; danger?: boolean; confirm?: string; feedback?: ReactNode }) {
  return <Dialog title={title} onClose={onClose} busy={busy} footer={<><Btn onClick={onClose} disabled={busy}>انصراف</Btn><Btn kind={danger ? "danger" : "primary"} disabled={busy} onClick={onConfirm}>{busy ? "در حال ثبت…" : confirm}</Btn></>}><p>{text}</p>{feedback}</Dialog>;
}

/** One in-flight operation. Synchronous ref lock prevents double clicks before React commits state. */
export function useOperation<T>() {
  const single = useRef(createSingleFlight<T>()); const inFlight = useRef(false); const [busy, setBusy] = useState(false); const [result, setResult] = useState<HostResult<T> | null>(null);
  const run = useCallback(async (fn: () => Promise<HostResult<T>>): Promise<HostResult<T> | null> => {
    if (inFlight.current) return null; inFlight.current = true; setBusy(true); setResult(null); const next = await single.current(fn); setResult(next); setBusy(false); inFlight.current = false; return next;
  }, []);
  return { busy, result, run, reset: () => setResult(null) };
}
export function OperationFeedback({ result, retry, refresh }: { result: HostResult<unknown> | null; retry?: () => void; refresh?: () => void }) {
  if (!result || result.status === "success") return null;
  if (result.status === "error") return <Failure message={result.message} retry={result.retryable !== false ? retry : undefined} />;
  return <Notice tone="warn"><strong>نتیجهٔ ثبت نامشخص است.</strong> {result.message} {refresh && <button type="button" className="saza-comm-link" onClick={refresh}>بازخوانی وضعیت</button>}</Notice>;
}
export function StepStrip({ current, steps }: { current: number; steps: string[] }) {
  return <ol className="saza-comm-steps" aria-label="مراحل کار">{steps.map((s, i) => <li key={s} className={i === current ? "is-active" : i < current ? "is-done" : ""} aria-current={i === current ? "step" : undefined}><span>{i < current ? <Check size={12} /> : new Intl.NumberFormat("fa-IR").format(i + 1)}</span>{s}</li>)}</ol>;
}

export async function copyText(text: string): Promise<boolean> {
  try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; } } catch { /* fallback */ }
  try { const t = document.createElement("textarea"); t.value = text; t.style.position = "fixed"; t.style.opacity = "0"; document.body.append(t); t.select(); const ok = document.execCommand("copy"); t.remove(); return ok; } catch { return false; }
}
export function CopyButton({ text, label = "کپی", onCopy }: { text: string; label?: string; onCopy?: (ok: boolean) => void }) {
  const [state, setState] = useState<"idle" | "ok" | "error">("idle");
  const copy = async () => { const ok = await copyText(text); setState(ok ? "ok" : "error"); onCopy?.(ok); };
  return <Btn size="small" kind="quiet" onClick={() => void copy()} aria-live="polite">{state === "ok" ? <Check size={14} /> : <Copy size={14} />}{state === "ok" ? "کپی شد" : state === "error" ? "کپی نشد؛ متن را انتخاب کنید" : label}</Btn>;
}
export function useDeviceHandoff(mode: "auto" | "unsupported" = "auto") {
  const lock = useRef(false); const [busy, setBusy] = useState(false);
  const support = mode === "unsupported" ? { likely: false, reason: "این محیط برنامهٔ گوشی را باز نمی‌کند؛ شماره و متن را کپی کنید." } : typeof navigator !== "undefined" ? detectDeviceLinkSupport(navigator.userAgent, navigator.maxTouchPoints > 0) : { likely: false, reason: "" };
  const open = async (url: string): Promise<HandoffOutcome | null> => { if (lock.current) return null; lock.current = true; setBusy(true); try { if (mode === "unsupported") return "unsupported"; if (!support.likely) return "open_unconfirmed"; return await attemptDeviceHandoff(url, browserHandoffEnvironment()); } finally { lock.current = false; setBusy(false); } };
  return { open, busy, support };
}
export function HandoffFeedback({ outcome, channel }: { outcome: HandoffOutcome | null; channel: "sms" | "call" }) {
  if (!outcome) return null;
  if (outcome === "opened_likely") return <Notice tone="warn"><strong>احتمال بازشدن برنامه.</strong> مرورگر فقط از دست‌دادن فوکوس را دیده است؛ {channel === "sms" ? "ارسال یا تحویل پیام" : "انجام تماس"} تأیید نشده است.</Notice>;
  return <Notice tone="warn"><strong>بازشدن تأیید نشده.</strong> {outcome === "unsupported" ? "این محیط برنامهٔ گوشی را باز نمی‌کند." : "مرورگر پاسخ قابل‌اعتمادی از برنامهٔ گوشی نگرفت."} شماره{channel === "sms" ? " و متن" : ""} را کپی کنید.</Notice>;
}

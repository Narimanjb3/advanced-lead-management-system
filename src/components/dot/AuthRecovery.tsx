"use client";

// Password recovery screens. They call POST /api/auth/password/forgot and /reset, which exist only in the
// PHP/MariaDB backend (php-backend). Outside PHP mode they explain that recovery is unavailable instead of
// pretending to send mail.
import { ArrowRight, CircleCheck, KeyRound, LockKeyhole, MailCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { Button, json, reason, request } from "@/components/dot/ui";
import "./ReportsPanel.css";

export const recoveryAvailable = process.env.NEXT_PUBLIC_PHP === "1";

// Mirrors credentials() in php-backend/src/common.php: strlen() counts bytes, so limits are byte based.
export function passwordProblem(password: string, confirm: string): string {
  const bytes = new TextEncoder().encode(password).length;
  if (bytes < 14) return "رمز عبور باید حداقل ۱۴ نویسه لاتین (یا معادل آن) باشد.";
  if (bytes > 72) return "رمز عبور بیش از حد طولانی است (حداکثر ۷۲ بایت).";
  if (password.includes("\u0000")) return "رمز عبور شامل نویسه نامعتبر است.";
  if (password !== confirm) return "تکرار رمز عبور با رمز اصلی یکسان نیست.";
  return "";
}

export function ForgotPasswordPanel() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    setError(""); setMessage(""); setBusy(true);
    try {
      const response = await request<{ message: string }>("/api/auth/password/forgot", json("POST", { email }));
      setMessage(response.message);
    } catch (err) {
      setError(reason(err));
    } finally {
      setBusy(false);
    }
  };
  if (!recoveryAvailable) {
    return <div className="auth-help"><strong>بازیابی رمز عبور</strong><p>در این محیط بازیابی رمز فعال نیست. با مدیر فضای کاری تماس بگیرید.</p></div>;
  }
  if (!open) {
    return <div className="auth-help"><strong>رمز عبور را فراموش کرده‌اید؟</strong><p>لینک یک‌بارمصرف بازیابی به ایمیل ثبت‌شده ارسال می‌شود.</p><Button kind="quiet" onClick={() => setOpen(true)}><KeyRound size={16}/> درخواست بازیابی رمز</Button></div>;
  }
  return <div className="auth-help recovery-panel">
    <strong>درخواست بازیابی رمز</strong>
    {message ? <div className="auth-success" role="status"><CircleCheck size={18}/><span>{message}</span></div> : <form className="auth-form" onSubmit={submit}>
      <label className="field">ایمیل حساب کاربری<input className="input auth-input" dir="ltr" name="email" type="email" autoComplete="username" required disabled={busy} placeholder="name@example.com"/></label>
      {error && <div className="auth-error" role="alert">{error}</div>}
      <Button type="submit" kind="primary" className="auth-submit" disabled={busy}><MailCheck size={18}/>{busy ? "در حال ارسال…" : "ارسال راهنمای بازیابی"}</Button>
    </form>}
    <Button kind="quiet" size="small" onClick={() => { setOpen(false); setMessage(""); setError(""); }}><ArrowRight size={15}/> بازگشت به ورود</Button>
  </div>;
}

const subscribeNothing = () => () => {};

function readFragmentToken(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.hash.replace(/^#/, "")).get("token") ?? "";
}

export function ResetPasswordForm() {
  // The token travels in the URL fragment so it is not sent to servers or written to access logs.
  const ready = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const [token] = useState(readFragmentToken);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  useEffect(() => {
    if (window.location.hash.includes("token=")) window.history.replaceState(null, "", window.location.pathname);
  }, []);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    const problem = passwordProblem(password, String(data.get("confirm") ?? ""));
    setError("");
    if (problem) { setError(problem); return; }
    setBusy(true);
    try {
      const response = await request<{ message: string }>("/api/auth/password/reset", json("POST", { token, password }));
      setDone(response.message);
    } catch (err) {
      setError(reason(err));
    } finally {
      setBusy(false);
    }
  };
  return <main className="auth-screen" dir="rtl">
    <section className="auth-card" aria-labelledby="reset-title">
      <div className="auth-brand"><span className="auth-mark" aria-hidden="true"><LockKeyhole size={25}/></span><span><strong>SAZA CRM</strong><small>بازیابی رمز عبور</small></span></div>
      <div className="auth-heading"><span>رمز جدید</span><h1 id="reset-title">تعیین رمز عبور جدید</h1><p>رمز جدید باید حداقل ۱۴ نویسه داشته باشد. پس از تغییر، همه نشست‌های قبلی بسته می‌شوند.</p></div>
      {!recoveryAvailable ? <div className="auth-error" role="alert">بازیابی رمز فقط در نسخه عملیاتی سرویس PHP فعال است.</div>
        : !ready ? null
        : done ? <div className="auth-success" role="status"><CircleCheck size={18}/><span>{done}</span><Link className="auth-link" href="/">ورود به فضای کاری</Link></div>
        : !token ? <div className="auth-error" role="alert">لینک بازیابی کامل نیست. از لینک ایمیل استفاده کنید یا دوباره درخواست دهید.</div>
        : <form className="auth-form" onSubmit={submit}>
          <label className="field">رمز عبور جدید<input className="input auth-input" dir="ltr" name="password" type="password" autoComplete="new-password" required disabled={busy}/></label>
          <label className="field">تکرار رمز عبور جدید<input className="input auth-input" dir="ltr" name="confirm" type="password" autoComplete="new-password" required disabled={busy}/></label>
          {error && <div className="auth-error" role="alert">{error}</div>}
          <Button type="submit" kind="primary" className="auth-submit" disabled={busy}><KeyRound size={18}/>{busy ? "در حال ذخیره…" : "ذخیره رمز جدید"}</Button>
        </form>}
    </section>
  </main>;
}

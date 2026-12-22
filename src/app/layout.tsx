import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/vazirmatn";
import "./globals.css";
import "./saza-redesign.css";

export const metadata: Metadata = {
  title: "SAZA CRM | داشبورد مدیریت فروش",
  description: "فضای کاری مدیریت سرنخ‌ها، پیگیری فروش و عملیات داده برای تیم‌های پیمانکاری.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="fa" dir="rtl"><body>{children}</body></html>;
}

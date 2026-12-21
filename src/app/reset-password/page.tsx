import type { Metadata } from "next";
import { ResetPasswordForm } from "@/components/dot/AuthRecovery";

export const metadata: Metadata = {
  title: "SAZA CRM | بازیابی رمز عبور",
  robots: { index: false, follow: false },
};

export default function ResetPasswordPage() {
  return <ResetPasswordForm />;
}

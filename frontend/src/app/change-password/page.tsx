import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { ChangePasswordForm } from "@/components/auth/ChangePasswordForm";

export const metadata: Metadata = { title: "Change password" };

export default function ChangePasswordPage() {
  return (
    <AuthShell
      title="Change password"
      subtitle="Confirm with your current password — every other session is signed out when it changes."
    >
      <ChangePasswordForm />
    </AuthShell>
  );
}
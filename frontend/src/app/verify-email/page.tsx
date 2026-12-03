import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth/AuthShell";
import { VerifyEmailCard } from "@/components/auth/VerifyEmailCard";
import { Skeleton } from "@/components/ui/States";

export const metadata: Metadata = { title: "Verify email" };

export default function VerifyEmailPage() {
  return (
    <AuthShell title="Email verification" subtitle="One click and you are done.">
      <Suspense fallback={<Skeleton className="h-24 w-full" />}>
        <VerifyEmailCard />
      </Suspense>
    </AuthShell>
  );
}

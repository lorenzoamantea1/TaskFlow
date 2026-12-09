"use client";

import Link from "next/link";
import { LayoutDashboard } from "lucide-react";
import { useAuthStore } from "@/stores/auth";

export function LandingCta() {
  const ready = useAuthStore((state) => state.ready);
  const authenticated = useAuthStore(
    (state) => state.status === "authenticated" && state.user !== null,
  );

  if (ready && authenticated) {
    return (
      <Link href="/dashboard" className="btn btn-primary h-10 px-4">
        <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
        Open dashboard
      </Link>
    );
  }

  return (
    <div className="flex flex-wrap gap-3">
      <Link href="/register" className="btn btn-primary h-10 px-4">
        Create free account
      </Link>
      <Link href="/login" className="btn btn-ghost h-10 px-4">
        Sign in
      </Link>
    </div>
  );
}

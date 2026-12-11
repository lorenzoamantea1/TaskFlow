"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CircleCheck, CircleX, Loader2 } from "lucide-react";
import { api } from "@/services/api";

export function VerifyEmailCard() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [result, setResult] = useState<{ kind: "verified" | "error"; message: string } | null>(
    null,
  );

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api.auth
      .verifyEmail(token)
      .then((verified) => {
        if (cancelled) return;
        setResult({ kind: "verified", message: `Email ${verified.email} is now verified.` });
      })
      .catch((error: Error) => {
        if (cancelled) return;
        setResult({ kind: "error", message: error.message || "This link is no longer valid." });
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (!token) {
    return (
      <div className="space-y-4">
        <p className="flex items-start gap-2 rounded-md bg-danger-tint p-3 text-ui text-danger-text">
          <CircleX className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          This verification link is missing its token.
        </p>
        <Link href="/profile" className="btn btn-primary h-10 w-full">
          Go to profile
        </Link>
      </div>
    );
  }

  if (!result) {
    return (
      <p className="flex items-center gap-2 text-ui text-ink-3">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Verifying your email…
      </p>
    );
  }

  const ok = result.kind === "verified";
  const message = result.message;

  return (
    <div className="space-y-4">
      <p
        // audit-8 a11y P3-2: announce the verification outcome when this
        // result replaces the "Verifying…" state.
        role={ok ? "status" : "alert"}
        className={`flex items-start gap-2 rounded-md p-3 text-ui ${
          ok ? "bg-success-tint text-success-text" : "bg-danger-tint text-danger-text"
        }`}
      >
        {ok ? (
          <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        ) : (
          <CircleX className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        )}
        {message}
      </p>
      <Link href={ok ? "/dashboard" : "/profile"} className="btn btn-primary h-10 w-full">
        {ok ? "Open dashboard" : "Go to profile"}
      </Link>
    </div>
  );
}

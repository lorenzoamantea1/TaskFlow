"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/stores/auth";

/** Bounces signed-out visitors to `/login`. */
export function useRequireAuth(): void {
  const router = useRouter();
  const ready = useAuthStore((state) => state.ready);
  const status = useAuthStore((state) => state.status);

  useEffect(() => {
    if (ready && status === "anonymous") router.replace("/login");
  }, [ready, status, router]);
}

/** Keeps signed-in users away from the auth screens. */
export function useRedirectIfAuthenticated(): void {
  const router = useRouter();
  const ready = useAuthStore((state) => state.ready);
  const status = useAuthStore((state) => state.status);

  useEffect(() => {
    if (ready && status === "authenticated") router.replace("/dashboard");
  }, [ready, status, router]);
}

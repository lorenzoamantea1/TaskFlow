import { Suspense } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { Skeleton } from "@/components/ui/States";

/*
 * Instant navigation: the authenticated shell gates on a client-only auth
 * store, so every segment below suspends during the optimistic validation
 * render and Next drops it with an "instant-unrendered-segment" error.
 * Each page under this layout therefore opts out with
 * `export const instant = false`; client navigation to these routes is a
 * plain RSC fetch either way.
 */

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<AppShellFallback />}>
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}

function AppShellFallback() {
  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-64 shrink-0 border-r border-line p-4 lg:block">
        <Skeleton className="h-8 w-32" />
        <div className="mt-6 space-y-2">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      </aside>
      <div className="flex-1 p-6">
        <Skeleton className="h-8 w-48" />
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      </div>
    </div>
  );
}

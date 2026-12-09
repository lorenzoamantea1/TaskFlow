"use client";

import { Suspense, useState } from "react";
import { KanbanSquare, Loader2 } from "lucide-react";
import { Sidebar } from "@/components/shell/Sidebar";
import { Topbar } from "@/components/shell/Topbar";
import { Skeleton } from "@/components/ui/States";
import { useRequireAuth } from "@/hooks/useAuthGuard";
import { useWebSocket } from "@/hooks/useWebSocket";
import { useAuthStore } from "@/stores/auth";
import { APP_NAME } from "@/utils/cn";

export function AppShell({ children }: { children: React.ReactNode }) {
  const ready = useAuthStore((state) => state.ready);
  const authenticated = useAuthStore(
    (state) => state.status === "authenticated" && state.user !== null,
  );
  useRequireAuth();
  const { connected, reconnecting } = useWebSocket(authenticated);
  const [drawerOpen, setDrawerOpen] = useState(false);

  if (!ready || !authenticated) {
    return <ShellSplash />;
  }

  return (
    <div className="flex min-h-screen">
      <a
        href="#main-content"
        className="fixed left-4 top-4 z-50 -translate-y-24 rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-slate-50 shadow-lg transition-transform focus:translate-y-0 dark:bg-slate-100 dark:text-slate-900"
      >
        Skip to content
      </a>
      <Suspense fallback={<SidebarSkeleton />}>
        <Sidebar open={drawerOpen} onClose={() => setDrawerOpen(false)} />
      </Suspense>

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          onOpenMenu={() => setDrawerOpen(true)}
          wsConnected={connected}
          wsReconnecting={reconnecting}
        />
        <main id="main-content" tabIndex={-1} className="flex-1 px-4 py-6 sm:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}

function ShellSplash() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3">
      <span className="grid h-10 w-10 place-items-center rounded-lg bg-slate-900 text-slate-50 dark:bg-slate-100 dark:text-slate-900">
        <KanbanSquare className="h-5 w-5" aria-hidden="true" />
      </span>
      <p className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Loading {APP_NAME}…
      </p>
    </div>
  );
}

function SidebarSkeleton() {
  return (
    <aside className="hidden w-64 shrink-0 border-r border-slate-200 p-4 dark:border-slate-800 lg:block">
      <Skeleton className="h-8 w-32" />
      <div className="mt-6 space-y-2">
        {Array.from({ length: 7 }).map((_, index) => (
          <Skeleton key={index} className="h-9 w-full" />
        ))}
      </div>
    </aside>
  );
}

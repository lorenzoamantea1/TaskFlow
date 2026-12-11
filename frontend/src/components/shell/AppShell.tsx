"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { KanbanSquare, Loader2 } from "lucide-react";
import { CommandPalette } from "@/components/CommandPalette";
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

  // audit-8 a11y P2-1: move focus to <main> on client-side navigation so
  // keyboard/screen-reader users get an announcement that a new page loaded
  // (the skip link already targets #main-content). Skipped on first mount so
  // deep links don't fight the browser's own focus placement.
  const pathname = usePathname();
  const mainRef = useRef<HTMLElement | null>(null);
  const skipFirstFocus = useRef(true);
  useEffect(() => {
    if (skipFirstFocus.current) {
      skipFirstFocus.current = false;
      return;
    }
    mainRef.current?.focus();
  }, [pathname]);

  if (!ready || !authenticated) {
    return <ShellSplash />;
  }

  return (
    <div className="flex min-h-screen">
      <a
        href="#main-content"
        className="fixed left-4 top-4 z-50 -translate-y-24 rounded-md bg-ink-1 px-3 py-2 text-ui font-medium text-canvas shadow-e2 transition-transform focus:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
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
        <main
          id="main-content"
          ref={mainRef}
          tabIndex={-1}
          className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
        >
          {children}
        </main>
      </div>

      {/* Batch 6 §7: global Cmd/Ctrl+K palette, mounted once per shell. */}
      <CommandPalette />
    </div>
  );
}

function ShellSplash() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3">
      <span className="grid h-10 w-10 place-items-center rounded-lg bg-ink-1 text-canvas">
        <KanbanSquare className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
      </span>
      <p className="flex items-center gap-2 text-ui text-ink-3">
        <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
        Loading {APP_NAME}…
      </p>
    </div>
  );
}

function SidebarSkeleton() {
  return (
    <aside className="hidden w-60 shrink-0 border-r border-line p-4 lg:block">
      <Skeleton className="h-8 w-32" />
      <div className="mt-6 space-y-2">
        {Array.from({ length: 7 }).map((_, index) => (
          <Skeleton key={index} className="h-8 w-full" />
        ))}
      </div>
    </aside>
  );
}
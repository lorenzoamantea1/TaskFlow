"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Bell,
  KanbanSquare,
  LayoutDashboard,
  Settings,
  Users,
  FolderKanban,
  UserCircle,
  X,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { useUnreadNotificationCount } from "@/hooks/useNotifications";
import { useAuthStore } from "@/stores/auth";
import { cn } from "@/utils/cn";
import { APP_NAME } from "@/utils/cn";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/teams", label: "Teams", icon: Users },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/profile", label: "Profile", icon: UserCircle },
  { href: "/settings", label: "Settings", icon: Settings },
];

function isActive(pathname: string, href: string): boolean {
  if (href === "/dashboard") return pathname === "/" || pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function Sidebar({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const pathname = usePathname();
  const user = useAuthStore((state) => state.user);
  const unreadQuery = useUnreadNotificationCount();
  const unread = unreadQuery.data ?? 0;

  const asideRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Navigating dismisses the mobile drawer — otherwise it keeps covering the
  // new page until the user closes it by hand.
  useEffect(() => {
    onCloseRef.current();
  }, [pathname]);

  // Drawer keyboard/scroll behaviour: Escape closes, focus lands inside on
  // open, and the page behind stops scrolling while it covers the viewport.
  useEffect(() => {
    if (!open) return;
    asideRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  return (
    <>
      {open && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={onClose}
          className="animate-overlay-fade fixed inset-0 z-30 bg-slate-900/50 lg:hidden"
          tabIndex={-1}
        />
      )}
      <aside
        ref={asideRef}
        tabIndex={-1}
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-slate-200 bg-white outline-none transition-transform duration-200 dark:border-slate-800 dark:bg-slate-900 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-center justify-between px-4 py-4">
          <Link
            href="/dashboard"
            className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100"
          >
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-slate-900 text-slate-50 dark:bg-slate-100 dark:text-slate-900">
              <KanbanSquare className="h-4 w-4" aria-hidden="true" />
            </span>
            {APP_NAME}
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="btn btn-ghost px-2 lg:hidden"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 px-2 py-2">
          {NAV.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex items-center gap-3 rounded-md px-3 py-2 text-sm transition",
                  active
                    ? "bg-slate-100 font-medium text-slate-900 dark:bg-slate-800 dark:text-slate-100"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200",
                )}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-indigo-500"
                  />
                )}
                <item.icon
                  className={cn(
                    "h-4 w-4",
                    active && "text-indigo-600 dark:text-indigo-400",
                  )}
                  aria-hidden="true"
                />
                <span className="flex-1">{item.label}</span>
                {item.href === "/notifications" && unread > 0 && (
                  <span className="num rounded-full bg-slate-900 px-1.5 py-0.5 text-slate-50 dark:bg-slate-100 dark:text-slate-900">
                    {unread > 99 ? "99+" : unread}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-2 dark:border-slate-800">
          <Link
            href="/profile"
            className="flex items-center gap-3 rounded-md px-2 py-2 transition hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Avatar name={user?.username} avatarUrl={user?.avatar_url} size="sm" />
            <span className="min-w-0 flex-1 text-xs">
              <span className="block truncate font-medium text-slate-700 dark:text-slate-300">
                {user?.username ?? "Signed out"}
              </span>
              <span className="block truncate text-slate-500 dark:text-slate-400">
                {user?.email}
              </span>
            </span>
          </Link>
        </div>
      </aside>
    </>
  );
}

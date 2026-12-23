"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { BrandMark } from "@/components/ui/BrandMark";
import { Icon } from "@/components/ui/Icon";
import { useUnreadNotificationCount } from "@/hooks/useNotifications";
import { useAuthStore } from "@/stores/auth";
import { useDialogA11y } from "@/components/ui/Modal";
import { cn } from "@/utils/cn";
import { NAV, type NavItem } from "./nav";

const GROUP_LABELS: Record<NavItem["group"], string> = {
  workspace: "Workspace",
  you: "You",
  admin: "Admin",
};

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
  // The Admin row exists only for platform admins (users.is_admin).
  const items = useMemo(
    () => NAV.filter((item) => !item.adminOnly || !!user?.is_admin),
    [user],
  );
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

  // The off-canvas drawer must leave the tab order and the accessibility tree
  // when closed (mobile only — on desktop it is always visible). Declared
  // before the dialog effect so the trap can key off it (audit-8 a11y P2-2).
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 1023px)");
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const hiddenFromAssistiveTech = !open && isMobile;

  // audit-8 a11y P2-2: while the drawer is open on mobile it behaves as a
  // modal dialog — Escape closes, Tab is trapped inside, focus moves in on
  // open and returns to the trigger on close (shared implementation with
  // ui/Modal). The body scroll lock stays here (the hook doesn't own it).
  const drawerActive = open && isMobile;
  // The hook keys off `open` (not drawerActive): Escape/trap/focus-restore
  // must work the moment the drawer opens even if matchMedia hasn't reported
  // mobile yet; only the dialog ROLE is gated on the mobile check below.
  useDialogA11y({ open, panelRef: asideRef, onClose });
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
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
          className="animate-overlay-fade fixed inset-0 z-30 bg-scrim lg:hidden"
          tabIndex={-1}
        />
      )}
      <aside
        ref={asideRef}
        tabIndex={-1}
        inert={hiddenFromAssistiveTech}
        aria-hidden={hiddenFromAssistiveTech || undefined}
        role={drawerActive ? "dialog" : undefined}
        aria-modal={drawerActive ? true : undefined}
        aria-label={drawerActive ? "Navigation" : undefined}
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-72 shrink-0 flex-col border-r border-line bg-surface outline-none transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:w-60 lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-14 shrink-0 items-center justify-between px-4">
          <BrandMark href="/dashboard" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="btn btn-ghost h-10 w-10 p-0 lg:hidden"
          >
            <Icon icon={X} className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label="Main" className="flex-1 space-y-0.5 overflow-y-auto px-3 py-2">
          {items.map((item, index) => {
            const active = isActive(pathname, item.href);
            const showGroup = index === 0 || items[index - 1].group !== item.group;
            return (
              <div key={item.href}>
                {showGroup && (
                  <p className="px-2.5 pb-1 pt-4 text-caption font-medium text-ink-3">
                    {GROUP_LABELS[item.group]}
                  </p>
                )}
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex h-10 items-center gap-2.5 rounded-md px-2.5 text-ui lg:h-8 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    active
                      ? "bg-surface-2 font-medium text-ink-1"
                      : "text-ink-2 hover:bg-surface-2/60 hover:text-ink-1",
                  )}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-accent"
                    />
                  )}
                  <Icon
                    icon={item.icon}
                    className={cn("h-4 w-4", active ? "text-accent" : "text-ink-3")}
                  />
                  <span className="flex-1">{item.label}</span>
                  {item.href === "/notifications" && unread > 0 && (
                    <span className="rounded-full bg-accent-soft px-1.5 font-mono text-micro font-medium tabular-nums text-accent-strong">
                      {unread > 99 ? "99+" : unread}
                    </span>
                  )}
                </Link>
              </div>
            );
          })}
        </nav>

        <div className="border-t border-line p-2">
          <Link
            href="/profile"
            className="flex h-10 items-center gap-2.5 rounded-md px-2 transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Avatar name={user?.username} avatarUrl={user?.avatar_url} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-ui font-medium text-ink-1">
                {user?.username ?? "Signed out"}
              </span>
              <span className="block truncate text-micro text-ink-3">{user?.email}</span>
            </span>
          </Link>
        </div>
      </aside>
    </>
  );
}
"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/States";
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
} from "@/hooks/useNotifications";
import { formatRelative } from "@/utils/dates";
import { cn } from "@/utils/cn";
import type { AppNotification } from "@/types/api";

/** The popover previews only the newest few rows (Batch 6 §6). */
const POPOVER_PAGE_SIZE = 5;

/**
 * Topbar bell → notifications popover (Batch 6 §6): the ~5 newest
 * notifications, row click marks read + navigates (mirrors NotificationsView),
 * "Mark all read", and a "View all" link. Closes on outside click and Escape;
 * the unread badge semantics of the old link are preserved on the trigger.
 */
export function NotificationsPopover({ unread }: { unread: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const notificationsQuery = useNotifications({ page_size: POPOVER_PAGE_SIZE });
  const markRead = useMarkNotificationRead();
  const markAllRead = useMarkAllNotificationsRead();

  // Outside click + Escape dismissal (same contract as the account menu).
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const items = notificationsQuery.data?.items ?? [];

  const openRow = (item: AppNotification) => {
    if (!item.is_read) markRead.mutate(item.id);
    setOpen(false);
    if (item.link) router.push(item.link);
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        className="btn btn-ghost relative h-10 w-10 p-0 sm:h-8 sm:w-8"
      >
        <Icon icon={Bell} className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 font-mono text-[10px] font-medium leading-none text-on-accent">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="animate-menu-in absolute right-0 top-full z-30 mt-1.5 w-[calc(100vw-2rem)] max-w-sm origin-top-right overflow-hidden rounded-lg border border-line bg-surface shadow-e2 sm:w-80"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
            <p className="text-ui font-semibold text-ink-1">Notifications</p>
            <button
              type="button"
              disabled={unread === 0 || markAllRead.isPending}
              onClick={() => markAllRead.mutate()}
              className="inline-flex items-center gap-1 text-caption font-medium text-accent-strong transition-colors hover:underline disabled:cursor-not-allowed disabled:text-ink-3 disabled:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <Icon icon={CheckCheck} className="h-3.5 w-3.5" />
              {markAllRead.isPending ? "Marking…" : "Mark all read"}
            </button>
          </div>

          <div className="max-h-80 overflow-y-auto">
            {notificationsQuery.isLoading && (
              <div className="space-y-2 p-3" aria-label="Loading notifications">
                {Array.from({ length: 3 }).map((_, index) => (
                  <Skeleton key={index} className="h-10 w-full" />
                ))}
              </div>
            )}

            {notificationsQuery.isError && (
              <p role="alert" className="px-3 py-4 text-center text-ui text-danger-text">
                Notifications could not be loaded.
              </p>
            )}

            {notificationsQuery.data !== undefined && items.length === 0 && (
              <p className="px-3 py-6 text-center text-ui text-ink-3">
                You’re all caught up.
              </p>
            )}

            {items.length > 0 && (
              <ul className="divide-y divide-line">
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => openRow(item)}
                      className={cn(
                        "flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent",
                        !item.is_read && "bg-accent-soft/40",
                      )}
                    >
                      {!item.is_read && (
                        <span
                          aria-hidden="true"
                          className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                        />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span
                            className={cn(
                              "truncate text-ui",
                              !item.is_read
                                ? "font-semibold text-ink-1"
                                : "font-medium text-ink-2",
                            )}
                          >
                            {item.title}
                          </span>
                          <span className="num shrink-0 whitespace-nowrap text-micro text-ink-3">
                            {formatRelative(item.created_at)}
                          </span>
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-caption text-ink-3">
                          {item.message}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="border-t border-line p-2">
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="flex h-8 items-center justify-center rounded-md text-ui font-medium text-accent-strong transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
            >
              View all
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
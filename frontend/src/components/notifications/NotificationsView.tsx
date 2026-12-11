"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRightCircle,
  AtSign,
  Bell,
  CalendarClock,
  CheckCheck,
  Inbox,
  MailPlus,
  MessageSquare,
  Trash2,
  UserPlus,
} from "lucide-react";
import { PageHeader } from "@/components/shell/Blocks";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/States";
import { Tabs, Pagination } from "@/components/ui/Tabs";
import { PillBadge } from "@/components/ui/Badge";
import { Icon } from "@/components/ui/Icon";
import { Menu } from "@/components/ui/Menu";
import { ConfirmDialog } from "@/components/ui/Modal";
import { useDeleteNotification, useMarkNotificationRead, useMarkAllNotificationsRead, useNotifications } from "@/hooks/useNotifications";
import {
  NOTIFICATION_TYPES,
  type AppNotification,
  type NotificationType,
} from "@/types/api";
import { NOTIFICATION_TYPE_LABELS } from "@/utils/labels";
import { formatRelative } from "@/utils/dates";
import { cn } from "@/utils/cn";

/*
 * Notification icon + tint families (plan §4.9): one icon per type, and the
 * type chip uses a quiet tint pair by family — social = accent, deadline =
 * amber family, danger = red family.
 */
const TYPE_ICONS: Record<NotificationType, typeof Bell> = {
  assignment: UserPlus,
  comment: MessageSquare,
  deadline: CalendarClock,
  overdue: AlertTriangle,
  invitation: MailPlus,
  status_change: ArrowRightCircle,
  mention: AtSign,
};

const TYPE_CHIP: Record<NotificationType, string> = {
  assignment: "bg-accent-soft text-accent-strong ring-accent/25",
  comment: "bg-accent-soft text-accent-strong ring-accent/25",
  mention: "bg-accent-soft text-accent-strong ring-accent/25",
  invitation: "bg-accent-soft text-accent-strong ring-accent/25",
  status_change: "bg-accent-soft text-accent-strong ring-accent/25",
  deadline: "bg-status-in-review-tint text-status-in-review-text ring-status-in-review-dot/25",
  overdue: "bg-danger-tint text-danger-text ring-danger/25",
};

const TYPE_SQUIRCLE: Record<NotificationType, string> = {
  assignment: "bg-accent-soft text-accent-strong",
  comment: "bg-accent-soft text-accent-strong",
  mention: "bg-accent-soft text-accent-strong",
  invitation: "bg-accent-soft text-accent-strong",
  status_change: "bg-accent-soft text-accent-strong",
  deadline: "bg-status-in-review-tint text-status-in-review-text",
  overdue: "bg-danger-tint text-danger-text",
};

/** Chip styling shared by the "All" and per-type filter chips. */
function chipClass(active: boolean): string {
  return cn(
    "inline-flex h-6 items-center gap-1.5 rounded-sm border px-2.5 text-caption font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
    active
      ? "border-accent-soft-2 bg-accent-soft text-accent-strong"
      : "border-line bg-surface text-ink-2 hover:bg-surface-2",
  );
}

export function NotificationsView() {
  const router = useRouter();
  const [tab, setTab] = useState<"unread" | "all">("unread");
  const [page, setPage] = useState(1);
  const pageSize = 25;
  // Server-side type filter (Batch 6): the API now accepts `type=csv`, so
  // filtering happens BEFORE pagination and the list can never silently
  // hide part of a page. `null` = All. The query key includes the filters,
  // so each chip combination caches independently.
  const [typeFilter, setTypeFilter] = useState<NotificationType | null>(null);

  const notificationsQuery = useNotifications({
    unread_only: tab === "unread" || undefined,
    type: typeFilter ? [typeFilter] : undefined,
    page,
    page_size: pageSize,
  });
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const remove = useDeleteNotification();
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const envelope = notificationsQuery.data;
  const items = envelope?.items ?? [];

  /*
   * Opening a notification always marks it read first (row click AND the
   * explicit "Open" button share this handler) — previously only the row
   * click did, so "Open" on an unread item navigated away while the badge
   * still counted it.
   */
  const openNotification = (item: AppNotification) => {
    if (!item.is_read) markRead.mutate(item.id);
    if (item.link) router.push(item.link);
  };

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Assignments, comments, deadlines and invitations."
        actions={
          <button
            type="button"
            className="btn btn-ghost"
            disabled={markAll.isPending || (envelope?.unread_count ?? 0) === 0}
            onClick={() => markAll.mutate()}
          >
            <CheckCheck className="h-4 w-4" aria-hidden="true" />
            Mark all read
          </button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          label="Notification filter"
          value={tab}
          onChange={(value) => {
            setTab(value);
            setPage(1);
          }}
          tabs={[
            { value: "unread", label: "Unread", count: envelope?.unread_count },
            { value: "all", label: "All", count: envelope?.total },
          ]}
        />
      </div>

      {/* Type filter chips (Batch 6 §3): All + one chip per NOTIFICATION_TYPES
          value. Selecting a type re-queries the server with `type=csv`;
          clicking the active chip (or "All") clears the filter. Works
          alongside the unread/all tabs. */}
      <div
        role="group"
        aria-label="Filter by type"
        className="mb-4 flex flex-wrap gap-1.5"
      >
        <button
          type="button"
          aria-pressed={typeFilter === null}
          onClick={() => {
            setTypeFilter(null);
            setPage(1);
          }}
          className={chipClass(typeFilter === null)}
        >
          All
        </button>
        {NOTIFICATION_TYPES.map((type) => {
          const on = typeFilter === type;
          return (
            <button
              key={type}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setTypeFilter(on ? null : type);
                setPage(1);
              }}
              className={chipClass(on)}
            >
              {NOTIFICATION_TYPE_LABELS[type]}
            </button>
          );
        })}
      </div>

      {notificationsQuery.isLoading && <SkeletonRows rows={6} />}

      {notificationsQuery.isError && (
        <ErrorState
          title="Notifications could not be loaded"
          onRetry={() => void notificationsQuery.refetch()}
          retrying={notificationsQuery.isFetching}
        />
      )}

      {envelope && items.length === 0 && (
        <EmptyState
          icon={
            tab === "unread" ? (
              <CheckCheck className="h-6 w-6" aria-hidden="true" />
            ) : (
              <Inbox className="h-6 w-6" aria-hidden="true" />
            )
          }
          title={tab === "unread" ? "You're all caught up" : "No notifications yet"}
          description={
            typeFilter
              ? `Nothing here of type “${NOTIFICATION_TYPE_LABELS[typeFilter]}” yet.`
              : "Activity on your tasks and projects will show up here."
          }
        />
      )}

      {items.length > 0 && (
        // Unread rows sit on --surface and pop out of the canvas-tinted
        // container (plan §4.9), paired with a dot and weight — never color
        // alone (§9.6). No overflow-hidden: kebab popups must escape.
        <div className="rounded-lg border border-line-strong bg-canvas">
          <ul className="divide-y divide-line">
            {items.map((item) => {
              const IconComponent = TYPE_ICONS[item.type];
              const clickable = Boolean(item.link);
              return (
                <li
                  key={item.id}
                  className={cn(
                    "group flex items-start gap-3 px-4 py-3 transition-colors first:rounded-t-lg last:rounded-b-lg",
                    item.is_read ? "bg-canvas" : "bg-surface",
                  )}
                >
                  <span
                    className={cn(
                      "mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md",
                      TYPE_SQUIRCLE[item.type],
                    )}
                  >
                    <Icon icon={IconComponent} className="h-4 w-4" />
                  </span>
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    onClick={() => openNotification(item)}
                    disabled={!clickable && item.is_read}
                  >
                    <p className="flex items-center gap-2">
                      {!item.is_read && (
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                        />
                      )}
                      <span
                        className={cn(
                          "truncate text-ui",
                          item.is_read ? "font-medium text-ink-2" : "font-semibold text-ink-1",
                        )}
                      >
                        {/* audit-8 a11y P3-15: mirror the popover's sr-only
                            unread prefix (audit-6 F7) — here unread is
                            otherwise signalled only by weight/tint/dot. */}
                        {!item.is_read && <span className="sr-only">Unread: </span>}
                        {item.title}
                      </span>
                    </p>
                    <p className="mt-0.5 truncate text-caption text-ink-2">{item.message}</p>
                    <p className="mt-1 flex items-center gap-2 text-micro text-ink-3">
                      <PillBadge className={TYPE_CHIP[item.type]}>
                        {NOTIFICATION_TYPE_LABELS[item.type]}
                      </PillBadge>
                      <span className="num">{formatRelative(item.created_at)}</span>
                    </p>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    {!item.is_read && (
                      <button
                        type="button"
                        className="btn btn-ghost h-7 px-2 text-caption"
                        onClick={() => markRead.mutate(item.id)}
                      >
                        Mark read
                      </button>
                    )}
                    {clickable && (
                      <button
                        type="button"
                        className="btn btn-ghost h-7 px-2 text-caption"
                        onClick={() => openNotification(item)}
                      >
                        Open
                      </button>
                    )}
                    <Menu
                      label="Notification actions"
                      width="w-40"
                      items={[
                        {
                          key: "delete",
                          label: "Delete",
                          icon: <Icon icon={Trash2} className="h-4 w-4" />,
                          danger: true,
                          onSelect: () => setConfirmDeleteId(item.id),
                        },
                      ]}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {envelope && envelope.total > pageSize && (
        <Pagination page={page} pageSize={pageSize} total={envelope.total} onPageChange={setPage} />
      )}

      <ConfirmDialog
        open={confirmDeleteId !== null}
        title="Delete this notification?"
        description="It is removed from your list for good."
        confirmLabel="Delete"
        busy={pendingDeleteId !== null}
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={() => {
          if (confirmDeleteId === null) return;
          const id = confirmDeleteId;
          setPendingDeleteId(id);
          remove.mutate(id, {
            onSettled: () => {
              setPendingDeleteId(null);
              setConfirmDeleteId(null);
            },
          });
        }}
      />
    </>
  );
}
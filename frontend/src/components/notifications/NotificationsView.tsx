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
import { useNotifications, useMarkAllNotificationsRead } from "@/hooks/useNotifications";
import { useDeleteNotification, useMarkNotificationRead } from "@/hooks/useNotifications";
import { useSettingsStore } from "@/stores/settings";
import {
  NOTIFICATION_TYPES,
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

export function NotificationsView() {
  const router = useRouter();
  const [tab, setTab] = useState<"unread" | "all">("unread");
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const notificationsQuery = useNotifications({
    unread_only: tab === "unread" || undefined,
    page,
    page_size: pageSize,
  });
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const remove = useDeleteNotification();
  const notificationFilters = useSettingsStore((state) => state.notificationFilters);
  const toggleFilter = useSettingsStore((state) => state.toggleNotificationFilter);
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const envelope = notificationsQuery.data;
  const pageItems = envelope?.items ?? [];
  const items = pageItems.filter((item) => notificationFilters[item.type]);

  /*
   * Filter honesty (IMPROVEMENT_PLAN §5.7): GET /api/notifications only
   * supports `unread_only`/`page`/`page_size` (API_CONTRACT §notifications),
   * so type filters necessarily run client-side AFTER server pagination —
   * a page can hold fewer matches than its size suggests, or look empty.
   * Least-invasive honest option: keep server pagination and name what is
   * hidden — a count note above the list when the filter hides part of a
   * page, and an explicit empty state when it hides all of it. (Passing the
   * types to the server would need a backend `type` param; fetching a larger
   * client window would fight the pagination envelope.)
   */
  const hiddenTypes = NOTIFICATION_TYPES.filter((type) => !notificationFilters[type]);
  const hiddenCount = pageItems.length - items.length;
  const filteredEmpty =
    envelope !== undefined && pageItems.length > 0 && items.length === 0;
  const hiddenLabel =
    hiddenTypes.length === 1
      ? NOTIFICATION_TYPE_LABELS[hiddenTypes[0]]
      : hiddenTypes.map((type) => NOTIFICATION_TYPE_LABELS[type]).join(", ");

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

      {/* Filter bar (plan §4.9): toggle chips per type, replacing the old
          uppercase "DISPLAY FILTERS" disclosure. */}
      <div
        role="group"
        aria-label="Display filters"
        className="mb-4 flex flex-wrap gap-1.5"
      >
        {NOTIFICATION_TYPES.map((type) => {
          const on = notificationFilters[type];
          return (
            <button
              key={type}
              type="button"
              aria-pressed={on}
              onClick={() => toggleFilter(type)}
              className={cn(
                "inline-flex h-6 items-center gap-1.5 rounded-sm border px-2.5 text-caption font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                on
                  ? "border-accent-soft-2 bg-accent-soft text-accent-strong"
                  : "border-line bg-surface text-ink-2 hover:bg-surface-2",
              )}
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

      {envelope && items.length === 0 && !filteredEmpty && (
        <EmptyState
          icon={
            tab === "unread" ? (
              <CheckCheck className="h-6 w-6" aria-hidden="true" />
            ) : (
              <Inbox className="h-6 w-6" aria-hidden="true" />
            )
          }
          title={tab === "unread" ? "You're all caught up" : "No notifications yet"}
          description="Activity on your tasks and projects will show up here."
        />
      )}

      {filteredEmpty && (
        <EmptyState
          icon={<Inbox className="h-6 w-6" aria-hidden="true" />}
          title="Everything on this page is filtered out"
          description={`All ${pageItems.length} notification(s) here are of hidden types (${hiddenLabel}). Turn the display filters back on to see them.`}
        />
      )}

      {hiddenCount > 0 && items.length > 0 && (
        // Partial-hide honesty (§5.7): the list below is only part of this
        // server page — say so instead of letting the count drift silently.
        <p className="mb-2 text-caption text-ink-3">
          {hiddenCount} notification(s) on this page are hidden by your display
          filters ({hiddenLabel}).
        </p>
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
                    onClick={() => {
                      if (!item.is_read) markRead.mutate(item.id);
                      if (item.link) router.push(item.link);
                    }}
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
                        onClick={() => router.push(item.link as string)}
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
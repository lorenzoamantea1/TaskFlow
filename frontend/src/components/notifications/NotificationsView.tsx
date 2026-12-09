"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  CheckCheck,
  Inbox,
  MessageSquare,
  Settings2,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { PageHeader, SectionCard } from "@/components/shell/Blocks";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/States";
import { Tabs, Pagination } from "@/components/ui/Tabs";
import { Badge } from "@/components/ui/Badge";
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

const ICONS: Record<NotificationType, typeof Bell> = {
  assignment: Users,
  deadline: CalendarClock,
  overdue: AlertTriangle,
  comment: MessageSquare,
  invitation: UserPlus,
  status_change: Settings2,
  mention: Bell,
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

  const envelope = notificationsQuery.data;
  const items = (envelope?.items ?? []).filter((item) => notificationFilters[item.type]);

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Assignments, comments, deadlines and invitations."
        actions={
          <button
            type="button"
            className="btn btn-secondary"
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

      <details className="mb-4">
        <summary className="cursor-pointer text-xs font-medium uppercase tracking-wide text-slate-400">
          Display filters
        </summary>
        <div className="mt-3 flex flex-wrap gap-3">
          {NOTIFICATION_TYPES.map((type) => (
            <label
              key={type}
              className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300"
            >
              <input
                type="checkbox"
                checked={notificationFilters[type]}
                onChange={() => toggleFilter(type)}
              />
              {NOTIFICATION_TYPE_LABELS[type]}
            </label>
          ))}
        </div>
      </details>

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
          icon={<Inbox className="h-6 w-6" aria-hidden="true" />}
          title={tab === "unread" ? "Nothing unread" : "No notifications yet"}
          description="Activity on your tasks and projects will show up here."
        />
      )}

      {envelope && items.length > 0 && (
        <SectionCard>
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {items.map((item) => {
              const Icon = ICONS[item.type];
              const clickable = Boolean(item.link);
              return (
                <li
                  key={item.id}
                  className={cn(
                    "flex items-start gap-3 py-3",
                    !item.is_read && "bg-indigo-50/40 dark:bg-indigo-950/20",
                  )}
                >
                  <span
                    className={cn(
                      "relative mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg",
                      item.type === "overdue"
                        ? "bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-400"
                        : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400",
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {!item.is_read && (
                      <span
                        aria-hidden="true"
                        className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-indigo-500 ring-2 ring-white dark:ring-slate-900"
                      />
                    )}
                  </span>
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={() => {
                      if (!item.is_read) markRead.mutate(item.id);
                      if (item.link) router.push(item.link);
                    }}
                    disabled={!clickable && item.is_read}
                  >
                    <p
                      className={cn(
                        "text-sm text-slate-800 dark:text-slate-200",
                        !item.is_read && "font-semibold",
                      )}
                    >
                      {item.title}
                    </p>
                    <p className="text-sm text-slate-500 dark:text-slate-400">{item.message}</p>
                    <p className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                      <Badge tone="slate">{NOTIFICATION_TYPE_LABELS[item.type]}</Badge>
                      {formatRelative(item.created_at)}
                    </p>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    {!item.is_read && (
                      <button
                        type="button"
                        className="btn btn-ghost text-xs"
                        onClick={() => markRead.mutate(item.id)}
                      >
                        Mark read
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost px-2 text-slate-400 hover:text-red-600"
                      aria-label="Delete notification"
                      onClick={() => remove.mutate(item.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </SectionCard>
      )}

      {envelope && envelope.total > pageSize && (
        <Pagination page={page} pageSize={pageSize} total={envelope.total} onPageChange={setPage} />
      )}
    </>
  );
}

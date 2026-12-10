"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  FolderKanban,
  TrendingUp,
} from "lucide-react";
import dynamic from "next/dynamic";
import { PageHeader, SectionCard } from "@/components/shell/Blocks";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { ErrorState, InlineError, Skeleton, SkeletonStats } from "@/components/ui/States";
import { useAnalyticsOverview, useAnalyticsTasks } from "@/hooks/useAnalytics";
import { useAuthStore } from "@/stores/auth";
import { describeActivityParts } from "@/utils/labels";
import {
  daysUntil,
  formatDate,
  formatHours,
  formatPercent,
  isOverdueDate,
} from "@/utils/dates";
import { cn } from "@/utils/cn";

/*
 * Charts are the only client-Recharts surface (plan §7 / IMPROVEMENT_PLAN
 * §4.7a): dynamic + ssr:false keeps Recharts out of the prerender and out of
 * the route's initial chunk. `next/dynamic` renders its own Suspense
 * boundary with `loading` as the fallback (Next 16.5 lazy-loading guide).
 */
const ThroughputChart = dynamic(() => import("@/components/charts/ThroughputChart"), {
  ssr: false,
  loading: () => <Skeleton className="h-full w-full" />,
});

/*
 * Stat card that is a whole-card link (Batch 6 §4): same anatomy as the
 * shell's StatCard plus the interactive `card-hover` treatment and a focus
 * ring, so the deep-link affordance reads without changing the layout.
 * (Blocks.tsx is owned by another workstream, so the variant lives here.)
 */
function StatLink({
  label,
  value,
  hint,
  tone = "default",
  icon,
  href,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "default" | "danger" | "success" | "info";
  icon?: ReactNode;
  href: string;
}) {
  const tones = {
    default: "text-ink-1",
    danger: "text-danger-text",
    success: "text-success-text",
    info: "text-accent-strong",
  };
  return (
    <Link
      href={href}
      aria-label={`${label}: ${value}. Open details.`}
      className="card card-hover block p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-micro font-medium uppercase tracking-[0.04em] text-ink-3">
          {label}
        </p>
        <span className="text-ink-3">{icon}</span>
      </div>
      <p className={`mt-2 text-stat font-semibold tabular-nums ${tones[tone]}`}>{value}</p>
      {hint && <p className="mt-1 text-caption text-ink-3">{hint}</p>}
    </Link>
  );
}

export function DashboardView() {
  const user = useAuthStore((state) => state.user);
  const overviewQuery = useAnalyticsOverview();
  const weeklyQuery = useAnalyticsTasks();

  if (overviewQuery.isLoading) {
    return (
      <>
        <PageHeader title={`Welcome back, ${user?.username ?? "friend"}`} />
        <SkeletonStats />
        <div className="mt-6 grid gap-4 xl:grid-cols-3">
          <div className="card p-5 xl:col-span-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="mt-4 h-52 w-full" />
          </div>
          <div className="card p-5">
            <Skeleton className="h-4 w-32" />
            <div className="mt-4 space-y-2">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-11 w-full" />
              ))}
            </div>
          </div>
        </div>
        <div className="card mt-4 p-5">
          <Skeleton className="h-4 w-32" />
          <div className="mt-4 space-y-2">
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton key={index} className="h-9 w-full" />
            ))}
          </div>
        </div>
      </>
    );
  }

  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <>
        <PageHeader title={`Welcome back, ${user?.username ?? "friend"}`} />
        <ErrorState
          title="Dashboard could not load"
          message={overviewQuery.error instanceof Error ? overviewQuery.error.message : undefined}
          onRetry={() => void overviewQuery.refetch()}
          retrying={overviewQuery.isFetching}
        />
      </>
    );
  }

  const overview = overviewQuery.data;
  const weekly = weeklyQuery.data?.completed_per_week ?? [];

  return (
    <>
      <PageHeader
        title={`Welcome back, ${user?.username ?? "friend"}`}
        description="Your workload at a glance — projects, deadlines and what moved this week."
      />

      {/* Stat row: 2×2 on mobile/tablet (plan §8), 4-across from lg. Each
          card deep-links into the search page's filter matrix (Batch 6 §4). */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatLink
          label="Projects"
          value={overview.total_projects}
          hint="Visible to you"
          icon={<Icon icon={FolderKanban} className="h-4 w-4" />}
          href="/projects"
        />
        <StatLink
          label="Active tasks"
          value={overview.active_tasks}
          hint="Not completed yet"
          tone="info"
          icon={<Icon icon={Clock3} className="h-4 w-4" />}
          href="/search?status=todo,in_progress,in_review"
        />
        <StatLink
          label="Completed"
          value={overview.completed_tasks}
          hint={`${overview.tasks_completed_last_7_days} in the last 7 days`}
          tone="success"
          icon={<Icon icon={CheckCircle2} className="h-4 w-4" />}
          href="/search?status=completed"
        />
        <StatLink
          label="Overdue"
          value={overview.overdue_tasks}
          hint="Past their due date"
          tone={overview.overdue_tasks > 0 ? "danger" : "default"}
          icon={<Icon icon={AlertTriangle} className="h-4 w-4" />}
          href="/search?overdue=1"
        />
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-3">
        <SectionCard
          title="Completed per week"
          description="Throughput across your projects"
          className="xl:col-span-2"
        >
          {weeklyQuery.isLoading ? (
            <Skeleton className="h-52 w-full" />
          ) : weeklyQuery.isError ? (
            // §5.3: the chart's own query failing must not masquerade as
            // "no data" — give it an error state with retry.
            <InlineError
              message={
                weeklyQuery.error instanceof Error
                  ? weeklyQuery.error.message
                  : undefined
              }
              onRetry={() => void weeklyQuery.refetch()}
              retrying={weeklyQuery.isFetching}
            />
          ) : weekly.length === 0 ? (
            <p className="py-8 text-center text-ui text-ink-3">
              No completed tasks yet — close a card and it shows up here.
            </p>
          ) : (
            <div className="h-52 w-full">
              <ThroughputChart
                data={weekly}
                summary={
                  weekly.length > 0
                    ? `Tasks completed per week across the last ${weekly.length} weeks; most recent week: ${weekly[weekly.length - 1].count}.`
                    : undefined
                }
              />
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-4 text-caption text-ink-3">
            <span className="inline-flex items-center gap-1">
              <Icon icon={TrendingUp} className="h-3.5 w-3.5" />
              <span className="num">{overview.tasks_completed_last_30_days}</span>
              completed in 30 days
            </span>
            <span>
              Avg cycle time: <span className="num">{formatHours(overview.avg_completion_hours)}</span>
            </span>
            <span>
              Completion rate: <span className="num">{formatPercent(overview.completion_rate)}</span>
            </span>
          </div>
        </SectionCard>

        <SectionCard title="Upcoming deadlines" description="Next 14 days, overdue first">
          {overview.upcoming_deadlines.length === 0 ? (
            <p className="py-6 text-center text-ui text-ink-3">Nothing due soon. Nice.</p>
          ) : (
            <ul className="space-y-2">
              {overview.upcoming_deadlines.map((item) => {
                const overdue = isOverdueDate(item.due_date);
                const days = daysUntil(item.due_date);
                return (
                  <li key={item.task_id}>
                    <Link
                      href={`/projects/${item.project_id}/tasks/${item.task_id}`}
                      className={cn(
                        "relative flex h-11 items-center gap-3 overflow-hidden rounded-md border px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                        overdue
                          ? "border-prio-urgent-dot/30 bg-prio-urgent-tint hover:border-prio-urgent-dot/50"
                          : "border-line hover:border-line-strong hover:bg-surface-2/60",
                      )}
                    >
                      {overdue && (
                        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-danger" />
                      )}
                      <Avatar
                        name={item.assignee?.username ?? "Unassigned"}
                        avatarUrl={item.assignee?.avatar_url}
                        size="sm"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-ui font-medium text-ink-1">
                          {item.title}
                        </span>
                        <span className="block truncate text-micro text-ink-3">
                          {item.project_name}
                        </span>
                      </span>
                      <span className="text-right">
                        <span
                          className={cn(
                            "num block text-caption",
                            overdue ? "font-medium text-danger-text" : "text-ink-2",
                          )}
                        >
                          {overdue
                            ? `${Math.abs(days ?? 0)}d late`
                            : days === 0
                              ? "today"
                              : `in ${days}d`}
                        </span>
                        <span className="num block text-micro text-ink-3">
                          {formatDate(item.due_date)}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      </div>

      <SectionCard title="Recent activity" className="mt-4">
        {overview.recent_activity.length === 0 ? (
          <p className="py-6 text-center text-ui text-ink-3">
            Activity will appear here as your team works.
          </p>
        ) : (
          <ul>
            {overview.recent_activity.map((log) => {
              const { verb, object } = describeActivityParts(log);
              return (
                <li
                  key={log.id}
                  className="flex min-h-9 items-center gap-3 border-b border-line py-1.5 last:border-b-0"
                >
                  <Avatar name={log.actor.username} avatarUrl={log.actor.avatar_url} size="sm" />
                  <span className="min-w-0 flex-1 truncate text-ui">
                    <span className="font-medium text-ink-1">{log.actor.username}</span>{" "}
                    <span className="text-ink-2">{verb}</span>
                    {object && <span className="font-medium text-ink-1"> {object}</span>}
                    {log.task_id && log.project_id && (
                      <Link
                        href={`/projects/${log.project_id}/tasks/${log.task_id}`}
                        className="ml-1.5 text-caption text-accent-strong hover:underline"
                      >
                        view
                      </Link>
                    )}
                  </span>
                  <span className="num whitespace-nowrap text-micro text-ink-3">
                    {formatDate(log.created_at)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
    </>
  );
}
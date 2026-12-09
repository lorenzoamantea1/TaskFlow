"use client";

import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  FolderKanban,
  TrendingUp,
} from "lucide-react";
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { PageHeader, SectionCard, StatCard } from "@/components/shell/Blocks";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { ErrorState, Skeleton, SkeletonStats } from "@/components/ui/States";
import { useAnalyticsOverview, useAnalyticsTasks } from "@/hooks/useAnalytics";
import { useAuthStore } from "@/stores/auth";
import { describeActivityParts } from "@/utils/labels";
import {
  daysUntil,
  formatDate,
  formatHours,
  formatPercent,
  isOverdueDate,
  shortWeekLabel,
} from "@/utils/dates";
import { cn } from "@/utils/cn";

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

      {/* Stat row: 2×2 on mobile/tablet (plan §8), 4-across from lg. */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Projects"
          value={overview.total_projects}
          hint="Visible to you"
          icon={<Icon icon={FolderKanban} className="h-4 w-4" />}
        />
        <StatCard
          label="Active tasks"
          value={overview.active_tasks}
          hint="Not completed yet"
          tone="info"
          icon={<Icon icon={Clock3} className="h-4 w-4" />}
        />
        <StatCard
          label="Completed"
          value={overview.completed_tasks}
          hint={`${overview.tasks_completed_last_7_days} in the last 7 days`}
          tone="success"
          icon={<Icon icon={CheckCircle2} className="h-4 w-4" />}
        />
        <StatCard
          label="Overdue"
          value={overview.overdue_tasks}
          hint="Past their due date"
          tone={overview.overdue_tasks > 0 ? "danger" : "default"}
          icon={<Icon icon={AlertTriangle} className="h-4 w-4" />}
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
          ) : weekly.length === 0 ? (
            <p className="py-8 text-center text-ui text-ink-3">
              No completed tasks yet — close a card and it shows up here.
            </p>
          ) : (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={weekly} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
                  <defs>
                    <linearGradient id="weeklyFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#4c6b85" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#4c6b85" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis
                    dataKey="week_start"
                    tickFormatter={shortWeekLabel}
                    tick={{ fontSize: 11, fill: "var(--muted)" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "var(--muted)" }}
                    axisLine={false}
                    tickLine={false}
                    width={40}
                  />
                  <Tooltip
                    formatter={(value) => [`${value} tasks`, "Completed"]}
                    labelFormatter={(label) => `Week of ${formatDate(String(label))}`}
                    contentStyle={{
                      borderRadius: 8,
                      border: "1px solid var(--line)",
                      background: "var(--surface)",
                      color: "var(--fg)",
                      fontSize: 12,
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="count"
                    stroke="#4c6b85"
                    strokeWidth={2}
                    fill="url(#weeklyFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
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
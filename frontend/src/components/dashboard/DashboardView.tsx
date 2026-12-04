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
import { ErrorState, SkeletonStats } from "@/components/ui/States";
import { useAnalyticsOverview, useAnalyticsTasks } from "@/hooks/useAnalytics";
import { useAuthStore } from "@/stores/auth";
import { describeActivity, initials } from "@/utils/labels";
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

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Projects"
          value={overview.total_projects}
          hint="Visible to you"
          icon={<FolderKanban className="h-4 w-4 text-slate-400" aria-hidden="true" />}
        />
        <StatCard
          label="Active tasks"
          value={overview.active_tasks}
          hint="Not completed yet"
          tone="info"
          icon={<Clock3 className="h-4 w-4 text-slate-400" aria-hidden="true" />}
        />
        <StatCard
          label="Completed"
          value={overview.completed_tasks}
          hint={`${overview.tasks_completed_last_7_days} in the last 7 days`}
          tone="success"
          icon={<CheckCircle2 className="h-4 w-4 text-slate-400" aria-hidden="true" />}
        />
        <StatCard
          label="Overdue"
          value={overview.overdue_tasks}
          hint="Past their due date"
          tone={overview.overdue_tasks > 0 ? "danger" : "default"}
          icon={<AlertTriangle className="h-4 w-4 text-slate-400" aria-hidden="true" />}
        />
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-3">
        <SectionCard
          title="Completed per week"
          description="Throughput across your projects"
          className="xl:col-span-2"
        >
          {weekly.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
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
          <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
              {overview.tasks_completed_last_30_days} completed in 30 days
            </span>
            <span>Avg cycle time: {formatHours(overview.avg_completion_hours)}</span>
            <span>Completion rate: {formatPercent(overview.completion_rate)}</span>
          </div>
        </SectionCard>

        <SectionCard title="Upcoming deadlines" description="Next 14 days, overdue first">
          {overview.upcoming_deadlines.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
              Nothing due soon. Nice.
            </p>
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
                        "flex items-center gap-3 rounded-lg border p-2.5 transition hover:border-indigo-300 dark:hover:border-indigo-700",
                        overdue
                          ? "border-red-200 bg-red-50/60 dark:border-red-900 dark:bg-red-950/40"
                          : "border-slate-200 dark:border-slate-800",
                      )}
                    >
                      <Avatar
                        name={item.assignee?.username ?? "Unassigned"}
                        avatarUrl={item.assignee?.avatar_url}
                        size="sm"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                          {item.title}
                        </span>
                        <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                          {item.project_name}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "text-right text-xs",
                          overdue
                            ? "font-semibold text-red-600 dark:text-red-400"
                            : "text-slate-500 dark:text-slate-400",
                        )}
                      >
                        {overdue
                          ? `${Math.abs(days ?? 0)}d late`
                          : days === 0
                            ? "today"
                            : `in ${days}d`}
                        <span className="block">{formatDate(item.due_date)}</span>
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
          <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
            Activity will appear here as your team works.
          </p>
        ) : (
          <ul className="space-y-3">
            {overview.recent_activity.map((log) => (
              <li key={log.id} className="flex items-start gap-3 text-sm">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {initials(log.actor.username)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {log.actor.username}
                  </span>{" "}
                  <span className="text-slate-600 dark:text-slate-300">
                    {describeActivity(log)}
                  </span>
                  {log.task_id && log.project_id && (
                    <Link
                      href={`/projects/${log.project_id}/tasks/${log.task_id}`}
                      className="ml-1 text-xs text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      view
                    </Link>
                  )}
                </span>
                <span className="whitespace-nowrap text-xs text-slate-400">
                  {formatDate(log.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </>
  );
}

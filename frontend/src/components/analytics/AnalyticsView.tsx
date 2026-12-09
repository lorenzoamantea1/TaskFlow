"use client";

import Link from "next/link";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertTriangle, CheckCircle2, Clock, FolderKanban, ListTodo } from "lucide-react";
import { PageHeader, SectionCard, StatCard } from "@/components/shell/Blocks";
import { EmptyState, ErrorState, SkeletonStats } from "@/components/ui/States";
import { ProgressBar } from "@/components/ui/Progress";
import {
  useAnalyticsOverview,
  useAnalyticsProjects,
  useAnalyticsTasks,
  useAnalyticsTeam,
} from "@/hooks/useAnalytics";
import { ApiError } from "@/services/api";
import { formatHours, formatPercent, shortWeekLabel } from "@/utils/dates";
import { COLUMN_TITLES } from "@/utils/kanban";
import { PRIORITY_LABELS, STATUS_LABELS } from "@/utils/labels";
import type { Priority, TaskStatus } from "@/types/api";

const PRIORITY_COLORS: Record<Priority, string> = {
  low: "#a4a4a2",
  medium: "#61839f",
  high: "#f59e0b",
  urgent: "#ef4444",
};

const CHART_TIP = {
  borderRadius: 8,
  border: "1px solid var(--line)",
  background: "var(--surface)",
  color: "var(--fg)",
  fontSize: 12,
} as const;

const STATUS_COLORS: Record<TaskStatus, string> = {
  backlog: "#b4b4b2",
  todo: "#787876",
  in_progress: "#61839f",
  in_review: "#f59e0b",
  completed: "#10b981",
};

export function AnalyticsView() {
  const overviewQuery = useAnalyticsOverview();
  const tasksQuery = useAnalyticsTasks();
  const projectsQuery = useAnalyticsProjects();
  const teamQuery = useAnalyticsTeam();

  const error =
    overviewQuery.error ?? tasksQuery.error ?? projectsQuery.error ?? teamQuery.error;

  const overview = overviewQuery.data;
  const tasks = tasksQuery.data;
  const projects = projectsQuery.data?.items ?? [];
  const team = teamQuery.data;

  return (
    <>
      <PageHeader title="Analytics" description="Insights across every project you can see." />

      {error && (
        <ErrorState
          title="Analytics could not be loaded"
          message={error instanceof ApiError ? error.message : undefined}
          onRetry={() => {
            void overviewQuery.refetch();
            void tasksQuery.refetch();
            void projectsQuery.refetch();
            void teamQuery.refetch();
          }}
          retrying={
            overviewQuery.isFetching ||
            tasksQuery.isFetching ||
            projectsQuery.isFetching ||
            teamQuery.isFetching
          }
        />
      )}

      {(!overview || !tasks) && !error && (
        <div className="mb-6">
          <SkeletonStats cards={4} />
        </div>
      )}

      {overview && tasks && !error && (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Projects"
              value={overview.total_projects}
              hint="visible to you"
              icon={<FolderKanban className="h-4 w-4 text-slate-400" aria-hidden="true" />}
            />
            <StatCard
              label="Active tasks"
              value={overview.active_tasks}
              hint={`${tasks.total_created_last_30_days} created in 30d`}
              icon={<ListTodo className="h-4 w-4 text-slate-400" aria-hidden="true" />}
            />
            <StatCard
              label="Completed"
              value={overview.completed_tasks}
              tone="success"
              hint={`${overview.tasks_completed_last_7_days} in the last 7 days`}
              icon={<CheckCircle2 className="h-4 w-4 text-slate-400" aria-hidden="true" />}
            />
            <StatCard
              label="Overdue"
              value={overview.overdue_tasks}
              tone="danger"
              hint={`${formatPercent(overview.completion_rate)} completion rate`}
              icon={<AlertTriangle className="h-4 w-4 text-slate-400" aria-hidden="true" />}
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <SectionCard
              title="Tasks completed per week"
              description="Rolling 12 weeks"
            >
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={tasks.completed_per_week}>
                    <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.1} />
                    <XAxis
                      dataKey="week_start"
                      tickFormatter={shortWeekLabel}
                      tick={{ fontSize: 11, fill: "var(--muted)" }}
                    />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "var(--muted)" }} width={28} />
                    <Tooltip
                      formatter={(value) => [`${value} tasks`, "Completed"]}
                      labelFormatter={(label) => `Week of ${shortWeekLabel(String(label))}`}
                      contentStyle={CHART_TIP}
                    />
                    <Line
                      type="monotone"
                      dataKey="count"
                      stroke="#4c6b85"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </SectionCard>

            <SectionCard title="Tasks by priority">
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={tasks.tasks_by_priority}
                      dataKey="count"
                      nameKey="priority"
                      innerRadius={55}
                      outerRadius={85}
                      paddingAngle={2}
                    >
                      {tasks.tasks_by_priority.map((entry) => (
                        <Cell key={entry.priority} fill={PRIORITY_COLORS[entry.priority]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value, name) => [`${value} tasks`, PRIORITY_LABELS[name as Priority] ?? name]}
                      contentStyle={CHART_TIP}
                    />
                    <Legend wrapperStyle={{ fontSize: 12, color: "var(--muted)" }}
                      formatter={(value) => PRIORITY_LABELS[value as Priority] ?? value}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </SectionCard>

            <SectionCard title="Tasks by status">
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={tasks.created_per_status}>
                    <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.1} />
                    <XAxis dataKey="status" tick={{ fontSize: 11, fill: "var(--muted)" }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "var(--muted)" }} width={28} />
                    <Tooltip
                      formatter={(value) => [`${value} tasks`, ""]}
                      contentStyle={CHART_TIP}
                      labelFormatter={(label) =>
                        STATUS_LABELS[label as TaskStatus] ?? COLUMN_TITLES[label as TaskStatus] ?? label
                      }
                    />
                    <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                      {tasks.created_per_status.map((entry) => (
                        <Cell key={entry.status} fill={STATUS_COLORS[entry.status]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SectionCard>

            <SectionCard
              title="Throughput"
              description="Created vs completed over 30 days"
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="card p-4">
                  <p className="text-xs uppercase tracking-wide text-slate-500">Created 30d</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">
                    {tasks.total_created_last_30_days}
                  </p>
                </div>
                <div className="card p-4">
                  <p className="text-xs uppercase tracking-wide text-slate-500">Completed 30d</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                    {tasks.total_completed_last_30_days}
                  </p>
                </div>
                <div className="card p-4">
                  <p className="flex items-center gap-1 text-xs uppercase tracking-wide text-slate-500">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    Avg completion
                  </p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">
                    {formatHours(tasks.avg_completion_hours)}
                  </p>
                </div>
              </div>
              <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                Overdue share: {formatPercent(tasks.overdue_percentage)}
              </p>
            </SectionCard>
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-2">
            <SectionCard title="Project completion" description="Per-project progress and overdue share">
              {projects.length === 0 && (
                <EmptyState title="No projects yet" description="Create a project to measure it." />
              )}
              <ul className="space-y-4">
                {projects.map((row) => (
                  <li key={row.project_id}>
                    <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                      <Link
                        href={`/projects/${row.project_id}`}
                        className="truncate font-medium text-slate-800 hover:text-indigo-600 dark:text-slate-200"
                      >
                        {row.name}
                      </Link>
                      <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">
                        {row.completed_tasks}/{row.total_tasks} · overdue{" "}
                        {formatPercent(row.overdue_percentage)}
                      </span>
                    </div>
                    <ProgressBar
                      value={row.completion_percentage}
                      tone={row.overdue_percentage > 0.2 ? "red" : "indigo"}
                      showLabel={false}
                    />
                  </li>
                ))}
              </ul>
            </SectionCard>

            <SectionCard title="Team workload" description="Across every team you belong to">
              {!team || team.members.length === 0 ? (
                <EmptyState title="No team data yet" description="Join a team to see workload stats." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
                        <th className="pb-2 pr-2 font-medium">Member</th>
                        <th className="pb-2 pr-2 text-right font-medium">Assigned</th>
                        <th className="pb-2 pr-2 text-right font-medium">Completed</th>
                        <th className="pb-2 pr-2 text-right font-medium">Overdue</th>
                        <th className="pb-2 text-right font-medium">Avg time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {team.members.map((member) => (
                        <tr key={member.user_id}>
                          <td className="py-2 pr-2 font-medium text-slate-800 dark:text-slate-200">
                            {member.username}
                          </td>
                          <td className="py-2 pr-2 text-right tabular-nums">{member.tasks_assigned}</td>
                          <td className="py-2 pr-2 text-right tabular-nums text-emerald-600 dark:text-emerald-400">
                            {member.tasks_completed}
                          </td>
                          <td className="py-2 pr-2 text-right tabular-nums">
                            {member.overdue > 0 ? (
                              <span className="text-red-600 dark:text-red-400">{member.overdue}</span>
                            ) : (
                              0
                            )}
                          </td>
                          <td className="py-2 text-right tabular-nums">
                            {formatHours(member.avg_completion_hours)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                    Team average completion time: {formatHours(team.team_avg_completion_hours)}
                  </p>
                </div>
              )}
            </SectionCard>
          </div>
        </>
      )}
    </>
  );
}

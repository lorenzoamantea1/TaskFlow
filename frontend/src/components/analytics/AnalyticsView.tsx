"use client";

import type { ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, FolderKanban, ListTodo } from "lucide-react";
import { PageHeader, SectionCard, StatCard } from "@/components/shell/Blocks";
import { ChartFrame } from "@/components/charts/ChartFrame";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { ProgressBar } from "@/components/ui/Progress";
import {
  InlineEmpty,
  InlineError,
  Skeleton,
  SkeletonRows,
  SkeletonStats,
} from "@/components/ui/States";
import {
  useAnalyticsOverview,
  useAnalyticsProjects,
  useAnalyticsTasks,
  useAnalyticsTeam,
} from "@/hooks/useAnalytics";
import { ApiError } from "@/services/api";
import { formatHours, formatPercent } from "@/utils/dates";
import {
  CHART_STATUS_COLOR,
  PRIORITY_LABELS,
  STATUS_LABELS,
} from "@/utils/labels";
import type { PriorityCount, StatusCount } from "@/types/api";

/*
 * Analytics (plan §4.10): stat strip + six sections, every one with its own
 * loading/empty/error treatment (§5.3 — data is no longer hidden behind the
 * first failing query). Charts come from components/charts (§7) and are
 * dynamic-imported with ssr:false (IMPROVEMENT_PLAN §4.7a); the old
 * PRIORITY_COLORS/STATUS_COLORS hardcodes are gone — colors come from the
 * token-sourced maps in utils/labels.ts.
 */
const ThroughputChart = dynamic(() => import("@/components/charts/ThroughputChart"), {
  ssr: false,
  loading: () => <Skeleton className="h-full w-full" />,
});
const PriorityDonut = dynamic(() => import("@/components/charts/PriorityDonut"), {
  ssr: false,
  loading: () => <Skeleton className="h-full w-full" />,
});

/** Per-section state machine: loading → error → empty → content (§5.3). */
function SectionBody({
  loading,
  error,
  onRetry,
  retrying,
  skeleton,
  isEmpty = false,
  empty,
  children,
}: {
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  retrying: boolean;
  skeleton?: ReactNode;
  isEmpty?: boolean;
  empty?: ReactNode;
  children: ReactNode;
}) {
  if (loading) return <>{skeleton ?? <Skeleton className="h-[220px] w-full" />}</>;
  if (error) {
    return (
      <InlineError
        message={error instanceof ApiError ? error.message : undefined}
        onRetry={onRetry}
        retrying={retrying}
      />
    );
  }
  if (isEmpty) return <>{empty}</>;
  return <>{children}</>;
}

/** §7: charts with no data render an inline line, never a blank axis. */
function ChartEmptyLine({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-ui text-ink-3">{children}</p>;
}

/**
 * "Tasks by status" as a horizontal bar list (plan §4.10): five categories
 * read better as rows — status dot + label, proportional bar in the status
 * palette, mono count. Labels + counts carry the meaning, color annotates.
 */
function StatusBarList({ rows }: { rows: StatusCount[] }) {
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <ul className="space-y-3">
      {rows.map((row) => (
        <li key={row.status} className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: CHART_STATUS_COLOR[row.status] }}
          />
          <span className="w-24 shrink-0 truncate text-ui text-ink-2">
            {STATUS_LABELS[row.status]}
          </span>
          <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-2">
            <span
              className="block h-full rounded-full"
              style={{
                width: `${Math.round((row.count / max) * 100)}%`,
                backgroundColor: CHART_STATUS_COLOR[row.status],
              }}
            />
          </span>
          <span className="num w-8 shrink-0 text-right text-ink-1">{row.count}</span>
        </li>
      ))}
    </ul>
  );
}

export function AnalyticsView() {
  const overviewQuery = useAnalyticsOverview();
  const tasksQuery = useAnalyticsTasks();
  const projectsQuery = useAnalyticsProjects();
  const teamQuery = useAnalyticsTeam();

  const overview = overviewQuery.data;
  const tasks = tasksQuery.data;
  const projects = projectsQuery.data?.items ?? [];
  const team = teamQuery.data;

  const retryTasks = () => void tasksQuery.refetch();

  return (
    <>
      <PageHeader
        title="Analytics"
        description="Insights across every project you can see."
      />

      {/* Stat strip — same composition as the dashboard (§4.3/§4.10). */}
      <div className="mb-6">
        {overviewQuery.isLoading || tasksQuery.isLoading ? (
          <SkeletonStats cards={4} />
        ) : overviewQuery.error || tasksQuery.error ? (
          <InlineError
            title="Analytics could not be loaded"
            message={
              (overviewQuery.error instanceof ApiError && overviewQuery.error.message) ||
              (tasksQuery.error instanceof ApiError && tasksQuery.error.message) ||
              undefined
            }
            onRetry={() => {
              void overviewQuery.refetch();
              void tasksQuery.refetch();
            }}
            retrying={overviewQuery.isFetching || tasksQuery.isFetching}
          />
        ) : overview && tasks ? (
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
              hint={`${tasks.total_created_last_30_days} created in 30d`}
              tone="info"
              icon={<Icon icon={ListTodo} className="h-4 w-4" />}
            />
            <StatCard
              label="Completed"
              value={overview.completed_tasks}
              tone="success"
              hint={`${overview.tasks_completed_last_7_days} in the last 7 days`}
              icon={<Icon icon={CheckCircle2} className="h-4 w-4" />}
            />
            <StatCard
              label="Overdue"
              value={overview.overdue_tasks}
              tone={overview.overdue_tasks > 0 ? "danger" : "default"}
              hint={`${formatPercent(overview.completion_rate)} completion rate`}
              icon={<Icon icon={AlertTriangle} className="h-4 w-4" />}
            />
          </div>
        ) : null}
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        {/* (1) Completed per week — the shared dashboard chart (§4.10). */}
        <ChartFrame title="Tasks completed per week" description="Rolling 12 weeks">
          <SectionBody
            loading={tasksQuery.isLoading}
            error={tasksQuery.error}
            onRetry={retryTasks}
            retrying={tasksQuery.isFetching}
            isEmpty={!tasks || tasks.completed_per_week.length === 0}
            empty={
              <ChartEmptyLine>
                No completions yet — close a card and it shows up here.
              </ChartEmptyLine>
            }
          >
            {tasks && tasks.completed_per_week.length > 0 && (
              <div className="h-[220px] w-full">
                <ThroughputChart
                  data={tasks.completed_per_week}
                  summary={
                    `Tasks completed per week across the last ${tasks.completed_per_week.length} weeks; ` +
                    `most recent week: ${tasks.completed_per_week[tasks.completed_per_week.length - 1].count}.`
                  }
                />
              </div>
            )}
          </SectionBody>
        </ChartFrame>

        {/* (2) Tasks by priority — donut + custom legend, right column. */}
        <ChartFrame title="Tasks by priority" description="Every task visible to you">
          <SectionBody
            loading={tasksQuery.isLoading}
            error={tasksQuery.error}
            onRetry={retryTasks}
            retrying={tasksQuery.isFetching}
            isEmpty={!tasks || tasks.tasks_by_priority.length === 0}
            empty={
              <ChartEmptyLine>
                No tasks yet — create one to see the priority mix.
              </ChartEmptyLine>
            }
          >
            {tasks && tasks.tasks_by_priority.length > 0 && (
              <div className="h-[220px] w-full">
                <PriorityDonut
                  data={tasks.tasks_by_priority}
                  summary={`Tasks by priority: ${tasks.tasks_by_priority
                    .map((entry: PriorityCount) => `${PRIORITY_LABELS[entry.priority]} ${entry.count}`)
                    .join(", ")}.`}
                />
              </div>
            )}
          </SectionBody>
        </ChartFrame>

        {/* (3) Tasks by status — horizontal bar list, not vertical bars. */}
        <ChartFrame title="Tasks by status" description="Created tasks across the pipeline">
          <SectionBody
            loading={tasksQuery.isLoading}
            error={tasksQuery.error}
            onRetry={retryTasks}
            retrying={tasksQuery.isFetching}
            isEmpty={!tasks || tasks.created_per_status.length === 0}
            empty={
              <ChartEmptyLine>
                No tasks yet — the pipeline fills up as work arrives.
              </ChartEmptyLine>
            }
          >
            {tasks && tasks.created_per_status.length > 0 && (
              <StatusBarList rows={tasks.created_per_status} />
            )}
          </SectionBody>
        </ChartFrame>

        {/* (4) Throughput — three stat cells inside one card. */}
        <SectionCard title="Throughput" description="Created vs completed over 30 days">
          <SectionBody
            loading={tasksQuery.isLoading}
            error={tasksQuery.error}
            onRetry={retryTasks}
            retrying={tasksQuery.isFetching}
            skeleton={<SkeletonRows rows={3} />}
          >
            {tasks && (
              <>
                <div className="grid divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                  <div className="py-3 sm:py-1 sm:pr-4">
                    <p className="text-micro font-medium uppercase tracking-[0.04em] text-ink-3">
                      Created 30d
                    </p>
                    <p className="num mt-1.5 text-stat text-ink-1">
                      {tasks.total_created_last_30_days}
                    </p>
                  </div>
                  <div className="py-3 sm:py-1 sm:px-4">
                    <p className="text-micro font-medium uppercase tracking-[0.04em] text-ink-3">
                      Completed 30d
                    </p>
                    <p className="num mt-1.5 text-stat text-success-text">
                      {tasks.total_completed_last_30_days}
                    </p>
                  </div>
                  <div className="py-3 sm:py-1 sm:pl-4">
                    <p className="text-micro font-medium uppercase tracking-[0.04em] text-ink-3">
                      Avg completion
                    </p>
                    <p className="num mt-1.5 text-stat text-ink-1">
                      {formatHours(tasks.avg_completion_hours)}
                    </p>
                  </div>
                </div>
                <p className="mt-4 border-t border-line pt-3 text-caption text-ink-3">
                  Overdue share:{" "}
                  <span className="num text-ink-2">{formatPercent(tasks.overdue_percentage)}</span>
                </p>
              </>
            )}
          </SectionBody>
        </SectionCard>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        {/* (5) Project completion — 4px bars + mono meta. */}
        <SectionCard
          title="Project completion"
          description="Per-project progress and overdue share"
        >
          <SectionBody
            loading={projectsQuery.isLoading}
            error={projectsQuery.error}
            onRetry={() => void projectsQuery.refetch()}
            retrying={projectsQuery.isFetching}
            skeleton={<SkeletonRows rows={4} />}
            isEmpty={projects.length === 0}
            empty={
              <InlineEmpty
                title="No projects yet"
                description="Create a project to measure it."
              />
            }
          >
            <ul className="space-y-4">
              {projects.map((row) => (
                <li key={row.project_id}>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <Link
                      href={`/projects/${row.project_id}`}
                      className="truncate text-ui font-medium text-ink-1 hover:text-accent-strong"
                    >
                      {row.name}
                    </Link>
                    <span className="num shrink-0 text-micro text-ink-3">
                      {row.completed_tasks}/{row.total_tasks} ·{" "}
                      {formatPercent(row.overdue_percentage)} overdue
                    </span>
                  </div>
                  <ProgressBar
                    value={row.completion_percentage}
                    tone={row.overdue_percentage > 0.2 ? "red" : "indigo"}
                    size="sm"
                    showLabel={false}
                  />
                </li>
              ))}
            </ul>
          </SectionBody>
        </SectionCard>

        {/* (6) Team workload — a real table (§5.8): scope="col", right-aligned
             mono numbers, overdue in --danger-text. */}
        <SectionCard
          title="Team workload"
          description="Across every team you belong to"
        >
          <SectionBody
            loading={teamQuery.isLoading}
            error={teamQuery.error}
            onRetry={() => void teamQuery.refetch()}
            retrying={teamQuery.isFetching}
            skeleton={<SkeletonRows rows={4} />}
            isEmpty={!team || team.members.length === 0}
            empty={
              <InlineEmpty
                title="No team data yet"
                description="Join a team to see workload stats."
              />
            }
          >
            {team && team.members.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-ui">
                  <thead>
                    <tr className="border-b border-line text-left text-micro uppercase tracking-[0.04em] text-ink-3">
                      <th scope="col" className="py-2 pr-3 font-medium">
                        Member
                      </th>
                      <th scope="col" className="py-2 pr-3 text-right font-medium">
                        Assigned
                      </th>
                      <th scope="col" className="py-2 pr-3 text-right font-medium">
                        Completed
                      </th>
                      <th scope="col" className="py-2 pr-3 text-right font-medium">
                        Overdue
                      </th>
                      <th scope="col" className="py-2 text-right font-medium">
                        Avg time
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {team.members.map((member) => (
                      <tr key={member.user_id}>
                        <td className="py-2.5 pr-3">
                          <span className="flex items-center gap-2">
                            <Avatar name={member.username} size="sm" />
                            <span className="truncate font-medium text-ink-1">
                              {member.username}
                            </span>
                          </span>
                        </td>
                        <td className="num py-2.5 pr-3 text-right text-ink-1">
                          {member.tasks_assigned}
                        </td>
                        <td className="num py-2.5 pr-3 text-right text-success-text">
                          {member.tasks_completed}
                        </td>
                        <td className="num py-2.5 pr-3 text-right">
                          {member.overdue > 0 ? (
                            <span className="font-medium text-danger-text">
                              {member.overdue}
                            </span>
                          ) : (
                            <span className="text-ink-3">0</span>
                          )}
                        </td>
                        <td className="num py-2.5 text-right text-ink-2">
                          {formatHours(member.avg_completion_hours)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-3 text-caption text-ink-3">
                  Team average completion time:{" "}
                  <span className="num text-ink-2">
                    {formatHours(team.team_avg_completion_hours)}
                  </span>
                </p>
              </div>
            )}
          </SectionBody>
        </SectionCard>
      </div>
    </>
  );
}
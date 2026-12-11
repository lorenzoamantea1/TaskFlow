"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { PageHeader } from "@/components/shell/Blocks";
import { Avatar } from "@/components/ui/Avatar";
import { PillBadge } from "@/components/ui/Badge";
import { Select } from "@/components/ui/Field";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/States";
import { useProjectNames, useProjects } from "@/hooks/useProjects";
import { api } from "@/services/api";
import { queryKeys } from "@/services/queryKeys";
import { formatRelative } from "@/utils/dates";
import { ActivitySentence } from "@/components/activity/ActivitySentence";

/** First page size; "Load more" grows it (the API is limit-based, newest
 *  first, so a bigger limit is a superset of the previous page). */
const PAGE_SIZE = 25;

export function ActivityView() {
  const [projectId, setProjectId] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const projectsQuery = useProjects({ page_size: 100 });

  const filters = {
    ...(projectId ? { project_id: Number(projectId) } : {}),
    limit,
  };
  const activityQuery = useQuery({
    queryKey: queryKeys.activityGlobal(filters),
    queryFn: () => api.activity.list(filters),
  });

  const items = activityQuery.data?.items ?? [];
  const projectNames = useProjectNames();

  return (
    <>
      <PageHeader
        title="Activity"
        description="Everything happening across your projects and teams, newest first."
        actions={
          <Select
            aria-label="Filter by project"
            value={projectId}
            onChange={(event) => {
              setProjectId(event.target.value);
              setLimit(PAGE_SIZE);
            }}
            className="h-8 w-auto py-0 text-caption"
          >
            <option value="">All projects</option>
            {(projectsQuery.data?.items ?? []).map((project) => (
              <option key={project.id} value={String(project.id)}>
                {project.name}
              </option>
            ))}
          </Select>
        }
      />

      {activityQuery.isLoading && <SkeletonRows rows={8} />}

      {activityQuery.isError && (
        <ErrorState
          title="Activity could not be loaded"
          message={activityQuery.error instanceof Error ? activityQuery.error.message : undefined}
          onRetry={() => void activityQuery.refetch()}
          retrying={activityQuery.isFetching}
        />
      )}

      {activityQuery.data && items.length === 0 && (
        <EmptyState
          icon={<History className="h-6 w-6" aria-hidden="true" />}
          title="No activity yet"
          description="Project, task and team changes will show up here as they happen."
        />
      )}

      {items.length > 0 && (
        <div className="card">
          <ul className="divide-y divide-line">
            {items.map((log) => {
              // team.* rows carry project_id=null — label them as team
              // activity instead of pretending a project is involved.
              const isTeamAction = log.project_id === null;
              const projectName =
                log.project_id !== null
                  ? projectNames.get(log.project_id) ?? `Project ${log.project_id}`
                  : null;
              return (
                <li key={log.id} className="flex items-start gap-3 px-4 py-3">
                  <Avatar
                    name={log.actor.username}
                    avatarUrl={log.actor.avatar_url}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-ui text-ink-2">
                      <ActivitySentence log={log} />
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-micro text-ink-3">
                      <span className="num">{formatRelative(log.created_at)}</span>
                      {isTeamAction ? (
                        <PillBadge className="bg-surface-2 text-ink-2 ring-line-strong">
                          Team
                        </PillBadge>
                      ) : (
                        log.project_id !== null && (
                          <Link
                            href={`/projects/${log.project_id}`}
                            className="underline decoration-line underline-offset-2 transition-colors hover:text-accent-strong hover:decoration-accent"
                          >
                            {projectName}
                          </Link>
                        )
                      )}
                      {log.task_id !== null && log.project_id !== null && (
                        <Link
                          href={`/projects/${log.project_id}/tasks/${log.task_id}`}
                          className="underline decoration-line underline-offset-2 transition-colors hover:text-accent-strong hover:decoration-accent"
                        >
                          View task
                        </Link>
                      )}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* The API is limit-based: a full page means there is likely more.
          "Load more" grows the limit and refetches (newest first, so the
          larger response is a superset of what is already shown). */}
      {items.length >= limit && items.length > 0 && (
        <div className="mt-4 flex justify-center">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={activityQuery.isFetching}
            onClick={() => setLimit((current) => current + PAGE_SIZE)}
          >
            {activityQuery.isFetching ? "Loading…" : "Load more"}
          </button>
        </div>
      )}
    </>
  );
}
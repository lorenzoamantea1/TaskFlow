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
import { useProjects } from "@/hooks/useProjects";
import { api } from "@/services/api";
import { queryKeys } from "@/services/queryKeys";
import { formatRelative } from "@/utils/dates";
import { STATUS_LABELS } from "@/utils/labels";
import type { ActivityLog, TaskStatus } from "@/types/api";

/** First page size; "Load more" grows it (the API is limit-based, newest
 *  first, so a bigger limit is a superset of the previous page). */
const PAGE_SIZE = 25;

/** `in_progress` -> "In Progress" via the shared labels; unknown values are
 *  humanised rather than dropped (metadata is free-form server-side). */
function statusName(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  return STATUS_LABELS[value as TaskStatus] ?? value.replace(/_/g, " ");
}

function quoted(value: unknown): string | null {
  return typeof value === "string" && value ? `“${value}”` : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

/** Last-resort label for actions we don't know: "task.status_changed" ->
 *  "task status changed". */
function humanizeAction(action: string): string {
  return action.replace(/\./g, " ").replace(/_/g, " ").trim();
}

/**
 * One human-readable sentence per log row (spec Batch 6 §2): metadata is
 * woven in when present (task title, from/to status, member name/role);
 * everything falls back to a readable generic phrase.
 */
export function activitySentence(log: ActivityLog): string {
  const meta = log.metadata ?? {};
  const title = quoted(meta.title);
  const name = quoted(meta.name);
  const what = title ?? name;

  switch (log.action) {
    case "task.status_changed": {
      const from = statusName(meta.from);
      const to = statusName(meta.to);
      const subject = title ?? "a task";
      return from && to
        ? `moved ${subject} from ${from} to ${to}`
        : `changed the status of ${subject}`;
    }
    case "task.created":
      return what ? `created ${what}` : "created a task";
    case "task.updated":
      return what ? `updated ${what}` : "updated a task";
    case "task.deleted":
      return what ? `deleted ${what}` : "deleted a task";
    case "task.moved":
      return what ? `moved ${what} on the board` : "moved a task on the board";
    case "task.assigned":
      return what ? `assigned ${what}` : "assigned a task";
    case "task.unassigned":
      return what ? `unassigned ${what}` : "unassigned a task";
    case "comment.added":
      return title ? `commented on ${title}` : "added a comment";
    case "comment.updated":
      return "updated a comment";
    case "comment.deleted":
      return "deleted a comment";
    case "attachment.uploaded":
      return title ? `uploaded an attachment to ${title}` : "uploaded an attachment";
    case "attachment.deleted":
      return "deleted an attachment";
    case "project.created":
      return name ? `created the project ${name}` : "created a project";
    case "project.updated":
      return name ? `updated the project ${name}` : "updated a project";
    case "project.deleted":
      return name ? `deleted the project ${name}` : "deleted a project";
    case "project.archived":
      return name ? `archived the project ${name}` : "archived a project";
    case "project.unarchived":
      return name ? `restored the project ${name}` : "restored a project";
    case "member.invited": {
      const who = str(meta.username);
      return who ? `invited ${who}` : "invited a member";
    }
    case "member.removed": {
      const who = str(meta.username);
      return who ? `removed ${who}` : "removed a member";
    }
    case "member.role_changed": {
      const who = str(meta.username);
      const role = str(meta.role);
      return who && role ? `changed ${who}'s role to ${role}` : "changed a member role";
    }
    case "team.created":
      return name ? `created the team ${name}` : "created a team";
    case "team.updated":
      return name ? `renamed the team to ${name}` : "updated a team";
    case "team.deleted":
      return name ? `deleted the team ${name}` : "deleted a team";
    default:
      return humanizeAction(log.action);
  }
}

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
  const projectNames = new Map(
    (projectsQuery.data?.items ?? []).map((project) => [project.id, project.name]),
  );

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
                      <span className="font-semibold text-ink-1">
                        {log.actor.username}
                      </span>{" "}
                      {activitySentence(log)}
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
                            className="hover:text-accent-strong hover:underline"
                          >
                            {projectName}
                          </Link>
                        )
                      )}
                      {log.task_id !== null && log.project_id !== null && (
                        <Link
                          href={`/projects/${log.project_id}/tasks/${log.task_id}`}
                          className="hover:text-accent-strong hover:underline"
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
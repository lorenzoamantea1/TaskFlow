import Link from "next/link";
import {
  Archive,
  ArchiveRestore,
  KanbanSquare,
  Settings2,
  Trash2,
} from "lucide-react";
import { AvatarGroup } from "@/components/ui/Avatar";
import { PillBadge } from "@/components/ui/Badge";
import { ProgressBar } from "@/components/ui/Progress";
import type { Project } from "@/types/api";
import {
  PRIORITY_BADGE,
  PRIORITY_LABELS,
  PROJECT_STATUS_BADGE,
  PROJECT_STATUS_LABELS,
} from "@/utils/labels";
import { formatDate, isOverdueDate } from "@/utils/dates";
import { cn } from "@/utils/cn";

/**
 * Compact single-line variant of ProjectCard for the list view. Same data and
 * the same RBAC-gated actions; the grid card stays the richer default.
 */
export function ProjectListRow({
  project,
  onArchive,
  onDelete,
  canManage,
  canDelete,
  busy = false,
}: {
  project: Project;
  onArchive?: (archived: boolean) => void;
  onDelete?: () => void;
  canManage?: boolean;
  canDelete?: boolean;
  busy?: boolean;
}) {
  const deadlineOverdue =
    project.status !== "completed" && isOverdueDate(project.deadline);

  return (
    <article
      data-testid={`project-row-${project.id}`}
      className="card card-hover flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3"
    >
      <div className="min-w-0 flex-1 basis-64">
        <Link
          href={`/projects/${project.id}`}
          className="block truncate text-sm font-semibold text-slate-900 hover:text-indigo-600 dark:text-slate-100 dark:hover:text-indigo-400"
        >
          {project.name}
        </Link>
        <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
          {project.description || "No description"}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <PillBadge className={PROJECT_STATUS_BADGE[project.status]}>
          {PROJECT_STATUS_LABELS[project.status]}
        </PillBadge>
        <PillBadge className={PRIORITY_BADGE[project.priority]}>
          {PRIORITY_LABELS[project.priority]}
        </PillBadge>
      </div>

      <div className="hidden w-36 shrink-0 md:block">
        <ProgressBar
          value={project.progress}
          label={`${project.completed_task_count}/${project.task_count}`}
          tone={project.progress >= 1 ? "emerald" : "indigo"}
        />
      </div>

      <span
        className={cn(
          "hidden w-36 shrink-0 text-xs text-slate-500 lg:block dark:text-slate-400",
          deadlineOverdue && "font-medium text-red-600 dark:text-red-400",
        )}
      >
        {project.deadline
          ? `Due ${formatDate(project.deadline)}${deadlineOverdue ? " · overdue" : ""}`
          : "No deadline"}
      </span>

      <AvatarGroup
        people={project.members.map((member) => ({
          name: member.username,
          avatarUrl: member.avatar_url,
        }))}
      />

      {(canManage || canDelete) && (
        <div className="flex shrink-0 items-center gap-1 border-l border-slate-200 pl-3 dark:border-slate-800">
          <Link
            href={`/projects/${project.id}/board`}
            aria-label={`Open the board for ${project.name}`}
            className="btn btn-ghost px-2"
          >
            <KanbanSquare className="h-4 w-4" aria-hidden="true" />
          </Link>
          {canManage && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onArchive?.(project.status !== "archived")}
              aria-label={
                project.status === "archived"
                  ? `Unarchive ${project.name}`
                  : `Archive ${project.name}`
              }
              className="btn btn-ghost px-2"
            >
              {project.status === "archived" ? (
                <ArchiveRestore className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Archive className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              disabled={busy}
              onClick={onDelete}
              aria-label={`Delete ${project.name}`}
              className="btn btn-ghost px-2 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          {canManage && (
            <Link
              href={`/projects/${project.id}?tab=settings`}
              aria-label={`Settings for ${project.name}`}
              className="btn btn-ghost px-2"
            >
              <Settings2 className="h-4 w-4" aria-hidden="true" />
            </Link>
          )}
        </div>
      )}
    </article>
  );
}
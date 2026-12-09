import Link from "next/link";
import {
  Archive,
  ArchiveRestore,
  KanbanSquare,
  Settings2,
  Trash2,
} from "lucide-react";
import { AvatarGroup } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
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
          className="block truncate text-body font-semibold text-ink-1 hover:text-accent-strong"
        >
          {project.name}
        </Link>
        <p className="mt-0.5 truncate text-caption text-ink-3">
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
          "num hidden w-36 shrink-0 text-caption text-ink-3 lg:block",
          deadlineOverdue && "font-medium text-danger-text",
        )}
      >
        {project.deadline
          ? `Due ${formatDate(project.deadline)}${deadlineOverdue ? " · overdue" : ""}`
          : "No deadline"}
      </span>

      <AvatarGroup
        size="xs"
        people={project.members.map((member) => ({
          name: member.username,
          avatarUrl: member.avatar_url,
        }))}
      />

      {(canManage || canDelete) && (
        <div className="flex shrink-0 items-center gap-1 border-l border-line pl-3">
          <Link
            href={`/projects/${project.id}/board`}
            aria-label={`Open the board for ${project.name}`}
            className="btn btn-ghost h-8 w-8 p-0"
          >
            <Icon icon={KanbanSquare} className="h-4 w-4" />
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
              className="btn btn-ghost h-8 w-8 p-0"
            >
              <Icon
                icon={project.status === "archived" ? ArchiveRestore : Archive}
                className="h-4 w-4"
              />
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              disabled={busy}
              onClick={onDelete}
              aria-label={`Delete ${project.name}`}
              className="btn btn-ghost h-8 w-8 p-0 text-danger-text hover:bg-danger-tint"
            >
              <Icon icon={Trash2} className="h-4 w-4" />
            </button>
          )}
          {canManage && (
            <Link
              href={`/projects/${project.id}?tab=settings`}
              aria-label={`Settings for ${project.name}`}
              className="btn btn-ghost h-8 w-8 p-0"
            >
              <Icon icon={Settings2} className="h-4 w-4" />
            </Link>
          )}
        </div>
      )}
    </article>
  );
}
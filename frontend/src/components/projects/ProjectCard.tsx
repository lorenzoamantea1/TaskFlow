import Link from "next/link";
import { Archive, ArchiveRestore, Trash2, Settings2 } from "lucide-react";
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

export function ProjectCard({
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
      data-testid={`project-card-${project.id}`}
      className="card card-hover flex flex-col gap-3 p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href={`/projects/${project.id}`}
            className="block truncate text-sm font-semibold text-slate-900 hover:text-indigo-600 dark:text-slate-100 dark:hover:text-indigo-400"
          >
            {project.name}
          </Link>
          <p className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
            {project.description || "No description"}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <PillBadge className={PROJECT_STATUS_BADGE[project.status]}>
            {PROJECT_STATUS_LABELS[project.status]}
          </PillBadge>
          <PillBadge className={PRIORITY_BADGE[project.priority]}>
            {PRIORITY_LABELS[project.priority]}
          </PillBadge>
        </div>
      </div>

      <ProgressBar
        value={project.progress}
        label={`${project.completed_task_count}/${project.task_count} tasks`}
        tone={project.progress >= 1 ? "emerald" : "indigo"}
      />

      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span className={cn(deadlineOverdue && "font-medium text-red-600 dark:text-red-400")}>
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
      </div>

      {(canManage || canDelete) && (
        <div className="flex items-center gap-1 border-t border-slate-200 pt-3 dark:border-slate-800">
          <Link href={`/projects/${project.id}`} className="btn btn-ghost text-xs">
            Open
          </Link>
          <Link href={`/projects/${project.id}/board`} className="btn btn-ghost text-xs">
            Board
          </Link>
          {canManage && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onArchive?.(project.status !== "archived")}
              className="btn btn-ghost ml-auto text-xs"
            >
              {project.status === "archived" ? (
                <>
                  <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />
                  Unarchive
                </>
              ) : (
                <>
                  <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                  Archive
                </>
              )}
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              disabled={busy}
              onClick={onDelete}
              aria-label={`Delete ${project.name}`}
              className="btn btn-ghost text-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          {canManage && (
            <Link
              href={`/projects/${project.id}?tab=settings`}
              aria-label={`Settings for ${project.name}`}
              className="btn btn-ghost px-2 text-xs"
            >
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>
      )}
    </article>
  );
}

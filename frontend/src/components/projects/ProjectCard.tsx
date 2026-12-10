"use client";

import Link from "next/link";
import {
  Archive,
  ArchiveRestore,
  CalendarDays,
  KanbanSquare,
  Settings2,
  Trash2,
} from "lucide-react";
import { AvatarGroup } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { Menu } from "@/components/ui/Menu";
import type { Project, ProjectStatus } from "@/types/api";
import {
  PRIORITY_DOT,
  PRIORITY_LABELS,
  PROJECT_STATUS_LABELS,
} from "@/utils/labels";
import { formatDate, formatPercent, isOverdueDate } from "@/utils/dates";
import { cn } from "@/utils/cn";

/** Quiet status chip: 6px dot + 11px label, no ring/tint (plan §4.4). */
const PROJECT_STATUS_DOT: Record<ProjectStatus, string> = {
  active: "bg-status-in-progress-dot",
  completed: "bg-status-completed-dot",
  archived: "bg-status-backlog-dot",
};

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

  const completed = project.progress >= 1;

  return (
    <article
      data-testid={`project-card-${project.id}`}
      className="card card-hover group relative flex flex-col gap-2 p-4"
    >
      {/* Whole card is the link; the kebab sits above it (z-10). */}
      <Link
        href={`/projects/${project.id}`}
        aria-hidden="true"
        tabIndex={-1}
        className="absolute inset-0 rounded-lg"
      />

      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 truncate text-body font-semibold text-ink-1">
          <Link href={`/projects/${project.id}`} className="hover:text-accent-strong">
            {project.name}
          </Link>
        </h3>
        <div className="flex shrink-0 items-center gap-1">
          <span className="inline-flex items-center gap-1.5 text-micro font-medium text-ink-2">
            <span
              aria-hidden="true"
              className={cn("h-1.5 w-1.5 shrink-0 rounded-full", PROJECT_STATUS_DOT[project.status])}
            />
            {PROJECT_STATUS_LABELS[project.status]}
          </span>
          {(canManage || canDelete) && (
            <div
              className={cn(
                // z-10 lifts the kebab above the stretched card link (the
                // opacity wrapper would otherwise stack beneath it).
                // Batch 6 §7: hover reveal is pure CSS now (group-hover) —
                // the old React hover state re-rendered the whole card on
                // every pointer move in/out. group-focus-within keeps the
                // trigger visible while the menu has focus, and
                // pointer-coarse always shows it (no hover on touch).
                "relative z-10 opacity-0 transition-opacity",
                "group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100",
              )}
            >
              <Menu
                label={`Actions for ${project.name}`}
                width="w-44"
                items={[
                  {
                    key: "open",
                    label: "Open",
                    href: `/projects/${project.id}`,
                  },
                  {
                    key: "board",
                    label: "Board",
                    icon: <Icon icon={KanbanSquare} className="h-4 w-4" />,
                    href: `/projects/${project.id}/board`,
                  },
                  ...(canManage
                    ? [
                        {
                          key: "settings",
                          label: "Project settings",
                          icon: <Icon icon={Settings2} className="h-4 w-4" />,
                          href: `/projects/${project.id}?tab=settings`,
                        },
                      ]
                    : []),
                  ...(canManage
                    ? [
                        {
                          key: "archive",
                          label:
                            project.status === "archived" ? "Unarchive" : "Archive",
                          icon: (
                            <Icon
                              icon={project.status === "archived" ? ArchiveRestore : Archive}
                              className="h-4 w-4"
                            />
                          ),
                          disabled: busy,
                          onSelect: () => onArchive?.(project.status !== "archived"),
                        },
                      ]
                    : []),
                  ...(canDelete
                    ? [
                        {
                          key: "delete",
                          label: "Delete",
                          icon: <Icon icon={Trash2} className="h-4 w-4" />,
                          danger: true,
                          disabled: busy,
                          onSelect: () => onDelete?.(),
                        },
                      ]
                    : []),
                ]}
              />
            </div>
          )}
        </div>
      </div>

      <p className="line-clamp-2 min-h-9 text-caption text-ink-3">
        {project.description || "No description"}
      </p>

      <div className="flex items-center gap-2">
        <div
          role="progressbar"
          aria-valuenow={Math.round(project.progress * 100)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`${project.name} completion`}
          className="h-1 flex-1 overflow-hidden rounded-full bg-surface-2"
        >
          <div
            className={cn(
              "h-full rounded-full",
              completed ? "bg-status-completed-dot" : "bg-accent",
            )}
            style={{ width: `${Math.min(100, Math.max(0, project.progress * 100))}%` }}
          />
        </div>
        <span className="num shrink-0 text-caption text-ink-2">
          {project.completed_task_count}/{project.task_count} ·{" "}
          {formatPercent(project.progress)}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2 text-micro text-ink-3">
        <span className="flex min-w-0 items-center gap-3">
          <span
            className={cn(
              "inline-flex items-center gap-1",
              deadlineOverdue && "font-medium text-danger-text",
            )}
          >
            <Icon icon={CalendarDays} className="h-3.5 w-3.5" />
            {project.deadline ? (
              <>
                {formatDate(project.deadline)}
                {deadlineOverdue && " · overdue"}
              </>
            ) : (
              "No deadline"
            )}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className={cn("h-1.5 w-1.5 shrink-0 rounded-full", PRIORITY_DOT[project.priority])}
            />
            {PRIORITY_LABELS[project.priority]}
          </span>
        </span>
        <AvatarGroup
          size="xs"
          people={project.members.map((member) => ({
            name: member.username,
            avatarUrl: member.avatar_url,
          }))}
        />
      </div>
    </article>
  );
}
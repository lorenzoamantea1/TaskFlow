import Link from "next/link";
import { Paperclip, MessageSquare, CalendarDays } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { PillBadge } from "@/components/ui/Badge";
import type { Task } from "@/types/api";
import { PRIORITY_BADGE, PRIORITY_LABELS } from "@/utils/labels";
import { cn } from "@/utils/cn";
import { dueLabel, formatDate } from "@/utils/dates";
import { isTaskOverdue } from "@/utils/kanban";

export function TaskCard({
  task,
  href,
  compact = false,
}: {
  task: Task;
  href?: string;
  compact?: boolean;
}) {
  const overdue = isTaskOverdue(task);

  return (
    <article
      data-testid={`task-card-${task.id}`}
      data-overdue={overdue ? "true" : "false"}
      className={cn(
        "card card-hover w-full p-3",
        overdue && "border-red-200 dark:border-red-900",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 flex-1 text-sm font-medium text-slate-900 dark:text-slate-100">
          {href ? (
            <Link href={href} className="hover:text-indigo-600 dark:hover:text-indigo-400">
              {task.title}
            </Link>
          ) : (
            task.title
          )}
        </h3>
        <PillBadge className={PRIORITY_BADGE[task.priority]}>
          {PRIORITY_LABELS[task.priority]}
        </PillBadge>
      </div>

      {task.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {task.tags.map((tag) => (
            <span
              key={tag}
              className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            >
              #{tag}
            </span>
          ))}
        </div>
      )}

      <div className="mt-3 flex items-center justify-between gap-2 text-xs">
        <span
          className={cn(
            "inline-flex items-center gap-1",
            overdue
              ? "font-medium text-red-600 dark:text-red-400"
              : "text-slate-500 dark:text-slate-400",
          )}
          title={task.due_date ? formatDate(task.due_date) : "No due date"}
        >
          <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
          {task.due_date ? dueLabel(task.due_date) : "No due date"}
        </span>

        <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
          {task.comment_count > 0 && (
            <span className="inline-flex items-center gap-1" title="Comments">
              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              {task.comment_count}
            </span>
          )}
          {task.attachment_count > 0 && (
            <span className="inline-flex items-center gap-1" title="Attachments">
              <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
              {task.attachment_count}
            </span>
          )}
          {!compact && (
            <Avatar
              name={task.assignee?.username ?? "Unassigned"}
              avatarUrl={task.assignee?.avatar_url}
              size="sm"
            />
          )}
        </div>
      </div>
    </article>
  );
}

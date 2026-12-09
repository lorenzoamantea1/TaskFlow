import { memo } from "react";
import Link from "next/link";
import { Paperclip, MessageSquare, CalendarDays } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import type { Task } from "@/types/api";
import { PRIORITY_DOT, PRIORITY_LABELS } from "@/utils/labels";
import { cn } from "@/utils/cn";
import { dueLabel, formatDate } from "@/utils/dates";
import { isTaskOverdue } from "@/utils/kanban";

/**
 * Board/list task card (plan §6.3).
 * Row 1 title (2-line clamp) · row 2 tags (max 2 + overflow chip) ·
 * row 3 meta: due chip, mono counters, right-aligned priority dot+label and
 * assignee avatar. Overdue is expressed with a quiet 2px left rail plus the
 * danger-tinted due chip — never a full border wash.
 *
 * Memoized (IMPROVEMENT_PLAN 4.7b): boards/lists re-render every card on
 * filter, drag and query-cache churn. All call sites (BoardView,
 * ProjectDetailView, SearchView) pass the cache-stable `task` object plus
 * primitive `href`/`draggable` props — no inline callbacks or fresh objects —
 * so the default shallow compare skips untouched cards entirely.
 */
function TaskCardBase({
  task,
  href,
  draggable = false,
}: {
  task: Task;
  href?: string;
  /** Hover elevation only makes sense on cards the user can actually drag. */
  draggable?: boolean;
}) {
  const overdue = isTaskOverdue(task);
  const visibleTags = task.tags.slice(0, 2);
  const hiddenTags = task.tags.length - visibleTags.length;

  return (
    <article
      data-testid={`task-card-${task.id}`}
      data-overdue={overdue ? "true" : "false"}
      className={cn(
        "relative w-full overflow-hidden rounded-md border border-line bg-surface p-3",
        draggable && "card-hover",
      )}
    >
      {overdue && (
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-danger" />
      )}

      <h3 className="line-clamp-2 text-ui font-medium text-ink-1">
        {href ? (
          <Link href={href} className="transition-colors hover:text-accent-strong">
            {task.title}
          </Link>
        ) : (
          task.title
        )}
      </h3>

      {task.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {visibleTags.map((tag) => (
            <span
              key={tag}
              className="rounded-sm bg-surface-2 px-1.5 py-0.5 text-micro text-ink-2"
            >
              #{tag}
            </span>
          ))}
          {hiddenTags > 0 && (
            <span className="rounded-sm bg-surface-2 px-1.5 py-0.5 text-micro text-ink-3">
              +{hiddenTags}
            </span>
          )}
        </div>
      )}

      <div className="mt-3 flex items-center gap-2">
        <span
          className={cn(
            "inline-flex items-center gap-1 text-caption",
            overdue ? "font-medium text-danger-text" : "text-ink-3",
          )}
          title={task.due_date ? formatDate(task.due_date) : "No due date"}
        >
          <CalendarDays className="h-3 w-3" aria-hidden="true" />
          {task.due_date ? dueLabel(task.due_date) : "No due date"}
        </span>

        {task.comment_count > 0 && (
          <span
            className="inline-flex items-center gap-1 font-mono text-caption text-ink-3"
            title="Comments"
          >
            <MessageSquare className="h-3 w-3" aria-hidden="true" />
            {task.comment_count}
          </span>
        )}
        {task.attachment_count > 0 && (
          <span
            className="inline-flex items-center gap-1 font-mono text-caption text-ink-3"
            title="Attachments"
          >
            <Paperclip className="h-3 w-3" aria-hidden="true" />
            {task.attachment_count}
          </span>
        )}

        <span className="ml-auto inline-flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-micro text-ink-2">
            <span
              aria-hidden="true"
              className={cn("h-1.5 w-1.5 shrink-0 rounded-full", PRIORITY_DOT[task.priority])}
            />
            {PRIORITY_LABELS[task.priority]}
          </span>
          {task.assignee && (
            <Avatar
              name={task.assignee.username}
              avatarUrl={task.assignee.avatar_url}
              size="xs"
            />
          )}
        </span>
      </div>
    </article>
  );
}

export const TaskCard = memo(TaskCardBase);
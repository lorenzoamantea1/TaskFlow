/**
 * Kanban ordering helpers — pure, framework free.
 *
 * Contract rule: `position` is a float ascending inside each column. On drop the
 * client sends `position = (before.position + after.position) / 2`
 * (or `first - 100` at the top / `last + 100` at the bottom) together with the
 * new `status` via `PATCH /api/tasks/{id}/move`.
 * New tasks get `position = 1000 * existing_count_in_column`.
 */
import { TASK_STATUSES, type Task, type TaskStatus } from "@/types/api";
import { isOverdueDate } from "@/utils/dates";

export const KANBAN_COLUMNS: TaskStatus[] = TASK_STATUSES;

export const COLUMN_TITLES: Record<TaskStatus, string> = {
  backlog: "Backlog",
  todo: "To Do",
  in_progress: "In Progress",
  in_review: "In Review",
  completed: "Completed",
};

export type BoardColumns = Record<TaskStatus, Task[]>;

export interface DragLocation {
  /** Column the item is being dragged *from*. */
  status: TaskStatus;
  index: number;
}

export interface DropLocation extends DragLocation {}

export const EMPTY_COLUMNS: BoardColumns = {
  backlog: [],
  todo: [],
  in_progress: [],
  in_review: [],
  completed: [],
};

function emptyColumns(): BoardColumns {
  return {
    backlog: [],
    todo: [],
    in_progress: [],
    in_review: [],
    completed: [],
  };
}

/** Group tasks into board columns, each sorted by `position` ascending. */
export function groupTasksByStatus(tasks: Task[]): BoardColumns {
  const columns = emptyColumns();
  for (const task of tasks) {
    const bucket = columns[task.status] ?? columns.backlog;
    bucket.push(task);
  }
  for (const status of KANBAN_COLUMNS) {
    columns[status].sort((a, b) => a.position - b.position);
  }
  return columns;
}

/**
 * Midpoint position between the neighbours of a drop.
 * `before` = card that will sit above the dropped card, `after` = card below.
 */
export function computeDropPosition(
  before?: Task | null,
  after?: Task | null,
): number {
  if (before && after) return (before.position + after.position) / 2;
  if (before) return before.position + 100;
  if (after) return after.position - 100;
  return 1000;
}

/** Position for a brand new task appended to a column. */
export function positionForNewTask(tasksInColumn: Task[]): number {
  return 1000 * tasksInColumn.length;
}

export interface MovePlan {
  taskId: number;
  status: TaskStatus;
  position: number;
  /** Locally optimistic board contents after the move. */
  tasks: Task[];
}

/**
 * Compute the `{status, position}` payload for `PATCH /api/tasks/{id}/move`
 * plus the optimistic task list (`react-beautiful-dnd` drop semantics: the
 * dragged card is removed first, then inserted at `destination.index`).
 */
export function planTaskMove(
  tasks: Task[],
  source: DragLocation,
  destination: DropLocation,
): MovePlan | null {
  const columns = groupTasksByStatus(tasks);
  const sourceColumn = columns[source.status] ?? [];
  const moved = sourceColumn[source.index];
  if (!moved) return null;

  const sameColumn = source.status === destination.status;
  const targetColumn = sameColumn
    ? sourceColumn.filter((task) => task.id !== moved.id)
    : columns[destination.status];

  const insertAt = Math.max(0, Math.min(destination.index, targetColumn.length));
  const before = insertAt > 0 ? targetColumn[insertAt - 1] : null;
  const after = insertAt < targetColumn.length ? targetColumn[insertAt] : null;
  const position = computeDropPosition(before, after);

  const updatedMoved: Task = { ...moved, status: destination.status, position };
  const nextTarget = [
    ...targetColumn.slice(0, insertAt),
    updatedMoved,
    ...targetColumn.slice(insertAt),
  ];

  const result: Task[] = [];
  for (const status of KANBAN_COLUMNS) {
    if (sameColumn) {
      if (status === source.status) {
        result.push(...nextTarget);
      } else {
        result.push(...columns[status]);
      }
    } else {
      if (status === source.status) {
        result.push(...columns[status].filter((task) => task.id !== moved.id));
      } else if (status === destination.status) {
        result.push(...nextTarget);
      } else {
        result.push(...columns[status]);
      }
    }
  }

  return { taskId: moved.id, status: destination.status, position, tasks: result };
}

export interface BoardFilters {
  q?: string;
  priority?: string[];
  assigneeId?: number | "none" | "all";
  showOverdueOnly?: boolean;
  tag?: string;
}

/** Client-side board filters (the board list itself is not paginated). */
export function filterBoardTasks(tasks: Task[], filters: BoardFilters): Task[] {
  const query = filters.q?.trim().toLowerCase();
  return tasks.filter((task) => {
    if (query) {
      const haystack = `${task.title} ${task.description ?? ""} ${task.tags.join(" ")}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    if (filters.priority && filters.priority.length > 0) {
      if (!filters.priority.includes(task.priority)) return false;
    }
    if (filters.assigneeId !== undefined && filters.assigneeId !== "all") {
      if (filters.assigneeId === "none") {
        if (task.assigned_user_id !== null) return false;
      } else if (task.assigned_user_id !== filters.assigneeId) {
        return false;
      }
    }
    if (filters.tag && !task.tags.includes(filters.tag)) return false;
    if (filters.showOverdueOnly) {
      if (!isTaskOverdue(task)) return false;
    }
    return true;
  });
}

/** Overdue = has a due date in the past and is not completed. */
export function isTaskOverdue(task: Task): boolean {
  return isOverdueDate(task.due_date, task.status);
}

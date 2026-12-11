/**
 * Kanban ordering helpers — pure, framework free.
 *
 * Contract rule: `position` is a float ascending inside each column. On drop the
 * client sends `position = (before.position + after.position) / 2`
 * (or `first - 100` at the top / `last + 100` at the bottom) together with the
 * new `status` via `PATCH /api/tasks/{id}/move`.
 * New tasks are appended server-side at max(position)+1000 under a
 * per-column advisory lock — the client never computes that position; the
 * values above are slot hints for optimistic moves only.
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

export interface MoveTarget {
  /** The task being dragged. */
  taskId: number;
  /** Destination column. */
  status: TaskStatus;
  /**
   * Id of the card the moved card should sit *below* in the destination
   * column (null = top), and *above* (null = bottom), as visible in the
   * board's current (possibly filtered) view. Neighbour ids — not indices —
   * are used so filters can never make a drop resolve to the wrong task.
   */
  beforeId: number | null;
  afterId: number | null;
}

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

export interface MovePlan {
  taskId: number;
  status: TaskStatus;
  position: number;
  /** Locally optimistic board contents after the move. */
  tasks: Task[];
}

/**
 * Compute the `{status, position}` payload for `PATCH /api/tasks/{id}/move`
 * plus the optimistic task list.
 *
 * The drop is described by task **ids** (the dragged card plus its visible
 * neighbours in the destination column), never by positional indices: with
 * board filters active, a filtered column's indices do not line up with the
 * unfiltered cache the plan resolves against, and index-based planning would
 * PATCH the wrong (hidden) task. Neighbour ids resolve to the real tasks in
 * every view, so filtered drags move exactly the card the user grabbed.
 */
export function planTaskMoveByIds(
  tasks: Task[],
  target: MoveTarget,
): MovePlan | null {
  const moved = tasks.find((task) => task.id === target.taskId);
  if (!moved) return null;

  const columns = groupTasksByStatus(tasks);
  const targetColumn = (columns[target.status] ?? []).filter(
    (task) => task.id !== moved.id,
  );

  const before =
    target.beforeId !== null
      ? targetColumn.find((task) => task.id === target.beforeId) ?? null
      : null;
  const after =
    target.afterId !== null
      ? targetColumn.find((task) => task.id === target.afterId) ?? null
      : null;

  let position: number;
  if (before || after) {
    position = computeDropPosition(before, after);
  } else if (targetColumn.length > 0) {
    // Dropped into a column that looks empty under the active filters but
    // still holds hidden cards: pin to the top of the real column.
    position = targetColumn[0].position - 100;
  } else {
    position = 1000;
  }

  // Optimistic list: re-insert between the resolved neighbours (falling back
  // to a position-sorted insert when a neighbour id went stale).
  const updatedMoved: Task = { ...moved, status: target.status, position };
  let nextTarget: Task[];
  if (before) {
    const at = targetColumn.findIndex((task) => task.id === before.id) + 1;
    nextTarget = [
      ...targetColumn.slice(0, at),
      updatedMoved,
      ...targetColumn.slice(at),
    ];
  } else if (after) {
    const at = targetColumn.findIndex((task) => task.id === after.id);
    nextTarget = [
      ...targetColumn.slice(0, at),
      updatedMoved,
      ...targetColumn.slice(at),
    ];
  } else {
    nextTarget = [...targetColumn, updatedMoved].sort(
      (a, b) => a.position - b.position,
    );
  }

  const result: Task[] = [];
  for (const status of KANBAN_COLUMNS) {
    if (status === target.status) {
      result.push(...nextTarget);
    } else {
      result.push(...(columns[status] ?? []).filter((task) => task.id !== moved.id));
    }
  }

  return { taskId: moved.id, status: target.status, position, tasks: result };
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

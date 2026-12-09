import { describe, expect, it } from "vitest";
import {
  computeDropPosition,
  filterBoardTasks,
  groupTasksByStatus,
  planTaskMoveByIds,
} from "@/utils/kanban";
import type { Task } from "@/types/api";

function task(id: number, status: Task["status"], position: number, extra: Partial<Task> = {}): Task {
  return {
    id,
    project_id: 1,
    title: `Task ${id}`,
    description: null,
    status,
    priority: "medium",
    due_date: null,
    assigned_user_id: null,
    assignee: null,
    tags: [],
    position,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    completed_at: null,
    comment_count: 0,
    attachment_count: 0,
    ...extra,
  };
}

describe("groupTasksByStatus", () => {
  it("buckets tasks and sorts each column by position ascending", () => {
    const columns = groupTasksByStatus([
      task(1, "todo", 2000),
      task(2, "todo", 1000),
      task(3, "done" as never, 5),
      task(4, "completed", 10),
    ]);
    expect(columns.todo.map((t) => t.id)).toEqual([2, 1]);
    expect(columns.completed.map((t) => t.id)).toEqual([4]);
    // unknown status falls into backlog rather than crashing
    expect(columns.backlog.map((t) => t.id)).toEqual([3]);
  });
});

describe("computeDropPosition", () => {
  it("midpoints between neighbours", () => {
    expect(computeDropPosition(task(1, "todo", 1000), task(2, "todo", 2000))).toBe(1500);
  });
  it("appends below the top card with +100", () => {
    expect(computeDropPosition(task(1, "todo", 1000), null)).toBe(1100);
  });
  it("prepends above the bottom card with -100", () => {
    expect(computeDropPosition(null, task(1, "todo", 1000))).toBe(900);
  });
  it("defaults to 1000 for an empty column", () => {
    expect(computeDropPosition(null, null)).toBe(1000);
  });
});

describe("planTaskMoveByIds", () => {
  const tasks = [
    task(1, "todo", 1000),
    task(2, "todo", 2000),
    task(3, "in_progress", 1000),
  ];

  it("computes a cross-column move with midpoint position", () => {
    // Move task 2 above in_progress/1000 (no neighbours visible).
    const plan = planTaskMoveByIds(tasks, {
      taskId: 2,
      status: "in_progress",
      beforeId: null,
      afterId: 3,
    });
    expect(plan).not.toBeNull();
    expect(plan!.taskId).toBe(2);
    expect(plan!.status).toBe("in_progress");
    expect(plan!.position).toBe(900); // above in_progress/1000
    expect(plan!.tasks.find((t) => t.id === 2)?.status).toBe("in_progress");
  });

  it("reorders inside a single column between neighbours", () => {
    // Move task 1 below task 2 (the only remaining todo card).
    const plan = planTaskMoveByIds(tasks, {
      taskId: 1,
      status: "todo",
      beforeId: 2,
      afterId: null,
    });
    expect(plan!.taskId).toBe(1);
    expect(plan!.position).toBe(2100); // below remaining todo card (2000 + 100)
    const todoOrder = plan!.tasks.filter((t) => t.status === "todo").map((t) => t.id);
    expect(todoOrder).toEqual([2, 1]);
  });

  it("returns null when the dragged task is unknown", () => {
    const plan = planTaskMoveByIds(tasks, {
      taskId: 99,
      status: "todo",
      beforeId: null,
      afterId: null,
    });
    expect(plan).toBeNull();
  });

  it("REGRESSION: filtered-board drags move the grabbed card, not a hidden one", () => {
    // Column [A(low), B(high), C(high)]; a priority=high filter renders [B, C].
    // Dragging the first *visible* card (B) must move B — the old
    // index-based plan resolved index 0 against the unfiltered list and
    // would have PATCHed hidden task A instead.
    const all = [
      task(10, "todo", 1000, { priority: "low" }),
      task(11, "todo", 2000, { priority: "high" }),
      task(12, "todo", 3000, { priority: "high" }),
    ];
    const visible = filterBoardTasks(all, { priority: ["high"] });
    expect(visible.map((t) => t.id)).toEqual([11, 12]);

    // User drags visible card #1 (B=11) to the bottom of the filtered
    // column: the drop sits below C=12 and above nothing.
    const moved = visible[0];
    const plan = planTaskMoveByIds(all, {
      taskId: moved.id,
      status: "todo",
      beforeId: visible[1].id, // C sits above the drop point in the filtered view
      afterId: null,
    });
    expect(plan!.taskId).toBe(11); // the grabbed card — not hidden task 10
    expect(plan!.position).toBe(3100); // below C (3000 + 100)
    const todoOrder = plan!.tasks
      .filter((t) => t.status === "todo")
      .sort((a, b) => a.position - b.position)
      .map((t) => t.id);
    expect(todoOrder).toEqual([10, 12, 11]);
  });

  it("pins to the top of a column that only looks empty under filters", () => {
    // Destination column holds only hidden cards: no visible neighbours.
    const all = [task(20, "in_progress", 500), task(21, "todo", 1000)];
    const plan = planTaskMoveByIds(all, {
      taskId: 21,
      status: "in_progress",
      beforeId: null,
      afterId: null,
    });
    expect(plan!.position).toBe(400); // above the hidden 500
  });
});

describe("filterBoardTasks", () => {
  const tasks = [
    task(1, "todo", 0, { priority: "urgent", tags: ["api"] }),
    task(2, "todo", 0, { priority: "low", assigned_user_id: 7, tags: ["ui"] }),
    task(3, "completed", 0, {
      priority: "high",
      due_date: "2000-01-01",
      completed_at: "2026-01-01T00:00:00Z",
    }),
    task(4, "in_progress", 0, { due_date: "2000-01-01" }),
  ];

  it("matches free text against title/description/tags", () => {
    expect(filterBoardTasks(tasks, { q: "api" }).map((t) => t.id)).toEqual([1]);
  });
  it("filters by priority list", () => {
    expect(filterBoardTasks(tasks, { priority: ["urgent", "high"] }).map((t) => t.id)).toEqual([1, 3]);
  });
  it("filters unassigned vs assigned", () => {
    expect(filterBoardTasks(tasks, { assigneeId: "none" }).map((t) => t.id)).toEqual([1, 3, 4]);
    expect(filterBoardTasks(tasks, { assigneeId: 7 }).map((t) => t.id)).toEqual([2]);
  });
  it("overdue only = past due and not completed", () => {
    expect(filterBoardTasks(tasks, { showOverdueOnly: true }).map((t) => t.id)).toEqual([4]);
  });
});

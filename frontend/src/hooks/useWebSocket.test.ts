import { describe, expect, it } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { applyWsEvent } from "@/hooks/useWebSocket";
import { queryKeys } from "@/services/queryKeys";
import type { Task, WsEvent } from "@/types/api";

function taskFixture(overrides: Partial<Task> = {}): Task {
  return {
    id: 10,
    project_id: 3,
    title: "Wire it",
    description: null,
    status: "todo",
    priority: "medium",
    due_date: null,
    assigned_user_id: null,
    assignee: null,
    tags: [],
    position: 1000,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    completed_at: null,
    comment_count: 0,
    attachment_count: 0,
    ...overrides,
  };
}

describe("applyWsEvent", () => {
  it("replaces an existing task in the board cache on task.moved", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(queryKeys.projectTasks(3), [taskFixture()]);
    const moved = { ...taskFixture(), status: "in_progress" as const, position: 1500 };
    applyWsEvent(queryClient, { type: "task.moved", payload: moved, project_id: 3 } as WsEvent);
    const board = queryClient.getQueryData<Task[]>(queryKeys.projectTasks(3));
    expect(board?.[0].status).toBe("in_progress");
    expect(board?.[0].position).toBe(1500);
  });

  it("appends task.created when the task is new", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(queryKeys.projectTasks(3), [taskFixture()]);
    applyWsEvent(queryClient, {
      type: "task.created",
      payload: taskFixture({ id: 11 }),
      project_id: 3,
    } as WsEvent);
    const board = queryClient.getQueryData<Task[]>(queryKeys.projectTasks(3));
    expect(board?.map((t) => t.id)).toEqual([10, 11]);
  });

  it("leaves caches untouched for payloads that are not objects", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(queryKeys.projectTasks(3), [taskFixture()]);
    applyWsEvent(queryClient, { type: "task.updated", payload: null } as WsEvent);
    expect(queryClient.getQueryData<Task[]>(queryKeys.projectTasks(3))).toHaveLength(1);
  });
});

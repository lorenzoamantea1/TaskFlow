import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, act } from "@testing-library/react";
import { applyWsEvent, useWebSocket } from "@/hooks/useWebSocket";
import { queryKeys } from "@/services/queryKeys";
import { useAuthStore } from "@/stores/auth";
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

  it("invalidates the global task list on task.created and task.deleted", () => {
    const listKey = queryKeys.tasks({});
    const createdClient = new QueryClient();
    createdClient.setQueryData(listKey, { items: [taskFixture()], total: 1, page: 1, page_size: 20 });
    applyWsEvent(createdClient, {
      type: "task.created",
      payload: taskFixture({ id: 12 }),
      project_id: 3,
    } as WsEvent);
    expect(createdClient.getQueryState(listKey)?.isInvalidated).toBe(true);

    const deletedClient = new QueryClient();
    deletedClient.setQueryData(listKey, { items: [], total: 0, page: 1, page_size: 20 });
    applyWsEvent(deletedClient, {
      type: "task.deleted",
      payload: { task_id: 10, project_id: 3 },
      project_id: 3,
    } as WsEvent);
    expect(deletedClient.getQueryState(listKey)?.isInvalidated).toBe(true);
  });
});

/** Minimal WebSocket double: the hook only uses onopen/onclose/send/close. */
class FakeSocket {
  static instances: FakeSocket[] = [];
  static OPEN = 1;
  static CONNECTING = 0;
  static CLOSED = 3;
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onmessage: ((message: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    FakeSocket.instances.push(this);
  }
  send(): void {}
  close(): void {
    this.readyState = 3;
    this.onclose?.({ code: 1006 });
  }
  open(): void {
    this.readyState = 1;
    this.onopen?.();
  }
}

describe("useWebSocket reconnect reconciliation", () => {
  it("invalidates the cache when the socket reconnects after a drop", () => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeSocket);
    FakeSocket.instances = [];
    useAuthStore.getState().setTokens({ access_token: "tok", refresh_token: "r" });

    const queryClient = new QueryClient();
    queryClient.setQueryData(queryKeys.projects(), {
      items: [],
      total: 0,
      page: 1,
      page_size: 20,
    });
    const { result } = renderHook(() => useWebSocket(true), {
      wrapper: ({ children }) =>
        createElement(QueryClientProvider, { client: queryClient }, children),
    });

    const first = FakeSocket.instances[0];
    act(() => {
      first.open();
    });
    expect(result.current.connected).toBe(true);
    // The very first open must not invalidate anything.
    expect(queryClient.getQueryState(queryKeys.projects())?.isInvalidated).toBeFalsy();

    act(() => {
      first.close();
    });
    expect(result.current.connected).toBe(false);
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    const second = FakeSocket.instances[1];
    act(() => {
      second.open();
    });
    expect(result.current.connected).toBe(true);
    // Reconnect must reconcile everything missed while offline (IMPROVEMENT_PLAN 1.5).
    expect(queryClient.getQueryState(queryKeys.projects())?.isInvalidated).toBe(true);

    vi.useRealTimers();
    vi.unstubAllGlobals();
    useAuthStore.getState().clear();
  });
});

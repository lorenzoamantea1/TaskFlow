import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, act } from "@testing-library/react";
import { applyWsEvent, useWebSocket } from "@/hooks/useWebSocket";
import { queryKeys } from "@/services/queryKeys";
import { useAuthStore } from "@/stores/auth";
import type {
  AppNotification,
  Comment,
  NotificationList,
  Project,
  Task,
  WsEvent,
} from "@/types/api";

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

function commentFixture(overrides: Partial<Comment> = {}): Comment {
  return {
    id: 100,
    task_id: 42,
    user_id: 7,
    author: { id: 7, username: "carol", avatar_url: null },
    content: "Looks good to me",
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function notificationFixture(overrides: Partial<AppNotification> = {}): AppNotification {
  return {
    id: 200,
    title: "Assigned",
    message: "You were assigned a task",
    type: "assignment",
    link: null,
    is_read: false,
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function projectFixture(overrides: Partial<Project> = {}): Project {
  return {
    id: 1,
    name: "Atlas",
    description: null,
    owner_id: 7,
    team_id: null,
    status: "active",
    priority: "medium",
    start_date: null,
    deadline: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    progress: 0,
    task_count: 0,
    completed_task_count: 0,
    members: [],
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

  it("appends comment.new to the comments cache, dedupes by id, invalidates comments + board", () => {
    const queryClient = new QueryClient();
    const commentsKey = queryKeys.comments(42);
    const boardKey = queryKeys.projectTasks(3);
    queryClient.setQueryData(commentsKey, [commentFixture({ id: 1 })]);
    queryClient.setQueryData(boardKey, [taskFixture()]);

    // First delivery: the payload carries the project scope, the envelope does not.
    applyWsEvent(queryClient, {
      type: "comment.new",
      payload: commentFixture({ id: 2, task_id: 42, project_id: 3 }),
    } as WsEvent);

    expect(queryClient.getQueryData<Comment[]>(commentsKey)?.map((c) => c.id)).toEqual([1, 2]);
    expect(queryClient.getQueryState(commentsKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(boardKey)?.isInvalidated).toBe(true);

    // Duplicate delivery (project scope only on the envelope): must not append twice.
    applyWsEvent(queryClient, {
      type: "comment.new",
      payload: commentFixture({ id: 2, task_id: 42 }),
      project_id: 3,
    } as WsEvent);
    expect(queryClient.getQueryData<Comment[]>(commentsKey)?.map((c) => c.id)).toEqual([1, 2]);
  });

  it("leaves the comments cache empty when no list is cached yet", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(queryKeys.projectTasks(3), [taskFixture()]);
    applyWsEvent(queryClient, {
      type: "comment.new",
      payload: commentFixture({ id: 5, task_id: 42, project_id: 3 }),
      project_id: 3,
    } as WsEvent);
    // The updater bails on a missing cache — no half-written entry is created.
    expect(queryClient.getQueryData(queryKeys.comments(42))).toBeUndefined();
    expect(queryClient.getQueryState(queryKeys.comments(42))).toBeUndefined();
    // The board key is still invalidated (comment counts change there).
    expect(queryClient.getQueryState(queryKeys.projectTasks(3))?.isInvalidated).toBe(true);
  });

  it("prepends notification.new into cached envelopes and bumps the unread count", () => {
    const queryClient = new QueryClient();
    const listKey = queryKeys.notifications();
    const unreadKey = queryKeys.unreadCount;
    queryClient.setQueryData(listKey, {
      items: [notificationFixture({ id: 1 }), notificationFixture({ id: 2 })],
      total: 2,
      page: 1,
      page_size: 20,
      unread_count: 2,
    } satisfies NotificationList);
    queryClient.setQueryData(unreadKey, 2);

    applyWsEvent(queryClient, {
      type: "notification.new",
      payload: notificationFixture({ id: 3 }),
    } as WsEvent);

    // Newest first inside the cached envelope…
    const data = queryClient.getQueryData<NotificationList>(listKey);
    expect(data?.items.map((n) => n.id)).toEqual([3, 1, 2]);
    // …the list is marked stale for a refetch…
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
    // …and the unread badge query is bumped optimistically. (Its invalidation
    // flag is cleared again by the setQueryData that follows — the optimistic
    // value already matches the server, so no refetch is needed.)
    expect(queryClient.getQueryData<number>(unreadKey)).toBe(3);

    // A replayed notification must not duplicate the row.
    applyWsEvent(queryClient, {
      type: "notification.new",
      payload: notificationFixture({ id: 3 }),
    } as WsEvent);
    expect(
      queryClient.getQueryData<NotificationList>(listKey)?.items.map((n) => n.id),
    ).toEqual([3, 1, 2]);
  });

  it("removes task.deleted from the board cache and drops the task detail key", () => {
    const queryClient = new QueryClient();
    const boardKey = queryKeys.projectTasks(3);
    queryClient.setQueryData(boardKey, [taskFixture({ id: 10 }), taskFixture({ id: 11 })]);
    queryClient.setQueryData(queryKeys.task(10), taskFixture({ id: 10 }));
    queryClient.setQueryData(queryKeys.projects(), {
      items: [projectFixture()],
      total: 1,
      page: 1,
      page_size: 20,
    });
    // A concrete /search list key so the tasksListAll prefix invalidation has
    // an existing query to mark (invalidateQueries never creates entries).
    const listKey = queryKeys.tasks({});
    queryClient.setQueryData(listKey, { items: [taskFixture({ id: 10 })], total: 1, page: 1, page_size: 20 });

    applyWsEvent(queryClient, {
      type: "task.deleted",
      payload: { task_id: 10 },
      project_id: 3,
    } as WsEvent);

    // Gone from the board…
    expect(queryClient.getQueryData<Task[]>(boardKey)?.map((t) => t.id)).toEqual([11]);
    // …and the detail cache entry is removed outright (removeQueries, not patch).
    expect(queryClient.getQueryData(queryKeys.task(10))).toBeUndefined();
    expect(queryClient.getQueryState(queryKeys.task(10))).toBeUndefined();
    // Project counts and the global task list are reconciled.
    expect(queryClient.getQueryState(queryKeys.projects())?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
  });

  it("resolves the task.deleted board scope from the payload when the envelope has none", () => {
    const queryClient = new QueryClient();
    const boardKey = queryKeys.projectTasks(3);
    queryClient.setQueryData(boardKey, [taskFixture({ id: 10 }), taskFixture({ id: 11 })]);

    applyWsEvent(queryClient, {
      type: "task.deleted",
      payload: { task_id: 11, project_id: 3 },
    } as WsEvent);

    expect(queryClient.getQueryData<Task[]>(boardKey)?.map((t) => t.id)).toEqual([10]);
  });

  it("ignores task.deleted when the task_id is not a finite number", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(queryKeys.projectTasks(3), [taskFixture()]);
    applyWsEvent(queryClient, {
      type: "task.deleted",
      payload: { task_id: "10abc" },
      project_id: 3,
    } as WsEvent);
    expect(queryClient.getQueryData<Task[]>(queryKeys.projectTasks(3))).toHaveLength(1);
  });

  it("patches the project cache and invalidates the projects list on project.updated", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(queryKeys.project(1), projectFixture());
    queryClient.setQueryData(queryKeys.projects(), {
      items: [projectFixture()],
      total: 1,
      page: 1,
      page_size: 20,
    });

    applyWsEvent(queryClient, {
      type: "project.updated",
      payload: { ...projectFixture(), name: "Atlas v2", status: "completed" },
    } as WsEvent);

    const cached = queryClient.getQueryData<Project>(queryKeys.project(1));
    expect(cached?.name).toBe("Atlas v2");
    expect(cached?.status).toBe("completed");
    expect(queryClient.getQueryState(queryKeys.projects())?.isInvalidated).toBe(true);
    // The singular project key is not caught by the plural projectsAll prefix.
    expect(queryClient.getQueryState(queryKeys.project(1))?.isInvalidated).toBe(false);
  });

  it("ignores non-object payloads on the comment/notification/project branches", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(queryKeys.comments(42), [commentFixture()]);
    queryClient.setQueryData(queryKeys.project(1), projectFixture());

    applyWsEvent(queryClient, { type: "comment.new", payload: null } as WsEvent);
    applyWsEvent(queryClient, { type: "notification.new", payload: "nope" } as WsEvent);
    applyWsEvent(queryClient, { type: "project.updated", payload: 42 } as WsEvent);

    expect(queryClient.getQueryData<Comment[]>(queryKeys.comments(42))).toHaveLength(1);
    expect(queryClient.getQueryData<Project>(queryKeys.project(1))?.name).toBe("Atlas");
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

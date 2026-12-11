import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, act } from "@testing-library/react";
import {
  applyWsEvent,
  cancelPendingProjectInvalidations,
  useWebSocket,
} from "@/hooks/useWebSocket";
import { queryKeys } from "@/services/queryKeys";
import type { CommentsPage } from "@/hooks/useTaskDetail";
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
    edited_at: null,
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
    // Since 4.7c the invalidation is coalesced per project: it lands on the
    // trailing edge of the ~500 ms window, not synchronously with the event.
    vi.useFakeTimers();
    try {
      cancelPendingProjectInvalidations();
      const listKey = queryKeys.tasks({});

      const createdClient = new QueryClient();
      createdClient.setQueryData(listKey, { items: [taskFixture()], total: 1, page: 1, page_size: 20 });
      applyWsEvent(createdClient, {
        type: "task.created",
        payload: taskFixture({ id: 12 }),
        project_id: 3,
      } as WsEvent);
      expect(createdClient.getQueryState(listKey)?.isInvalidated).toBeFalsy();
      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(createdClient.getQueryState(listKey)?.isInvalidated).toBe(true);
      // The module-level timer map is shared: clear it so the second client's
      // schedule is not swallowed by the first client's pending timer.
      cancelPendingProjectInvalidations();

      const deletedClient = new QueryClient();
      deletedClient.setQueryData(listKey, { items: [], total: 0, page: 1, page_size: 20 });
      applyWsEvent(deletedClient, {
        type: "task.deleted",
        payload: { task_id: 10, project_id: 3 },
        project_id: 3,
      } as WsEvent);
      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(deletedClient.getQueryState(listKey)?.isInvalidated).toBe(true);
    } finally {
      cancelPendingProjectInvalidations();
      vi.useRealTimers();
    }
  });

  it("appends comment.new to the comments cache, dedupes by id, invalidates comments + board", () => {
    const queryClient = new QueryClient();
    const commentsKey = queryKeys.comments(42);
    const boardKey = queryKeys.projectTasks(3);
    queryClient.setQueryData<CommentsPage>(commentsKey, {
      items: [commentFixture({ id: 1 })],
      total: 1,
    });
    queryClient.setQueryData(boardKey, [taskFixture()]);

    // First delivery: the payload carries the project scope, the envelope does not.
    applyWsEvent(queryClient, {
      type: "comment.new",
      payload: commentFixture({ id: 2, task_id: 42, project_id: 3 }),
    } as WsEvent);

    expect(
      queryClient.getQueryData<CommentsPage>(commentsKey)?.items.map((c) => c.id),
    ).toEqual([1, 2]);
    expect(queryClient.getQueryData<CommentsPage>(commentsKey)?.total).toBe(2);
    expect(queryClient.getQueryState(commentsKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(boardKey)?.isInvalidated).toBe(true);

    // Duplicate delivery (project scope only on the envelope): must not append twice.
    applyWsEvent(queryClient, {
      type: "comment.new",
      payload: commentFixture({ id: 2, task_id: 42 }),
      project_id: 3,
    } as WsEvent);
    expect(
      queryClient.getQueryData<CommentsPage>(commentsKey)?.items.map((c) => c.id),
    ).toEqual([1, 2]);
    // The deduped delivery must not double-count.
    expect(queryClient.getQueryData<CommentsPage>(commentsKey)?.total).toBe(2);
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

  it("replaces a cached comment in place on comment.updated (Batch 6 §3)", () => {
    const queryClient = new QueryClient();
    const commentsKey = queryKeys.comments(42);
    queryClient.setQueryData<CommentsPage>(commentsKey, {
      items: [commentFixture({ id: 1 }), commentFixture({ id: 2 })],
      total: 2,
    });

    applyWsEvent(queryClient, {
      type: "comment.updated",
      payload: commentFixture({
        id: 1,
        task_id: 42,
        project_id: 3,
        content: "edited content",
        edited_at: "2026-01-02T00:00:00Z",
      }),
      project_id: 3,
    } as WsEvent);

    const data = queryClient.getQueryData<CommentsPage>(commentsKey);
    // Same ids, same order — the row itself is replaced, not appended.
    expect(data?.items.map((comment) => comment.id)).toEqual([1, 2]);
    expect(data?.total).toBe(2);
    expect(data?.items.find((comment) => comment.id === 1)?.content).toBe("edited content");
    expect(data?.items.find((comment) => comment.id === 1)?.edited_at).toBe(
      "2026-01-02T00:00:00Z",
    );
    // …and the list is marked stale for reconciliation.
    expect(queryClient.getQueryState(commentsKey)?.isInvalidated).toBe(true);
  });

  it("appends an unknown comment on comment.updated", () => {
    const queryClient = new QueryClient();
    const commentsKey = queryKeys.comments(42);
    queryClient.setQueryData<CommentsPage>(commentsKey, {
      items: [commentFixture({ id: 1 })],
      total: 1,
    });

    applyWsEvent(queryClient, {
      type: "comment.updated",
      payload: commentFixture({ id: 2, task_id: 42, project_id: 3 }),
      project_id: 3,
    } as WsEvent);

    expect(
      queryClient.getQueryData<CommentsPage>(commentsKey)?.items.map((c) => c.id),
    ).toEqual([1, 2]);
    expect(queryClient.getQueryData<CommentsPage>(commentsKey)?.total).toBe(2);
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
    vi.useFakeTimers();
    try {
      cancelPendingProjectInvalidations();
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

      // Gone from the board immediately (optimistic patch, still synchronous)…
      expect(queryClient.getQueryData<Task[]>(boardKey)?.map((t) => t.id)).toEqual([11]);
      // …and the detail cache entry is removed outright (removeQueries, not patch).
      expect(queryClient.getQueryData(queryKeys.task(10))).toBeUndefined();
      expect(queryClient.getQueryState(queryKeys.task(10))).toBeUndefined();
      // Project counts and the global task list are reconciled — on the
      // trailing edge of the coalescing window (4.7c).
      expect(queryClient.getQueryState(queryKeys.projects())?.isInvalidated).toBeFalsy();
      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(queryClient.getQueryState(queryKeys.projects())?.isInvalidated).toBe(true);
      expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
    } finally {
      cancelPendingProjectInvalidations();
      vi.useRealTimers();
    }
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
    queryClient.setQueryData<CommentsPage>(queryKeys.comments(42), {
      items: [commentFixture()],
      total: 1,
    });
    queryClient.setQueryData(queryKeys.project(1), projectFixture());

    applyWsEvent(queryClient, { type: "comment.new", payload: null } as WsEvent);
    applyWsEvent(queryClient, { type: "notification.new", payload: "nope" } as WsEvent);
    applyWsEvent(queryClient, { type: "project.updated", payload: 42 } as WsEvent);

    expect(queryClient.getQueryData<CommentsPage>(queryKeys.comments(42))?.items).toHaveLength(1);
    expect(queryClient.getQueryData<Project>(queryKeys.project(1))?.name).toBe("Atlas");
  });
});

describe("applyWsEvent invalidation coalescing (IMPROVEMENT_PLAN 4.7c)", () => {
  it("collapses a burst of task events for one project into ONE invalidation pass", () => {
    vi.useFakeTimers();
    try {
      cancelPendingProjectInvalidations();
      const queryClient = new QueryClient();
      const boardKey = queryKeys.projectTasks(3);
      queryClient.setQueryData(boardKey, [taskFixture()]);
      queryClient.setQueryData(queryKeys.projects(), {
        items: [],
        total: 0,
        page: 1,
        page_size: 20,
      });
      const listKey = queryKeys.tasks({});
      queryClient.setQueryData(listKey, {
        items: [taskFixture()],
        total: 1,
        page: 1,
        page_size: 20,
      });
      const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

      applyWsEvent(queryClient, {
        type: "task.created",
        payload: taskFixture({ id: 11 }),
        project_id: 3,
      } as WsEvent);
      applyWsEvent(queryClient, {
        type: "task.updated",
        payload: taskFixture({ id: 10, title: "Renamed" }),
        project_id: 3,
      } as WsEvent);
      applyWsEvent(queryClient, {
        type: "task.moved",
        payload: taskFixture({ id: 10, status: "in_progress" }),
        project_id: 3,
      } as WsEvent);

      // Optimistic patches land immediately…
      expect(queryClient.getQueryData<Task[]>(boardKey)?.map((t) => t.id)).toEqual([10, 11]);
      expect(queryClient.getQueryData<Task>(queryKeys.task(11))?.id).toBe(11);
      // …but a burst triggers NO refetch until the window goes quiet.
      expect(invalidateSpy).not.toHaveBeenCalled();
      expect(queryClient.getQueryState(boardKey)?.isInvalidated).toBeFalsy();
      expect(queryClient.getQueryState(listKey)?.isInvalidated).toBeFalsy();

      act(() => {
        vi.advanceTimersByTime(500);
      });
      // ONE pass for the whole burst: board + projects + task list, once each.
      expect(invalidateSpy).toHaveBeenCalledTimes(3);
      expect(queryClient.getQueryState(boardKey)?.isInvalidated).toBe(true);
      expect(queryClient.getQueryState(queryKeys.projects())?.isInvalidated).toBe(true);
      expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
    } finally {
      cancelPendingProjectInvalidations();
      vi.useRealTimers();
    }
  });

  it("restarts the window on every event — trailing edge, not leading", () => {
    vi.useFakeTimers();
    try {
      cancelPendingProjectInvalidations();
      const queryClient = new QueryClient();
      const listKey = queryKeys.tasks({});
      queryClient.setQueryData(listKey, {
        items: [taskFixture()],
        total: 1,
        page: 1,
        page_size: 20,
      });

      applyWsEvent(queryClient, {
        type: "task.updated",
        payload: taskFixture(),
        project_id: 3,
      } as WsEvent);
      act(() => {
        vi.advanceTimersByTime(400);
      });
      // A second event 400 ms in restarts the ~500 ms window…
      applyWsEvent(queryClient, {
        type: "task.moved",
        payload: taskFixture({ status: "in_review" }),
        project_id: 3,
      } as WsEvent);
      act(() => {
        vi.advanceTimersByTime(400);
      });
      // …so 800 ms after the first event nothing is stale yet…
      expect(queryClient.getQueryState(listKey)?.isInvalidated).toBeFalsy();
      act(() => {
        vi.advanceTimersByTime(100);
      });
      // …and the single pass lands 500 ms after the LAST event.
      expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
    } finally {
      cancelPendingProjectInvalidations();
      vi.useRealTimers();
    }
  });

  it("schedules each project independently", () => {
    vi.useFakeTimers();
    try {
      cancelPendingProjectInvalidations();
      const queryClient = new QueryClient();
      queryClient.setQueryData(queryKeys.projectTasks(3), [taskFixture()]);
      queryClient.setQueryData(
        queryKeys.projectTasks(5),
        [taskFixture({ id: 20, project_id: 5 })],
      );

      applyWsEvent(queryClient, {
        type: "task.created",
        payload: taskFixture({ id: 11 }),
        project_id: 3,
      } as WsEvent);
      applyWsEvent(queryClient, {
        type: "task.created",
        payload: taskFixture({ id: 21, project_id: 5 }),
        project_id: 5,
      } as WsEvent);
      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(queryClient.getQueryState(queryKeys.projectTasks(3))?.isInvalidated).toBe(true);
      expect(queryClient.getQueryState(queryKeys.projectTasks(5))?.isInvalidated).toBe(true);
    } finally {
      cancelPendingProjectInvalidations();
      vi.useRealTimers();
    }
  });

  it("never invalidates analytics on task events (60 s staleTime covers them)", () => {
    vi.useFakeTimers();
    try {
      cancelPendingProjectInvalidations();
      const queryClient = new QueryClient();
      // 4.7c dropped analyticsAll from per-task events; seed an analytics
      // entry so a missing invalidation is observable, not just an absent key.
      const analyticsKey = queryKeys.analytics("overview");
      queryClient.setQueryData(analyticsKey, { total_projects: 0, active_tasks: 0 });
      queryClient.setQueryData(queryKeys.projectTasks(3), [taskFixture()]);
      const listKey = queryKeys.tasks({});
      queryClient.setQueryData(listKey, {
        items: [],
        total: 0,
        page: 1,
        page_size: 20,
      });

      applyWsEvent(queryClient, {
        type: "task.created",
        payload: taskFixture({ id: 11 }),
        project_id: 3,
      } as WsEvent);
      applyWsEvent(queryClient, {
        type: "task.deleted",
        payload: { task_id: 10, project_id: 3 },
        project_id: 3,
      } as WsEvent);
      act(() => {
        vi.advanceTimersByTime(1_000);
      });

      // The coalesced pass ran for board/projects/task list…
      expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
      // …and analytics was left alone entirely.
      expect(queryClient.getQueryState(analyticsKey)?.isInvalidated).toBeFalsy();
    } finally {
      cancelPendingProjectInvalidations();
      vi.useRealTimers();
    }
  });

  it("falls back to synchronous invalidation when no project scope resolves", () => {
    cancelPendingProjectInvalidations();
    try {
      const queryClient = new QueryClient();
      queryClient.setQueryData(queryKeys.projects(), {
        items: [],
        total: 0,
        page: 1,
        page_size: 20,
      });
      const listKey = queryKeys.tasks({});
      queryClient.setQueryData(listKey, {
        items: [],
        total: 0,
        page: 1,
        page_size: 20,
      });

      // Degenerate frame: no project_id on the payload or the envelope.
      applyWsEvent(queryClient, {
        type: "task.updated",
        payload: { id: 5, title: "orphan" } as unknown as Task,
      } as WsEvent);

      expect(queryClient.getQueryState(queryKeys.projects())?.isInvalidated).toBe(true);
      expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
    } finally {
      cancelPendingProjectInvalidations();
    }
  });
});

/** Wire frame for a notification event type that is not (yet) a member of
 *  the shared WsEventType union (IMPROVEMENT_PLAN 5.2). */
function notificationWsEvent(type: string, payload: unknown): WsEvent {
  return { type, payload } as unknown as WsEvent;
}

describe("applyWsEvent notification read/delete events (IMPROVEMENT_PLAN 5.2)", () => {
  it("notification.updated patches the row in place and decrements the unread badge", () => {
    const queryClient = new QueryClient();
    const listKey = queryKeys.notifications();
    const unreadKey = queryKeys.unreadCount;
    queryClient.setQueryData(listKey, {
      items: [
        notificationFixture({ id: 1, is_read: false }),
        notificationFixture({ id: 2, is_read: true }),
      ],
      total: 2,
      page: 1,
      page_size: 20,
      unread_count: 1,
    } satisfies NotificationList);
    queryClient.setQueryData(unreadKey, 1);

    applyWsEvent(
      queryClient,
      notificationWsEvent(
        "notification.updated",
        notificationFixture({ id: 1, is_read: true }),
      ),
    );

    // The row is replaced in place (same position, read flag flipped)…
    const data = queryClient.getQueryData<NotificationList>(listKey);
    expect(data?.items.map((n) => [n.id, n.is_read])).toEqual([
      [1, true],
      [2, true],
    ]);
    // …the list is stale for a refetch (pagination + envelope unread_count)…
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
    // …and the unread->read flip drops the badge optimistically.
    expect(queryClient.getQueryData<number>(unreadKey)).toBe(0);
  });

  it("notification.updated leaves the badge value alone when the row was already read", () => {
    const queryClient = new QueryClient();
    const listKey = queryKeys.notifications();
    const unreadKey = queryKeys.unreadCount;
    queryClient.setQueryData(listKey, {
      items: [notificationFixture({ id: 1, is_read: true })],
      total: 1,
      page: 1,
      page_size: 20,
      unread_count: 0,
    } satisfies NotificationList);
    queryClient.setQueryData(unreadKey, 0);

    applyWsEvent(
      queryClient,
      notificationWsEvent(
        "notification.updated",
        notificationFixture({ id: 1, is_read: true }),
      ),
    );

    expect(queryClient.getQueryData<number>(unreadKey)).toBe(0);
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
    // No optimistic flip happened, so the badge query stays invalidated and
    // a refetch reconciles it.
    expect(queryClient.getQueryState(unreadKey)?.isInvalidated).toBe(true);
  });

  it("notification.deleted removes the row, decrements the badge and survives replays", () => {
    const queryClient = new QueryClient();
    const listKey = queryKeys.notifications();
    const unreadKey = queryKeys.unreadCount;
    queryClient.setQueryData(listKey, {
      items: [
        notificationFixture({ id: 1, is_read: false }),
        notificationFixture({ id: 2, is_read: false }),
      ],
      total: 2,
      page: 1,
      page_size: 20,
      unread_count: 2,
    } satisfies NotificationList);
    queryClient.setQueryData(unreadKey, 2);

    applyWsEvent(
      queryClient,
      notificationWsEvent("notification.deleted", { notification_id: 1 }),
    );

    expect(queryClient.getQueryData<NotificationList>(listKey)?.items.map((n) => n.id)).toEqual([2]);
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
    // The removed row was unread: badge drops by exactly one.
    expect(queryClient.getQueryData<number>(unreadKey)).toBe(1);

    // A replayed delete (row already gone from the cache) must not decrement
    // again; it only re-invalidates for reconciliation.
    applyWsEvent(
      queryClient,
      notificationWsEvent("notification.deleted", { notification_id: 1 }),
    );
    expect(queryClient.getQueryData<number>(unreadKey)).toBe(1);
    expect(
      queryClient.getQueryData<NotificationList>(listKey)?.items.map((n) => n.id),
    ).toEqual([2]);
  });

  it("notification.deleted for an id outside the cache only invalidates", () => {
    const queryClient = new QueryClient();
    const listKey = queryKeys.notifications();
    const unreadKey = queryKeys.unreadCount;
    queryClient.setQueryData(listKey, {
      items: [notificationFixture({ id: 1, is_read: false })],
      total: 1,
      page: 1,
      page_size: 20,
      unread_count: 1,
    } satisfies NotificationList);
    queryClient.setQueryData(unreadKey, 1);

    applyWsEvent(
      queryClient,
      notificationWsEvent("notification.deleted", { notification_id: 99 }),
    );

    // Nothing to patch, but both queries are stale so a refetch reconciles.
    expect(queryClient.getQueryData<NotificationList>(listKey)?.items.map((n) => n.id)).toEqual([1]);
    expect(queryClient.getQueryData<number>(unreadKey)).toBe(1);
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(unreadKey)?.isInvalidated).toBe(true);
  });

  it("ignores malformed notification.updated/deleted frames", () => {
    const queryClient = new QueryClient();
    const listKey = queryKeys.notifications();
    queryClient.setQueryData(listKey, {
      items: [notificationFixture({ id: 1, is_read: false })],
      total: 1,
      page: 1,
      page_size: 20,
      unread_count: 1,
    } satisfies NotificationList);

    applyWsEvent(queryClient, notificationWsEvent("notification.updated", null));
    applyWsEvent(queryClient, notificationWsEvent("notification.updated", { title: "no id" }));
    applyWsEvent(
      queryClient,
      notificationWsEvent("notification.deleted", { notification_id: "abc" }),
    );
    applyWsEvent(queryClient, notificationWsEvent("notification.deleted", "nope"));

    expect(queryClient.getQueryData<NotificationList>(listKey)?.items.map((n) => n.id)).toEqual([1]);
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBeFalsy();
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

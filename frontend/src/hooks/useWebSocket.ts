/**
 * Live updates over `ws://…/ws?token=<access_token>` (contract §WebSocket).
 *
 * Sends `{"type":"ping"}` every 25 s, reconnects with exponential backoff and
 * patches / invalidates the react-query cache for every server event.
 *
 * Task-event refetches are coalesced per project (IMPROVEMENT_PLAN 4.7c):
 * optimistic cache patches stay synchronous, but the refetch reconciliation
 * (board + project list + global task list) runs as ONE trailing pass per
 * project after a ~500 ms quiet window — a burst no longer storms the cache.
 *
 * Notification read/delete events (IMPROVEMENT_PLAN 5.2 —
 * `notification.updated` / `notification.deleted`) are applied DIRECTLY,
 * without the coalescing helper: they are low-volume and directed, and the
 * badge/list must stay live on every tab.
 */
import { useEffect, useRef, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, WS_URL } from "@/services/api";
import { queryKeys } from "@/services/queryKeys";
import type { CommentsPage } from "@/hooks/useTaskDetail";
import { useAuthStore } from "@/stores/auth";
import type {
  AppNotification,
  Comment,
  Project,
  Task,
  WsEvent,
} from "@/types/api";

const PING_INTERVAL_MS = 25_000;
const BASE_RECONNECT_DELAY_MS = 1_000;
const MAX_RECONNECT_DELAY_MS = 30_000;
const UNAUTHORIZED_CLOSE_CODE = 4401;

/**
 * Per-project invalidation coalescing window (IMPROVEMENT_PLAN 4.7c). Every
 * task event used to invalidate board + projectsAll + analyticsAll +
 * tasksListAll on its own (~6 refetches per event); now a burst for one
 * project collapses into ONE trailing refetch pass. `analyticsAll` is gone
 * from task events entirely — analytics queries carry a 60 s staleTime and
 * refresh on their own.
 */
const PROJECT_INVALIDATION_WINDOW_MS = 500;

/** Pending trailing-edge timers keyed by project id (module-level: the WS
 *  hook is an app singleton, and the map keeps the helper testable). */
const projectInvalidationTimers = new Map<number, ReturnType<typeof setTimeout>>();

/** Drop pending coalescing timers — test/teardown seam. */
export function cancelPendingProjectInvalidations(): void {
  for (const timer of projectInvalidationTimers.values()) clearTimeout(timer);
  projectInvalidationTimers.clear();
}

/**
 * Schedule ONE invalidation pass per project, debounced on the trailing edge:
 * every call restarts the ~500 ms window; when it expires, the board, project
 * list and global task list are invalidated once for that project.
 */
function scheduleProjectInvalidation(queryClient: QueryClient, projectId: number): void {
  const pending = projectInvalidationTimers.get(projectId);
  if (pending !== undefined) clearTimeout(pending);
  projectInvalidationTimers.set(
    projectId,
    setTimeout(() => {
      projectInvalidationTimers.delete(projectId);
      void queryClient.invalidateQueries({ queryKey: queryKeys.projectTasks(projectId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasksListAll });
    }, PROJECT_INVALIDATION_WINDOW_MS),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Cache maintenance for a single websocket event. Exported for tests. */
export function applyWsEvent(queryClient: QueryClient, event: WsEvent): void {
  const type = event.type;
  const { payload } = event;
  const projectId = event.project_id ?? null;

  switch (type) {
    case "task.created":
    case "task.updated":
    case "task.moved": {
      if (!isRecord(payload)) return;
      const task = payload as unknown as Task;
      const scopedProjectId = task.project_id ?? projectId;
      const boardKey = queryKeys.projectTasks(scopedProjectId ?? 0);
      queryClient.setQueryData<Task[]>(boardKey, (current) => {
        if (!current) return current;
        const exists = current.some((item) => item.id === task.id);
        return exists
          ? current.map((item) => (item.id === task.id ? task : item))
          : [...current, task];
      });
      queryClient.setQueryData(queryKeys.task(task.id), task);
      // Refetch reconciliation is coalesced per project (4.7c): the optimistic
      // patches above keep the UI live, and ONE trailing pass refreshes board
      // + project counts + the global task list (/search, 1.6) for the whole
      // burst. analyticsAll is intentionally NOT invalidated here: the
      // analytics queries carry a 60 s staleTime and refresh on their own.
      if (scopedProjectId !== null && scopedProjectId !== undefined) {
        scheduleProjectInvalidation(queryClient, scopedProjectId);
      } else {
        // Degenerate: no project scope resolvable — keep the old per-event
        // invalidation so nothing rots.
        queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
        queryClient.invalidateQueries({ queryKey: queryKeys.tasksListAll });
      }
      return;
    }
    case "task.deleted": {
      if (!isRecord(payload)) return;
      const taskId = Number(payload.task_id);
      if (!Number.isFinite(taskId)) return;
      const scopedProjectId = projectId ?? (payload.project_id as number | undefined);
      if (scopedProjectId !== null && scopedProjectId !== undefined) {
        queryClient.setQueryData<Task[]>(queryKeys.projectTasks(scopedProjectId), (current) =>
          current ? current.filter((task) => task.id !== taskId) : current,
        );
      }
      queryClient.removeQueries({ queryKey: queryKeys.task(taskId) });
      // Coalesced per project like the other task events (4.7c); the shared
      // pass also re-fetches the board so deletions reconcile counts/positions.
      // Remotely deleted tasks must vanish from the global list too (1.6).
      if (scopedProjectId !== null && scopedProjectId !== undefined) {
        scheduleProjectInvalidation(queryClient, scopedProjectId);
      } else {
        queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
        queryClient.invalidateQueries({ queryKey: queryKeys.tasksListAll });
      }
      return;
    }
    case "project.updated": {
      if (!isRecord(payload)) return;
      const project = payload as unknown as Project;
      queryClient.setQueryData(queryKeys.project(project.id), project);
      queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
      return;
    }
    case "comment.new": {
      if (!isRecord(payload)) return;
      const comment = payload as unknown as Comment;
      queryClient.setQueryData<CommentsPage>(queryKeys.comments(comment.task_id), (current) => {
        if (!current) return current;
        return current.items.some((item) => item.id === comment.id)
          ? current
          : { items: [...current.items, comment], total: current.total + 1 };
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.comments(comment.task_id),
        exact: true,
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.projectTasks(comment.project_id ?? projectId ?? 0),
        exact: true,
      });
      return;
    }
    case "comment.updated": {
      if (!isRecord(payload)) return;
      const comment = payload as unknown as Comment;
      // Batch 6 §3: same cache treatment as comment.new, except the row is
      // REPLACED in place when already cached (edited content/edited_at), and
      // appended only when the edit arrived for a comment this client never
      // saw. The invalidation still reconciles against the server.
      queryClient.setQueryData<CommentsPage>(queryKeys.comments(comment.task_id), (current) => {
        if (!current) return current;
        return current.items.some((item) => item.id === comment.id)
          ? {
              ...current,
              items: current.items.map((item) =>
                item.id === comment.id ? comment : item,
              ),
            }
          : { items: [...current.items, comment], total: current.total + 1 };
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.comments(comment.task_id),
        exact: true,
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.projectTasks(comment.project_id ?? projectId ?? 0),
        exact: true,
      });
      return;
    }
    case "notification.new": {
      if (!isRecord(payload)) return;
      const notification = payload as unknown as AppNotification;
      // Prepend the new row into every cached notifications envelope.
      queryClient.setQueriesData<{ items: AppNotification[] }>(
        { queryKey: queryKeys.notificationsAll },
        (data) => {
          if (!data || !Array.isArray(data.items)) return data;
          if (data.items.some((item) => item.id === notification.id)) return data;
          return { ...data, items: [notification, ...data.items] };
        },
      );
      queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.unreadCount });
      queryClient.setQueryData<number>(queryKeys.unreadCount, (current) =>
        typeof current === "number" ? current + 1 : current,
      );
      return;
    }
    case "notification.updated": {
      if (!isRecord(payload)) return;
      const notification = payload as unknown as AppNotification;
      if (typeof notification.id !== "number") return;
      // Replace the row inside every cached notifications envelope. Track
      // whether it flips unread -> read so the badge drops by exactly one:
      // the updater can run for several cached envelopes, the decrement
      // happens once, outside it.
      let flippedToRead = false;
      queryClient.setQueriesData<{ items: AppNotification[] }>(
        { queryKey: queryKeys.notificationsAll },
        (data) => {
          if (!data || !Array.isArray(data.items)) return data;
          const existing = data.items.find((item) => item.id === notification.id);
          if (!existing) return data;
          if (!existing.is_read && notification.is_read) flippedToRead = true;
          return {
            ...data,
            items: data.items.map((item) =>
              item.id === notification.id ? notification : item,
            ),
          };
        },
      );
      // Direct invalidation — NOT the coalesced project path: notification
      // events are low-volume and directed (IMPROVEMENT_PLAN 5.2), and the
      // list refetch reconciles pagination + the envelope unread_count.
      queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll });
      if (flippedToRead) {
        queryClient.setQueryData<number>(queryKeys.unreadCount, (current) =>
          typeof current === "number" && current > 0 ? current - 1 : current,
        );
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.unreadCount });
      return;
    }
    case "notification.deleted": {
      if (!isRecord(payload)) return;
      const notificationId = Number(payload.notification_id);
      if (!Number.isFinite(notificationId)) return;
      // Remove the row from every cached envelope (a soft-dismissed row is
      // filtered out of the list server-side, so removal is right for both
      // delete paths) and drop the unread badge when the row was unread.
      let removedUnread = false;
      queryClient.setQueriesData<{ items: AppNotification[] }>(
        { queryKey: queryKeys.notificationsAll },
        (data) => {
          if (!data || !Array.isArray(data.items)) return data;
          const existing = data.items.find((item) => item.id === notificationId);
          if (!existing) return data;
          if (!existing.is_read) removedUnread = true;
          return {
            ...data,
            items: data.items.filter((item) => item.id !== notificationId),
          };
        },
      );
      queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll });
      if (removedUnread) {
        queryClient.setQueryData<number>(queryKeys.unreadCount, (current) =>
          typeof current === "number" && current > 0 ? current - 1 : current,
        );
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.unreadCount });
      return;
    }
    case "pong":
    default:
      return;
  }
}

export interface UseWebSocketResult {
  connected: boolean;
  reconnecting: boolean;
}

export function useWebSocket(enabled: boolean): UseWebSocketResult {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const attemptRef = useRef(0);
  // True once the socket has been open at least once: a later `onopen` is a
  // RECONNECT, and everything missed while disconnected must be reconciled
  // (IMPROVEMENT_PLAN 1.5 — the server has no replay cursor).
  const hasConnectedOnceRef = useRef(false);

  useEffect(() => {
    if (!enabled) return;

    let socket: WebSocket | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const clearTimers = () => {
      if (pingTimer) clearInterval(pingTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      pingTimer = null;
      reconnectTimer = null;
    };

    const connect = () => {
      if (disposed) return;
      const token = useAuthStore.getState().accessToken;
      if (!token) return;

      const url = `${WS_URL}${WS_URL.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`;
      socket = new WebSocket(url);

      socket.onopen = () => {
        if (disposed) return;
        const isReconnect = hasConnectedOnceRef.current;
        hasConnectedOnceRef.current = true;
        attemptRef.current = 0;
        setConnected(true);
        setReconnecting(false);
        if (isReconnect) {
          // Events missed during the disconnect were never delivered; refetch
          // every active scope so boards/notifications/search stop showing
          // pre-disconnect data.
          void queryClient.invalidateQueries();
        }
        pingTimer = setInterval(() => {
          if (socket && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: "ping" }));
          }
        }, PING_INTERVAL_MS);
      };

      socket.onmessage = (message) => {
        try {
          const event = JSON.parse(String(message.data)) as WsEvent;
          applyWsEvent(queryClient, event);
        } catch {
          /* ignore malformed frames */
        }
      };

      socket.onerror = () => {
        if (socket && socket.readyState === WebSocket.OPEN) socket.close();
      };

      socket.onclose = (event) => {
        if (disposed) return;
        clearTimers();
        setConnected(false);
        setReconnecting(true);

        if (event.code === UNAUTHORIZED_CLOSE_CODE) {
          // `api.auth.me()` routes through the 401 → refresh → retry flow, so
          // the next reconnect attempt uses a fresh access token.
          void api.auth.me().catch(() => undefined);
        }

        const attempt = attemptRef.current;
        attemptRef.current = attempt + 1;
        const delay = Math.min(
          BASE_RECONNECT_DELAY_MS * 2 ** attempt,
          MAX_RECONNECT_DELAY_MS,
        );
        reconnectTimer = setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      disposed = true;
      clearTimers();
      if (socket) {
        socket.onclose = null;
        socket.onmessage = null;
        socket.onopen = null;
        socket.onerror = null;
        if (
          socket.readyState === WebSocket.OPEN ||
          socket.readyState === WebSocket.CONNECTING
        ) {
          socket.close();
        }
      }
      setConnected(false);
      setReconnecting(false);
    };
  }, [enabled, queryClient]);

  return { connected, reconnecting };
}

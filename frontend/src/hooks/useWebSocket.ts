/**
 * Live updates over `ws://…/ws?token=<access_token>` (contract §WebSocket).
 *
 * Sends `{"type":"ping"}` every 25 s, reconnects with exponential backoff and
 * patches / invalidates the react-query cache for every server event.
 */
import { useEffect, useRef, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, WS_URL } from "@/services/api";
import { queryKeys } from "@/services/queryKeys";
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Cache maintenance for a single websocket event. Exported for tests. */
export function applyWsEvent(queryClient: QueryClient, event: WsEvent): void {
  const { type, payload } = event;
  const projectId = event.project_id ?? null;

  switch (type) {
    case "task.created":
    case "task.updated":
    case "task.moved": {
      if (!isRecord(payload)) return;
      const task = payload as unknown as Task;
      const boardKey = queryKeys.projectTasks(task.project_id ?? projectId ?? 0);
      queryClient.setQueryData<Task[]>(boardKey, (current) => {
        if (!current) return current;
        const exists = current.some((item) => item.id === task.id);
        return exists
          ? current.map((item) => (item.id === task.id ? task : item))
          : [...current, task];
      });
      queryClient.setQueryData(queryKeys.task(task.id), task);
      queryClient.invalidateQueries({ queryKey: boardKey, exact: true });
      queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.analyticsAll });
      // The global task list (/search) must not keep serving stale rows
      // (IMPROVEMENT_PLAN 1.6).
      queryClient.invalidateQueries({ queryKey: queryKeys.tasksListAll });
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
      queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
      // Remotely deleted tasks must vanish from the global list too (1.6).
      queryClient.invalidateQueries({ queryKey: queryKeys.tasksListAll });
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
      queryClient.setQueryData<Comment[]>(queryKeys.comments(comment.task_id), (current) => {
        if (!current) return current;
        return current.some((item) => item.id === comment.id)
          ? current
          : [...current, comment];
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

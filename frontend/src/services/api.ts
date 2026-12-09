/**
 * Typed fetch client for the TaskFlow API (see API_CONTRACT.md).
 *
 * - Attaches `Authorization: Bearer <access_token>` from the auth store bridge.
 * - On 401 it refreshes the pair once via `POST /api/auth/refresh` (the contract
 *   rotates both tokens), retries the original request, and logs out on failure.
 */
import type {
  ActivityLog,
  AnalyticsOverview,
  AnalyticsProjectsResponse,
  AnalyticsTasks,
  AnalyticsTeam,
  AppNotification,
  Attachment,
  AuthSession,
  Comment,
  ForgotPasswordResponse,
  NotificationListFilters,
  NotificationList,
  Paginated,
  Project,
  ProjectCreateInput,
  ProjectListFilters,
  ProjectUpdateInput,
  Role,
  Tag,
  Task,
  TaskCreateInput,
  TaskListFilters,
  TaskMoveInput,
  TaskStatus,
  TaskUpdateInput,
  Team,
  TeamCreateInput,
  TokenPair,
  User,
} from "@/types/api";

// When NEXT_PUBLIC_* is not baked at build time, derive the backend origin
// from the page the user is actually browsing. This makes access via
// localhost, LAN IPs, Tailscale IPs (100.64/10) or MagicDNS names "just
// work": the browser calls <same host>:8000. Override by setting
// NEXT_PUBLIC_API_URL / NEXT_PUBLIC_WS_URL at build time.
function runtimeFallback(): { api: string; ws: string } {
  if (typeof window !== "undefined" && window.location?.hostname) {
    const https = window.location.protocol === "https:";
    const host = window.location.hostname;
    return {
      api: `${https ? "https" : "http"}://${host}:8000`,
      ws: `${https ? "wss" : "ws"}://${host}:8000/ws`,
    };
  }
  return { api: "http://localhost:8000", ws: "ws://localhost:8000/ws" };
}

export const API_URL = (
  process.env.NEXT_PUBLIC_API_URL || runtimeFallback().api
).replace(/\/+$/, "");

export const WS_URL = process.env.NEXT_PUBLIC_WS_URL || runtimeFallback().ws;

export class ApiError extends Error {
  readonly status: number;
  readonly detail: unknown;

  constructor(status: number, detail: unknown, message?: string) {
    super(message ?? describeDetail(detail, status));
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

function describeDetail(detail: unknown, status: number): string {
  if (typeof detail === "string" && detail) return detail;
  if (Array.isArray(detail)) {
    const first = detail[0] as { msg?: string } | undefined;
    if (first?.msg) return first.msg;
  }
  if (status === 401) return "You need to sign in to do that.";
  if (status === 403) return "You do not have permission to do that.";
  if (status === 404) return "We could not find what you were looking for.";
  if (status === 409) return "That conflicts with existing data.";
  if (status === 413) return "The file is too large.";
  if (status === 415) return "That file type is not supported.";
  if (status === 429) return "Too many requests — please slow down.";
  if (status >= 500) return "The server ran into a problem. Try again shortly.";
  return `Request failed (${status}).`;
}

export interface ApiAuthBridge {
  getAccessToken: () => string | null;
  getRefreshToken: () => string | null;
  rotateTokens: (tokens: TokenPair) => void;
  onUnauthorized: () => void;
}

let bridge: ApiAuthBridge = {
  getAccessToken: () => null,
  getRefreshToken: () => null,
  rotateTokens: () => {},
  onUnauthorized: () => {},
};

/** Wired up by the auth store; keeps this module free of store imports. */
export function configureApiAuth(partial: Partial<ApiAuthBridge>): void {
  bridge = { ...bridge, ...partial };
}

export function getApiUrl(): string {
  return API_URL;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  formData?: FormData;
  /** Set false for public endpoints so no Authorization header is sent. */
  auth?: boolean;
  /** Return the raw binary body instead of parsing JSON. */
  raw?: boolean;
  signal?: AbortSignal;
}

let refreshInFlight: Promise<boolean> | null = null;
/** Bumped whenever the session is cleared or replaced (see invalidateRefresh). */
let sessionEpoch = 0;

/**
 * Invalidate any in-flight token refresh (IMPROVEMENT_PLAN 1.7): a refresh
 * that completes after a logout / forced logout must not rotate tokens back
 * into a cleared session.
 */
export function invalidateRefresh(): void {
  sessionEpoch += 1;
  refreshInFlight = null;
}

async function tryRefresh(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  const epoch = sessionEpoch;
  const pending = (async () => {
    const refreshToken = bridge.getRefreshToken();
    if (!refreshToken) return false;
    try {
      const response = await fetch(`${API_URL}/api/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!response.ok) return false;
      const tokens = (await response.json()) as TokenPair;
      // Session cleared/rotated while the refresh was in flight: dropping the
      // new tokens here keeps sign-out authoritative.
      if (epoch !== sessionEpoch) return false;
      bridge.rotateTokens(tokens);
      return true;
    } catch {
      return false;
    }
  })();
  refreshInFlight = pending;
  void pending.finally(() => {
    // Only clear the slot if no newer refresh (or invalidation) took it over.
    if (refreshInFlight === pending) refreshInFlight = null;
  });
  return pending;
}

async function parseResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as unknown as T;
  }
}

export async function request<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { method = "GET", body, formData, auth = true, raw = false, signal } =
    options;

  const buildHeaders = (): Record<string, string> => {
    const headers: Record<string, string> = {};
    if (!formData && body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    const token = auth ? bridge.getAccessToken() : null;
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  };

  const send = () =>
    fetch(`${API_URL}${path}`, {
      method,
      headers: buildHeaders(),
      body: formData ?? (body === undefined ? undefined : JSON.stringify(body)),
      signal,
    });

  let response: Response;
  try {
    response = await send();
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "Network unreachable — is the API server running?");
  }

  if (response.status === 401 && auth && bridge.getRefreshToken()) {
    const refreshed = await tryRefresh();
    if (refreshed) {
      try {
        response = await send();
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError")
          throw error;
        throw new ApiError(0, "Network unreachable — is the API server running?");
      }
    } else {
      bridge.onUnauthorized();
    }
  }

  if (!response.ok) {
    const payload = await parseResponse<{ detail?: unknown } | unknown>(response);
    const detail =
      payload && typeof payload === "object" && "detail" in payload
        ? (payload as { detail: unknown }).detail
        : payload;
    if (response.status === 401 && auth) bridge.onUnauthorized();
    throw new ApiError(response.status, detail);
  }

  return raw ? ((await response.blob()) as T) : parseResponse<T>(response);
}

export function qs(params: Record<string, unknown>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) {
      if (value.length > 0) search.set(key, value.join(","));
    } else {
      search.set(key, String(value));
    }
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

/** Every endpoint of API_CONTRACT.md, typed. */
export const api = {
  auth: {
    register: (input: {
      email: string;
      username: string;
      password: string;
    }) => request<AuthSession>("/api/auth/register", { method: "POST", body: input, auth: false }),

    login: (input: { email: string; password: string }) =>
      request<AuthSession>("/api/auth/login", { method: "POST", body: input, auth: false }),

    logout: (refresh_token: string | null) =>
      request<{ ok: boolean }>("/api/auth/logout", { method: "POST", body: { refresh_token } }),

    refresh: (refresh_token: string) =>
      request<TokenPair>("/api/auth/refresh", { method: "POST", body: { refresh_token }, auth: false }),

    forgotPassword: (email: string) =>
      request<ForgotPasswordResponse>("/api/auth/forgot-password", {
        method: "POST",
        body: { email },
        auth: false,
      }),

    resetPassword: (input: { token: string; password: string }) =>
      request<{ ok: boolean }>("/api/auth/reset-password", {
        method: "POST",
        body: input,
        auth: false,
      }),

    verifyEmail: (token: string) =>
      request<{ ok: boolean; email: string }>(
        `/api/auth/verify-email${qs({ token })}`,
        { auth: false },
      ),

    me: () => request<User>("/api/auth/me"),
  },

  projects: {
    list: (filters: ProjectListFilters = {}) =>
      request<Paginated<Project>>(`/api/projects${qs({ ...filters })}`),

    create: (input: ProjectCreateInput) =>
      request<Project>("/api/projects", { method: "POST", body: input }),

    get: (id: number | string) => request<Project>(`/api/projects/${id}`),

    update: (id: number | string, input: ProjectUpdateInput) =>
      request<Project>(`/api/projects/${id}`, { method: "PUT", body: input }),

    remove: (id: number | string) =>
      request<{ ok: boolean }>(`/api/projects/${id}`, { method: "DELETE" }),

    archive: (id: number | string, archived: boolean) =>
      request<Project>(`/api/projects/${id}/archive`, {
        method: "POST",
        body: { archived },
      }),

    addMember: (id: number | string, input: { email: string; role: Role }) =>
      request<Project>(`/api/projects/${id}/members`, {
        method: "POST",
        body: input,
      }),

    removeMember: (id: number | string, userId: number) =>
      request<{ ok: boolean }>(`/api/projects/${id}/members/${userId}`, {
        method: "DELETE",
      }),

    updateMemberRole: (id: number | string, userId: number, role: Role) =>
      request<Project>(`/api/projects/${id}/members/${userId}`, {
        method: "PATCH",
        body: { role },
      }),

    activity: (id: number | string, params: { page?: number; page_size?: number } = {}) =>
      request<Paginated<ActivityLog>>(
        `/api/projects/${id}/activity${qs(params)}`,
      ),

    tasks: (id: number | string) =>
      request<{ items: Task[] }>(`/api/projects/${id}/tasks`),

    tags: (id: number | string) => request<{ items: Tag[] }>(`/api/projects/${id}/tags`),
  },

  tasks: {
    list: (filters: TaskListFilters = {}) =>
      request<Paginated<Task>>(`/api/tasks${qs({ ...filters })}`),

    create: (input: TaskCreateInput) =>
      request<Task>("/api/tasks", { method: "POST", body: input }),

    get: (id: number | string) => request<Task>(`/api/tasks/${id}`),

    update: (id: number | string, input: TaskUpdateInput) =>
      request<Task>(`/api/tasks/${id}`, { method: "PUT", body: input }),

    remove: (id: number | string) =>
      request<{ ok: boolean }>(`/api/tasks/${id}`, { method: "DELETE" }),

    setStatus: (id: number | string, status: TaskStatus) =>
      request<Task>(`/api/tasks/${id}/status`, { method: "PATCH", body: { status } }),

    assign: (id: number | string, user_id: number | null) =>
      request<Task>(`/api/tasks/${id}/assign`, { method: "PATCH", body: { user_id } }),

    move: (id: number | string, input: TaskMoveInput) =>
      request<Task>(`/api/tasks/${id}/move`, { method: "PATCH", body: input }),
  },

  teams: {
    list: (params: { page?: number; page_size?: number } = {}) =>
      request<Paginated<Team>>(`/api/teams${qs(params)}`),

    create: (input: TeamCreateInput) =>
      request<Team>("/api/teams", { method: "POST", body: input }),

    get: (id: number | string) => request<Team>(`/api/teams/${id}`),

    update: (id: number | string, input: { name: string }) =>
      request<Team>(`/api/teams/${id}`, { method: "PUT", body: input }),

    remove: (id: number | string) =>
      request<{ ok: boolean }>(`/api/teams/${id}`, { method: "DELETE" }),

    addMember: (id: number | string, input: { email: string; role: Role }) =>
      request<Team>(`/api/teams/${id}/members`, { method: "POST", body: input }),

    updateMemberRole: (id: number | string, userId: number, role: Role) =>
      request<Team>(`/api/teams/${id}/members/${userId}`, {
        method: "PATCH",
        body: { role },
      }),

    removeMember: (id: number | string, userId: number) =>
      request<{ ok: boolean }>(`/api/teams/${id}/members/${userId}`, {
        method: "DELETE",
      }),
  },

  comments: {
    list: (taskId: number | string, params: { page?: number; page_size?: number } = {}) =>
      request<Paginated<Comment>>(`/api/tasks/${taskId}/comments${qs(params)}`),

    create: (taskId: number | string, content: string) =>
      request<Comment>(`/api/tasks/${taskId}/comments`, {
        method: "POST",
        body: { content },
      }),

    remove: (id: number | string) =>
      request<{ ok: boolean }>(`/api/comments/${id}`, { method: "DELETE" }),
  },

  notifications: {
    list: (filters: NotificationListFilters = {}) =>
      request<NotificationList>(`/api/notifications${qs({ ...filters })}`),

    markRead: (id: number) =>
      request<AppNotification>(`/api/notifications/${id}/read`, { method: "PATCH" }),

    markAllRead: () =>
      request<{ ok: boolean; updated: number }>("/api/notifications/read-all", {
        method: "PATCH",
      }),

    remove: (id: number) =>
      request<{ ok: boolean }>(`/api/notifications/${id}`, { method: "DELETE" }),
  },

  attachments: {
    list: (taskId: number | string) =>
      request<{ items: Attachment[] }>(`/api/tasks/${taskId}/attachments`),

    upload: (taskId: number | string, file: File) => {
      const form = new FormData();
      form.append("file", file);
      return request<Attachment>(`/api/tasks/${taskId}/attachments`, {
        method: "POST",
        formData: form,
      });
    },

    download: (id: number) =>
      request<Blob>(`/api/attachments/${id}/download`, { method: "GET", raw: true }),

    remove: (id: number) =>
      request<{ ok: boolean }>(`/api/attachments/${id}`, { method: "DELETE" }),
  },

  analytics: {
    overview: () => request<AnalyticsOverview>("/api/analytics/overview"),
    tasks: () => request<AnalyticsTasks>("/api/analytics/tasks"),
    projects: () => request<AnalyticsProjectsResponse>("/api/analytics/projects"),
    team: () => request<AnalyticsTeam>("/api/analytics/team"),
  },
};

/** Fetch a protected binary and trigger a browser download. */
export async function downloadAttachmentFile(attachment: Attachment): Promise<void> {
  const blob = await api.attachments.download(attachment.id);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = attachment.filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Revoke on a later tick: Safari/Firefox read the blob asynchronously and
  // can abort the download if the object URL dies synchronously.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

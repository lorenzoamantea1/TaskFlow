/**
 * Typed fetch client for the TaskFlow API (see API_CONTRACT.md).
 *
 * - Attaches `Authorization: Bearer <access_token>` from the auth store bridge.
 * - On 401 it refreshes the pair once via `POST /api/auth/refresh` (the contract
 *   rotates both tokens), retries the original request, and logs out on failure.
 * - Every request carries an abort budget (IMPROVEMENT_PLAN §5.7): a hung
 *   backend surfaces as the transient network-error shape (ApiError status 0)
 *   instead of leaving queries pending forever.
 */
import type {
  ActivityListFilters,
  ActivityLog,
  AdminOverview,
  AdminUser,
  AdminUserFilters,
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
  ProfileUpdateInput,
  Project,
  ProjectCreateInput,
  ProjectListFilters,
  ProjectUpdateInput,
  Role,
  Subtask,
  SubtaskCreateInput,
  SubtaskUpdateInput,
  Tag,
  Task,
  TaskCreateInput,
  TaskListFilters,
  TaskMoveInput,
  TaskStatus,
  TaskUpdateInput,
  Team,
  TeamCreateInput,
  TeamUpdateInput,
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

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  formData?: FormData;
  /** Set false for public endpoints so no Authorization header is sent. */
  auth?: boolean;
  /** Return the raw binary body instead of parsing JSON. */
  raw?: boolean;
  signal?: AbortSignal;
  /** Per-request abort budget; defaults to REQUEST_TIMEOUT_MS. */
  timeoutMs?: number;
}

/**
 * §5.7: default abort budget for ordinary requests. The token-refresh
 * exchange gets a slightly longer one (REFRESH_TIMEOUT_MS).
 */
export const REQUEST_TIMEOUT_MS = 15_000;
export const REFRESH_TIMEOUT_MS = 20_000;

let refreshInFlight: Promise<RefreshOutcome> | null = null;
/** Bumped whenever the session is cleared or replaced (see invalidateRefresh). */
let sessionEpoch = 0;

/**
 * What a refresh attempt concluded (§5.7):
 * - "refreshed": new tokens were rotated into the session.
 * - "rejected": the refresh token is definitively bad (401/403) or the
 *   session was invalidated mid-flight — the caller may end the session.
 * - "transient": server hiccup (5xx/429), network failure or timeout —
 *   the session must SURVIVE; only authoritative auth rejections clear it.
 */
export type RefreshOutcome = "refreshed" | "rejected" | "transient";

/**
 * Invalidate any in-flight token refresh (IMPROVEMENT_PLAN 1.7): a refresh
 * that completes after a logout / forced logout must not rotate tokens back
 * into a cleared session.
 */
export function invalidateRefresh(): void {
  sessionEpoch += 1;
  refreshInFlight = null;
}

async function tryRefresh(): Promise<RefreshOutcome> {
  if (refreshInFlight) return refreshInFlight;
  const epoch = sessionEpoch;
  const pending = (async (): Promise<RefreshOutcome> => {
    const refreshToken = bridge.getRefreshToken();
    try {
      const response = await fetch(`${API_URL}/api/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // The store's token wins when it has one; after a reload the store
        // is empty and the httpOnly cookie carries the session (pentest
        // #386), so the body is omitted rather than rejected.
        body: refreshToken ? JSON.stringify({ refresh_token: refreshToken }) : undefined,
        credentials: "include",
        // §5.7: the refresh exchange gets its own abort budget too.
        signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
      });
      if (response.ok) {
        const tokens = (await response.json()) as TokenPair;
        // Session cleared/rotated while the refresh was in flight: dropping the
        // new tokens here keeps sign-out authoritative.
        if (epoch !== sessionEpoch) return "rejected";
        bridge.rotateTokens(tokens);
        return "refreshed";
      }
      // §5.7 (IMPROVEMENT_PLAN): only an authoritative auth rejection ends the
      // session. A 5xx from /auth/refresh is a server hiccup, NOT proof the
      // session is bad — report "transient" so the caller keeps it (the same
      // semantics Batch-1 gave bootstrap on status 0).
      if (response.status === 401 || response.status === 403) return "rejected";
      return "transient";
    } catch {
      // Network failure or timeout: transient, session survives.
      return "transient";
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

/**
 * Map a failed fetch to the client's error shapes (§5.7):
 * - the timeout budget fired → the transient network-error shape (status 0),
 *   so Batch-1 semantics hold (transient failures never end the session);
 * - the caller's own signal aborted (e.g. TanStack Query teardown) →
 *   rethrow it untouched so cancellation stays observable;
 * - anything else → the usual "network unreachable" ApiError(0).
 */
function toRequestFailure(
  error: unknown,
  timedOut: boolean,
  callerAborted: boolean,
): Error {
  if (timedOut) {
    return new ApiError(0, "The request timed out — the API server took too long to respond.");
  }
  if (callerAborted) return error as Error;
  return new ApiError(0, "Network unreachable — is the API server running?");
}

export async function request<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const {
    method = "GET",
    body,
    formData,
    auth = true,
    raw = false,
    signal,
    timeoutMs = REQUEST_TIMEOUT_MS,
  } = options;

  // §5.7: every request inherits an abort budget, so a hung backend cannot
  // leave queries pending forever. A caller-provided signal (TanStack Query
  // passes one per query) stays authoritative for cancellations; the two are
  // combined so whichever fires first rejects the fetch.
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const fetchSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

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
      credentials: "include",
      method,
      headers: buildHeaders(),
      body: formData ?? (body === undefined ? undefined : JSON.stringify(body)),
      signal: fetchSignal,
    });

  let response: Response;
  try {
    response = await send();
  } catch (error) {
    throw toRequestFailure(error, timeoutSignal.aborted, Boolean(signal?.aborted));
  }

  // Pentest #386: after a reload the store's refresh token is gone (the
  // httpOnly cookie carries it), so the gate tests the access token — the
  // carriage that actually 401'd — not the in-memory RT. tryRefresh sends
  // a bodyless exchange when no RT is in the store; the cookie fills in.
  if (response.status === 401 && auth && bridge.getAccessToken()) {
    const outcome = await tryRefresh();
    if (outcome === "refreshed") {
      try {
        response = await send();
      } catch (error) {
        throw toRequestFailure(error, timeoutSignal.aborted, Boolean(signal?.aborted));
      }
    } else if (outcome === "rejected") {
      bridge.onUnauthorized();
      // Fall through: the original 401 below becomes the thrown error.
    } else {
      // §5.7 (IMPROVEMENT_PLAN): a 5xx / network failure / timeout from
      // /auth/refresh is NOT an auth failure — the session survives and the
      // request fails with the transient shape (status 0).
      throw new ApiError(
        0,
        "Session refresh failed — the API server hit an error or did not respond in time.",
      );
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

/** Typed client for the API_CONTRACT.md surface the app consumes.
 *  Deliberately not consumed here: `/api/health` (ops probe) and
 *  `/api/tags` (global tag list — the UI uses per-project `/{id}/tags`). */
export const api = {
  /** Platform administration (require_admin on the API side). */
  admin: {
    overview: () => request<AdminOverview>("/api/admin/overview"),

    users: (filters: AdminUserFilters = {}) =>
      request<Paginated<AdminUser>>(`/api/admin/users${qs({ ...filters })}`),

    setAdmin: (id: number | string, is_admin: boolean) =>
      request<AdminUser>(`/api/admin/users/${id}`, { method: "PATCH", body: { is_admin } }),

    unlock: (id: number | string) =>
      request<AdminUser>(`/api/admin/users/${id}/unlock`, { method: "POST" }),

    close: (id: number | string) =>
      request<AdminUser>(`/api/admin/users/${id}/close`, { method: "POST" }),

    reopen: (id: number | string) =>
      request<AdminUser>(`/api/admin/users/${id}/reopen`, { method: "POST" }),

    /** Hard delete: the schema cascades everything the account owns. */
    remove: (id: number | string) =>
      request<{ ok: boolean }>(`/api/admin/users/${id}`, { method: "DELETE" }),

    /** Kick every session now (epoch bump) and mail a fresh reset link. */
    forceReset: (id: number | string) =>
      request<{ ok: boolean }>(`/api/admin/users/${id}/password-reset`, { method: "POST" }),

    resend: (id: number | string) =>
      request<{ ok: boolean }>(`/api/admin/users/${id}/resend-verification`, { method: "POST" }),
  },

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

    /** Self-service change: proves the current password, returns a fresh
     *  token pair (the epoch bump kills every other session). */
    changePassword: (input: { current_password: string; new_password: string }) =>
      request<TokenPair>("/api/auth/change-password", {
        method: "POST",
        body: input,
      }),

    verifyEmail: (token: string) =>
      request<{ ok: boolean; email: string }>(
        `/api/auth/verify-email${qs({ token })}`,
        { auth: false },
      ),

    me: () => request<User>("/api/auth/me"),

    /** Batch 6: edit own profile (username / avatar URL). 409 on username clash. */
    updateProfile: (input: ProfileUpdateInput) =>
      request<User>("/api/auth/me", { method: "PATCH", body: input }),

    /** Batch 6: re-send the verification email. Always 200 (no enumeration). */
    resendVerification: () =>
      request<{ ok: boolean }>("/api/auth/resend-verification", { method: "POST" }),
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

    /** Batch 6: copy a task (title + " (copy)", same column tail). */
    duplicate: (id: number | string) =>
      request<Task>(`/api/tasks/${id}/duplicate`, { method: "POST" }),

    /** Batch 6: per-task checklist items. */
    subtasks: {
      list: (taskId: number | string) =>
        request<{ items: Subtask[] }>(`/api/tasks/${taskId}/subtasks`),

      create: (taskId: number | string, input: SubtaskCreateInput) =>
        request<Subtask>(`/api/tasks/${taskId}/subtasks`, { method: "POST", body: input }),

      update: (taskId: number | string, subtaskId: number | string, input: SubtaskUpdateInput) =>
        request<Subtask>(`/api/tasks/${taskId}/subtasks/${subtaskId}`, {
          method: "PATCH",
          body: input,
        }),

      remove: (taskId: number | string, subtaskId: number | string) =>
        request<{ ok: boolean }>(`/api/tasks/${taskId}/subtasks/${subtaskId}`, {
          method: "DELETE",
        }),
    },
  },

  teams: {
    list: (params: { page?: number; page_size?: number } = {}) =>
      request<Paginated<Team>>(`/api/teams${qs(params)}`),

    create: (input: TeamCreateInput) =>
      request<Team>("/api/teams", { method: "POST", body: input }),

    get: (id: number | string) => request<Team>(`/api/teams/${id}`),

    update: (id: number | string, input: TeamUpdateInput) =>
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

    /** Batch 6: edit own comment (or any comment as project admin+). */
    update: (id: number | string, content: string) =>
      request<Comment>(`/api/comments/${id}`, { method: "PUT", body: { content } }),

    remove: (id: number | string) =>
      request<{ ok: boolean }>(`/api/comments/${id}`, { method: "DELETE" }),
  },

  /** Global activity feed (contract §Activity). */
  activity: {
    list: (filters: ActivityListFilters = {}) =>
      request<{ items: ActivityLog[] }>(`/api/activity${qs({ ...filters })}`),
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

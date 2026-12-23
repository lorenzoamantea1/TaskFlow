import { describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/stores/auth";
import { registerQueryCacheClear } from "@/services/queryCache";
import { mockFetch } from "@/test/fetchMock";

const user = {
  id: 42,
  username: "octo",
  email: "octo@example.test",
  avatar_url: null,
  is_verified: false,
  is_admin: false,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("auth store", () => {
  it("login stores the session and marks the store authenticated", async () => {
    mockFetch("POST", /\/api\/auth\/login/, {
      json: { user, access_token: "a-tok", refresh_token: "r-tok" },
    });
    const returned = await useAuthStore.getState().login("octo@example.test", "hunter2pass");
    const state = useAuthStore.getState();
    expect(returned.id).toBe(42);
    expect(state.user?.username).toBe("octo");
    expect(state.accessToken).toBe("a-tok");
    expect(state.refreshToken).toBe("r-tok");
    expect(state.status).toBe("authenticated");
    expect(state.busy).toBe(false);
  });

  it("failed login records the error message and keeps the store anonymous", async () => {
    useAuthStore.getState().clear();
    mockFetch("POST", /\/api\/auth\/login/, { status: 401, json: { detail: "Invalid credentials" } });
    await expect(useAuthStore.getState().login("octo@example.test", "wrong")).rejects.toThrow(
      "Invalid credentials",
    );
    const state = useAuthStore.getState();
    expect(state.error).toBe("Invalid credentials");
    expect(state.accessToken).toBeNull();
  });

  it("handleUnauthorized clears the session", async () => {
    mockFetch("POST", /\/api\/auth\/login/, {
      json: { user, access_token: "a-tok", refresh_token: "r-tok" },
    });
    await useAuthStore.getState().login("octo@example.test", "hunter2pass");
    useAuthStore.getState().handleUnauthorized();
    const state = useAuthStore.getState();
    expect(state.user).toBeNull();
    expect(state.accessToken).toBeNull();
    expect(state.refreshToken).toBeNull();
  });

  it("logout clears locally even when the API call fails", async () => {
    useAuthStore.getState().setSession({ user, access_token: "a", refresh_token: "r" });
    // no route registered → fetch mock throws network error
    await useAuthStore.getState().logout();
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
  });

  it("bootstrap keeps the persisted session when the backend is unreachable", async () => {
    useAuthStore.getState().setSession({ user, access_token: "a", refresh_token: "r" });
    // /api/auth/me unmocked → fetch mock throws → ApiError status 0 (1.4).
    await useAuthStore.getState().bootstrap();
    const state = useAuthStore.getState();
    expect(state.status).toBe("authenticated");
    expect(state.user?.id).toBe(42);
    expect(state.accessToken).toBe("a");
  });

  it("bootstrap keeps the persisted session on a 5xx from /me", async () => {
    useAuthStore.getState().setSession({ user, access_token: "a", refresh_token: "r" });
    mockFetch("GET", /\/api\/auth\/me/, { status: 503, json: { detail: "restart" } });
    await useAuthStore.getState().bootstrap();
    const state = useAuthStore.getState();
    expect(state.status).toBe("authenticated");
    expect(state.accessToken).toBe("a");
  });

  it("bootstrap clears the session on a 401 from /me when the refresh is rejected too", async () => {
    useAuthStore.getState().setSession({ user, access_token: "a", refresh_token: "r" });
    mockFetch("GET", /\/api\/auth\/me/, { status: 401, json: { detail: "expired" } });
    // The client refreshes once on a 401; only an authoritative rejection
    // (401/403) from /auth/refresh ends the session (IMPROVEMENT_PLAN §5.7).
    mockFetch("POST", /\/api\/auth\/refresh/, { status: 401, json: { detail: "revoked" } });
    await useAuthStore.getState().bootstrap();
    const state = useAuthStore.getState();
    expect(state.status).toBe("anonymous");
    expect(state.accessToken).toBeNull();
  });

  it("bootstrap keeps the session when /me 401s but the refresh endpoint is unreachable", async () => {
    useAuthStore.getState().setSession({ user, access_token: "a", refresh_token: "r" });
    mockFetch("GET", /\/api\/auth\/me/, { status: 401, json: { detail: "expired" } });
    // No /api/auth/refresh route → the one-shot refresh fails as a network
    // error → transient (ApiError status 0), so the persisted session must
    // survive — the same semantics an unreachable backend gets (Batch-1).
    await useAuthStore.getState().bootstrap();
    const state = useAuthStore.getState();
    expect(state.status).toBe("authenticated");
    expect(state.accessToken).toBe("a");
  });

  it("clear() wipes the query cache through the bridge", () => {
    const spy = vi.fn();
    registerQueryCacheClear(spy);
    useAuthStore.getState().clear();
    expect(spy).toHaveBeenCalledOnce();
    registerQueryCacheClear(null);
  });
});

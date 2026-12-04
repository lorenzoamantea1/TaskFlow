import { describe, expect, it } from "vitest";
import { useAuthStore } from "@/stores/auth";
import { mockFetch } from "@/test/fetchMock";

const user = {
  id: 42,
  username: "octo",
  email: "octo@example.test",
  avatar_url: null,
  is_verified: false,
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
});

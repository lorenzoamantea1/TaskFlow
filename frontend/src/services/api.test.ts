import { describe, expect, it } from "vitest";
import { api, ApiError, qs } from "@/services/api";
import { fetchCalls, mockFetch } from "@/test/fetchMock";

describe("qs", () => {
  it("skips empty values and joins arrays with commas", () => {
    const query = qs({ a: 1, b: "", c: null, d: undefined, status: ["todo", "done"] });
    expect(query).toBe("?a=1&status=todo%2Cdone");
  });
});

describe("api client", () => {
  it("parses JSON success payloads", async () => {
    mockFetch("GET", /\/api\/projects/, {
      json: { items: [{ id: 1, name: "Alpha" }], total: 1, page: 1, page_size: 20 },
    });
    const result = await api.projects.list();
    expect(result.total).toBe(1);
    expect(result.items[0].name).toBe("Alpha");
  });

  it("throws ApiError with the server detail on error responses", async () => {
    mockFetch("POST", /\/api\/auth\/login/, { status: 401, json: { detail: "Invalid credentials" } });
    await expect(api.auth.login({ email: "a@b.test", password: "nope" })).rejects.toMatchObject({
      status: 401,
      message: "Invalid credentials",
    });
  });

  it("sends the bearer token once authenticated", async () => {
    const { useAuthStore } = await import("@/stores/auth");
    useAuthStore.getState().setTokens({ access_token: "tok-123", refresh_token: "r-1" });
    mockFetch("GET", /\/api\/auth\/me/, {
      json: { id: 1, username: "u", email: "a@b.test", avatar_url: null, is_verified: true, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" },
    });
    await api.auth.me();
    const call = fetchCalls.find((entry) => entry.url.includes("/api/auth/me"));
    expect(call?.headers.Authorization).toBe("Bearer tok-123");
    useAuthStore.getState().clear();
  });

  it("ApiError message stays human-readable for network failures", () => {
    const error = new ApiError(0, "Network unreachable — is the API server running?");
    expect(error.status).toBe(0);
    expect(error.message).toContain("API server");
  });
});

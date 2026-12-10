import { describe, expect, it } from "vitest";
import { api, ApiError, qs, request } from "@/services/api";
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

  it("retries the original request once after a successful refresh", async () => {
    const { useAuthStore } = await import("@/stores/auth");
    useAuthStore.getState().setTokens({ access_token: "tok-1", refresh_token: "r-1" });
    let taskCalls = 0;
    const installed = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/auth/refresh")) {
        return new Response(
          JSON.stringify({ access_token: "tok-2", refresh_token: "r-2" }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/api/tasks/1")) {
        taskCalls += 1;
        const body =
          taskCalls === 1
            ? JSON.stringify({ detail: "expired" })
            : JSON.stringify({ id: 1, project_id: 3, title: "Wire it" });
        return new Response(body, {
          status: taskCalls === 1 ? 401 : 200,
          headers: { "content-type": "application/json" },
        });
      }
      return installed(input as RequestInfo, init);
    }) as typeof fetch;
    try {
      const task = await api.tasks.get(1);
      expect(task.title).toBe("Wire it");
      expect(taskCalls).toBe(2);
      expect(useAuthStore.getState().accessToken).toBe("tok-2");
    } finally {
      globalThis.fetch = installed;
      useAuthStore.getState().clear();
    }
  });

  it("drops an in-flight refresh when the session is invalidated mid-flight", async () => {
    const { useAuthStore } = await import("@/stores/auth");
    const { invalidateRefresh } = await import("@/services/api");
    useAuthStore.getState().setTokens({ access_token: "tok-1", refresh_token: "r-1" });

    // The refresh endpoint stalls until the test releases the gate.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const installed = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/auth/refresh")) {
        await gate;
        return new Response(
          JSON.stringify({ access_token: "tok-2", refresh_token: "r-2" }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/api/tasks/1")) {
        return new Response(JSON.stringify({ detail: "expired" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        });
      }
      return installed(input as RequestInfo, init);
    }) as typeof fetch;

    try {
      const pending = api.tasks.get(1);
      // Let the 401 path reach the (stalled) refresh before invalidating.
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));
      invalidateRefresh();
      release();
      await expect(pending).rejects.toMatchObject({ status: 401 });
    } finally {
      globalThis.fetch = installed;
    }

    // The completed refresh must NOT rotate tokens back into the dead session
    // (IMPROVEMENT_PLAN 1.7): onUnauthorized already cleared it.
    const state = useAuthStore.getState();
    expect(state.accessToken).toBeNull();
    expect(state.refreshToken).toBeNull();
    expect(state.status).toBe("anonymous");
  });
});

/**
 * §5.7: request timeouts + refresh honesty. The fetch stub below hangs until
 * the request's abort signal fires — exactly what a hung backend does — so
 * the client's own timeout budget is what resolves the promise.
 */
describe("api client timeouts & refresh semantics", () => {
  /** Fetch that never settles except through an abort on init.signal. */
  function installHangingFetch(): () => void {
    const installed = globalThis.fetch;
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(init.signal?.reason ?? new DOMException("Aborted", "AbortError"));
        });
      });
    }) as typeof fetch;
    return () => {
      globalThis.fetch = installed;
    };
  }

  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("passes an abort signal to fetch and times a hung request out as ApiError(0)", async () => {
    const installed = globalThis.fetch;
    let seenSignal: AbortSignal | undefined;
    globalThis.fetch = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      seenSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(init.signal?.reason ?? new DOMException("Aborted", "AbortError"));
        });
      });
    }) as typeof fetch;
    try {
      const pending = request("/api/projects", { timeoutMs: 25 });
      await tick();
      // The budget has not fired yet — the request is still genuinely pending.
      expect(seenSignal?.aborted).toBe(false);
      await expect(pending).rejects.toMatchObject({
        name: "ApiError",
        status: 0,
        message: /timed out/i,
      });
    } finally {
      globalThis.fetch = installed;
    }
  });

  it("rethrows a caller-initiated abort untouched so query cancellation stays observable", async () => {
    const restore = installHangingFetch();
    try {
      const controller = new AbortController();
      const pending = request("/api/projects", {
        signal: controller.signal,
        timeoutMs: 5_000,
      });
      await tick();
      controller.abort();
      await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    } finally {
      restore();
    }
  });

  it("keeps the session when /auth/refresh fails with a 5xx (§5.7)", async () => {
    const { useAuthStore } = await import("@/stores/auth");
    useAuthStore.getState().setTokens({ access_token: "tok-1", refresh_token: "r-1" });
    const installed = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/auth/refresh")) {
        return new Response(JSON.stringify({ detail: "boom" }), {
          status: 500,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/api/tasks/1")) {
        return new Response(JSON.stringify({ detail: "expired" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        });
      }
      return installed(input as RequestInfo, init);
    }) as typeof fetch;
    try {
      // The 5xx from the refresh endpoint is a server hiccup, NOT an auth
      // failure: the request fails transiently (status 0) and the session
      // survives — same semantics Batch-1 gave bootstrap.
      await expect(api.tasks.get(1)).rejects.toMatchObject({
        name: "ApiError",
        status: 0,
      });
      const state = useAuthStore.getState();
      expect(state.accessToken).toBe("tok-1");
      expect(state.refreshToken).toBe("r-1");
      expect(state.status).toBe("authenticated");
    } finally {
      globalThis.fetch = installed;
      useAuthStore.getState().clear();
    }
  });

  it("clears the session when /auth/refresh rejects with a 401", async () => {
    const { useAuthStore } = await import("@/stores/auth");
    useAuthStore.getState().setTokens({ access_token: "tok-1", refresh_token: "r-1" });
    const installed = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/auth/refresh")) {
        return new Response(JSON.stringify({ detail: "revoked" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/api/tasks/1")) {
        return new Response(JSON.stringify({ detail: "expired" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        });
      }
      return installed(input as RequestInfo, init);
    }) as typeof fetch;
    try {
      await expect(api.tasks.get(1)).rejects.toMatchObject({
        name: "ApiError",
        status: 401,
      });
      const state = useAuthStore.getState();
      expect(state.accessToken).toBeNull();
      expect(state.refreshToken).toBeNull();
      expect(state.status).toBe("anonymous");
    } finally {
      globalThis.fetch = installed;
    }
  });
});

import { describe, expect, it } from "vitest";
import { createTestQueryClient, wrapperFor } from "@/test/utils";
import { act, renderHook, waitFor } from "@testing-library/react";
import { queryKeys } from "@/services/queryKeys";
import {
  useArchiveProject,
  useCreateProject,
  useDeleteProject,
  useProjectNames,
  useProject,
  useProjects,
  useUpdateProject,
} from "@/hooks/useProjects";
import { useToastStore } from "@/stores/toast";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import type { Project } from "@/types/api";

function projectFixture(overrides: Partial<Project> = {}): Project {
  return {
    id: 3,
    name: "Apollo",
    description: null,
    owner_id: 1,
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

describe("useProjects", () => {
  it("lists projects from the envelope", async () => {
    mockFetch("GET", /\/api\/projects(\?|$)/, {
      json: { items: [projectFixture()], total: 1, page: 1, page_size: 50, pages: 1 },
    });
    const client = createTestQueryClient();
    const { result } = renderHook(() => useProjects(), {
      wrapper: wrapperFor(client),
    });

    await waitFor(() => expect(result.current.data?.items).toHaveLength(1));
    expect(result.current.data?.items[0].name).toBe("Apollo");
  });

  it("useProjectNames builds an id → name map", async () => {
    mockFetch("GET", /\/api\/projects(\?|$)/, {
      json: {
        items: [
          projectFixture({ id: 1, name: "Apollo" }),
          projectFixture({ id: 2, name: "Booster" }),
        ],
        total: 2,
        page: 1,
        page_size: 100,
        pages: 1,
      },
    });
    const client = createTestQueryClient();
    const { result } = renderHook(() => useProjectNames(), {
      wrapper: wrapperFor(client),
    });

    await waitFor(() => expect(result.current.size).toBe(2));
    expect(result.current.get(1)).toBe("Apollo");
    expect(result.current.get(2)).toBe("Booster");
  });

  it("useProject stays disabled for a null id", async () => {
    mockFetch("GET", /\/api\/projects\/\d+$/, { json: projectFixture() });
    const client = createTestQueryClient();
    const { result } = renderHook(() => useProject(null), {
      wrapper: wrapperFor(client),
    });

    // Give any stray fetch a chance to land, then assert none was made.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(result.current.fetchStatus).toBe("idle");
    expect(fetchCalls.find((call) => call.url.includes("/api/projects/"))).toBeUndefined();
  });

  it("useUpdateProject writes the cache and toasts", async () => {
    mockFetch("PUT", /\/api\/projects\/3$/, {
      json: projectFixture({ name: "Apollo II" }),
    });
    mockFetch("GET", /\/api\/projects(\?|$)/, {
      json: { items: [], total: 0, page: 1, page_size: 50, pages: 1 },
    });
    useToastStore.getState().clear();
    const client = createTestQueryClient();
    const { result } = renderHook(() => useUpdateProject(3), {
      wrapper: wrapperFor(client),
    });

    await act(async () => {
      result.current.mutate({ name: "Apollo II" });
    });

    await waitFor(() => {
      expect(client.getQueryData(queryKeys.project(3))).toMatchObject({
        name: "Apollo II",
      });
    });
    expect(
      useToastStore.getState().toasts.map((t) => t.title),
    ).toContain("Project updated");
  });

  it("useArchiveProject toasts differently for archive vs restore", async () => {
    mockFetch("POST", /\/api\/projects\/3\/archive$/, {
      json: projectFixture({ status: "archived" }),
    });
    useToastStore.getState().clear();
    const client = createTestQueryClient();
    const { result } = renderHook(() => useArchiveProject(3), {
      wrapper: wrapperFor(client),
    });

    await act(async () => {
      result.current.mutate(true);
    });
    await waitFor(() =>
      expect(
        useToastStore.getState().toasts.map((t) => t.title),
      ).toContain("Project archived"),
    );

    mockFetch("POST", /\/api\/projects\/3\/archive$/, {
      json: projectFixture({ status: "active" }),
    });
    useToastStore.getState().clear();
    await act(async () => {
      result.current.mutate(false);
    });
    await waitFor(() =>
      expect(
        useToastStore.getState().toasts.map((t) => t.title),
      ).toContain("Project restored"),
    );
  });

  it("useDeleteProject drops the detail cache and toasts", async () => {
    mockFetch("GET", /\/api\/projects\/3$/, { json: projectFixture() });
    mockFetch("DELETE", /\/api\/projects\/3$/, { json: { ok: true } });
    mockFetch("GET", /\/api\/projects(\?|$)/, {
      json: { items: [], total: 0, page: 1, page_size: 50, pages: 1 },
    });
    useToastStore.getState().clear();
    const client = createTestQueryClient();

    const detail = renderHook(() => useProject(3), { wrapper: wrapperFor(client) });
    await waitFor(() => expect(detail.result.current.data).toBeDefined());

    const { result } = renderHook(() => useDeleteProject(3), {
      wrapper: wrapperFor(client),
    });
    await act(async () => {
      result.current.mutate();
    });

    await waitFor(() =>
      expect(
        useToastStore.getState().toasts.map((t) => t.title),
      ).toContain("Project deleted"),
    );
    expect(client.getQueryData(queryKeys.project(3))).toBeUndefined();
  });

  it("useCreateProject surfaces API errors as toasts", async () => {
    mockFetch("POST", /\/api\/projects$/, {
      status: 422,
      json: { detail: "A project with this name already exists." },
    });
    useToastStore.getState().clear();
    const client = createTestQueryClient();
    const { result } = renderHook(() => useCreateProject(), {
      wrapper: wrapperFor(client),
    });

    await act(async () => {
      result.current.mutate({ name: "Apollo" });
    });

    await waitFor(() => {
      const toasts = useToastStore.getState().toasts;
      expect(toasts.map((t) => t.title)).toContain("Could not create project");
      expect(toasts.some((t) => /already exists/.test(t.description ?? ""))).toBe(true);
    });
  });
});
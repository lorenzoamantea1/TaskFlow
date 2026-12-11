import { describe, expect, it } from "vitest";
import { createTestQueryClient, wrapperFor } from "@/test/utils";
import { act, renderHook, waitFor } from "@testing-library/react";
import { queryKeys } from "@/services/queryKeys";
import {
  useCreateSubtask,
  useDeleteSubtask,
  useSubtasks,
  useUpdateSubtask,
} from "@/hooks/useSubtasks";
import { useToastStore } from "@/stores/toast";
import { mockFetch } from "@/test/fetchMock";
import type { Subtask } from "@/types/api";

function subtaskFixture(overrides: Partial<Subtask> = {}): Subtask {
  return {
    id: 1,
    task_id: 4,
    title: "Write the migration",
    done: false,
    position: 1000,
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function seededClient(items: Subtask[]) {
  const client = createTestQueryClient();
  // Seed the cache so mutation cache-shape logic runs against a known list.
  client.setQueryData(queryKeys.subtasks(4), items);
  return client;
}

describe("useSubtasks", () => {
  it("unwraps the items envelope", async () => {
    mockFetch("GET", /\/api\/tasks\/4\/subtasks$/, {
      json: { items: [subtaskFixture()] },
    });
    const client = createTestQueryClient();
    const { result } = renderHook(() => useSubtasks(4), {
      wrapper: wrapperFor(client),
    });

    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(result.current.data?.[0].title).toBe("Write the migration");
  });

  it("create appends to the cached list", async () => {
    mockFetch("POST", /\/api\/tasks\/4\/subtasks$/, {
      json: subtaskFixture({ id: 2, title: "Second", position: 2000 }),
    });
    const client = seededClient([subtaskFixture()]);
    const { result } = renderHook(() => useCreateSubtask(4), {
      wrapper: wrapperFor(client),
    });

    await act(async () => {
      result.current.mutate("Second");
    });

    await waitFor(() => {
      expect(client.getQueryData<Subtask[]>(queryKeys.subtasks(4))).toHaveLength(2);
    });
    expect(client.getQueryData<Subtask[]>(queryKeys.subtasks(4))?.[1].title).toBe("Second");
  });

  it("create does not duplicate an id already cached", async () => {
    mockFetch("POST", /\/api\/tasks\/4\/subtasks$/, {
      json: subtaskFixture({ id: 1, title: "Write the migration" }),
    });
    const client = seededClient([subtaskFixture()]);
    const { result } = renderHook(() => useCreateSubtask(4), {
      wrapper: wrapperFor(client),
    });

    await act(async () => {
      result.current.mutate("Write the migration");
    });

    await waitFor(() =>
      expect(client.getQueryData<Subtask[]>(queryKeys.subtasks(4))).toHaveLength(1),
    );
  });

  it("update replaces the matching row in place", async () => {
    mockFetch("PATCH", /\/api\/tasks\/4\/subtasks\/1$/, {
      json: subtaskFixture({ id: 1, title: "Renamed", done: true }),
    });
    const client = seededClient([
      subtaskFixture({ id: 1 }),
      subtaskFixture({ id: 2, title: "Keeper", position: 2000 }),
    ]);
    const { result } = renderHook(() => useUpdateSubtask(4), {
      wrapper: wrapperFor(client),
    });

    await act(async () => {
      result.current.mutate({ subtaskId: 1, done: true });
    });

    await waitFor(() => {
      const cached = client.getQueryData<Subtask[]>(queryKeys.subtasks(4));
      expect(cached?.[0]).toMatchObject({ title: "Renamed", done: true });
      expect(cached?.[1].title).toBe("Keeper");
    });
  });

  it("delete filters the row out", async () => {
    mockFetch("DELETE", /\/api\/tasks\/4\/subtasks\/1$/, { json: { ok: true } });
    const client = seededClient([
      subtaskFixture({ id: 1 }),
      subtaskFixture({ id: 2, title: "Keeper", position: 2000 }),
    ]);
    const { result } = renderHook(() => useDeleteSubtask(4), {
      wrapper: wrapperFor(client),
    });

    await act(async () => {
      result.current.mutate(1);
    });

    await waitFor(() => {
      expect(client.getQueryData<Subtask[]>(queryKeys.subtasks(4))).toHaveLength(1);
    });
    expect(client.getQueryData<Subtask[]>(queryKeys.subtasks(4))?.[0].id).toBe(2);
  });

  it("surfaces mutation errors as toasts", async () => {
    mockFetch("DELETE", /\/api\/tasks\/4\/subtasks\/1$/, {
      status: 403,
      json: { detail: "Not allowed." },
    });
    useToastStore.getState().clear();
    const client = seededClient([subtaskFixture()]);
    const { result } = renderHook(() => useDeleteSubtask(4), {
      wrapper: wrapperFor(client),
    });

    await act(async () => {
      result.current.mutate(1);
    });

    await waitFor(() =>
      expect(
        useToastStore.getState().toasts.map((t) => t.title),
      ).toContain("Could not delete subtask"),
    );
    // The row stays when the delete failed.
    expect(client.getQueryData<Subtask[]>(queryKeys.subtasks(4))).toHaveLength(1);
  });
});
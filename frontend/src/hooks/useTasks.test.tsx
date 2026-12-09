import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { queryKeys } from "@/services/queryKeys";
import { useMoveTask } from "@/hooks/useTasks";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import type { Task } from "@/types/api";

function makeTask(over: Partial<Task>): Task {
  return {
    id: 0,
    project_id: 7,
    title: "t",
    description: null,
    status: "todo",
    priority: "medium",
    due_date: null,
    assigned_user_id: null,
    assignee: null,
    tags: [],
    position: 1000,
    comment_count: 0,
    attachment_count: 0,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...over,
  } as Task;
}

const ALPHA = makeTask({ id: 11, title: "Alpha", position: 1000 });
const BETA = makeTask({ id: 12, title: "Beta", position: 2000 });

const VARS = {
  projectId: 7,
  // Drag Alpha (todo) into the empty in_progress column: no neighbours.
  target: {
    taskId: 11,
    status: "in_progress" as const,
    beforeId: null,
    afterId: null,
  },
};

function freshClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

function wrapperFor(client: QueryClient) {
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return Wrapper;
}

describe("useMoveTask", () => {
  it("PATCHes the DRAGGED task, not the neighbour (regression: double planning)", async () => {
    mockFetch("PATCH", /\/api\/tasks\/\d+\/move/, {
      json: { ...ALPHA, status: "in_progress", position: 1000 },
    });
    const client = freshClient();
    client.setQueryData<Task[]>(queryKeys.projectTasks(7), [ALPHA, BETA]);
    const { result } = renderHook(() => useMoveTask(), { wrapper: wrapperFor(client) });

    act(() => {
      result.current.mutate(VARS);
    });
    await waitFor(() => expect(result.current.isPending).toBe(false));
    if (result.current.error) throw result.current.error;

    const moves = fetchCalls.filter((c) => c.method === "PATCH");
    expect(moves).toHaveLength(1);
    expect(moves[0].url).toMatch(/\/api\/tasks\/11\/move$/);
    expect(JSON.parse(String(moves[0].body))).toEqual({ status: "in_progress", position: 1000 });

    const cached = client.getQueryData<Task[]>(queryKeys.projectTasks(7));
    expect(cached?.find((t) => t.id === 11)?.status).toBe("in_progress");
    expect(cached?.find((t) => t.id === 12)?.status).toBe("todo");
  });

  it("single-card column still moves (regression: 'Nothing to move' after optimistic rewrite)", async () => {
    mockFetch("PATCH", /\/api\/tasks\/\d+\/move/, {
      json: { ...ALPHA, status: "in_progress", position: 1000 },
    });
    const client = freshClient();
    client.setQueryData<Task[]>(queryKeys.projectTasks(7), [ALPHA]);
    const { result } = renderHook(() => useMoveTask(), { wrapper: wrapperFor(client) });

    act(() => {
      result.current.mutate(VARS);
    });
    await waitFor(() => expect(result.current.isPending).toBe(false));

    expect(result.current.isError).toBe(false);
    const moves = fetchCalls.filter((c) => c.method === "PATCH");
    expect(moves).toHaveLength(1);
    expect(moves[0].url).toMatch(/\/api\/tasks\/11\/move$/);
  });
});

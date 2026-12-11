import { createTestQueryClient, wrapperFor } from "@/test/utils";
import { QueryClient } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useComments } from "@/hooks/useTaskDetail";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import type { Comment } from "@/types/api";

const COMMENT_PAGE_SIZE = 100;

function commentFixture(id: number): Comment {
  return {
    id,
    task_id: 42,
    user_id: 7,
    author: { id: 7, username: "carol", avatar_url: null },
    content: `Comment ${id}`,
    created_at: "2026-01-01T00:00:00Z",
    edited_at: null,
  };
}

function envelope(items: Comment[], total: number, page: number) {
  return { items, total, page, page_size: COMMENT_PAGE_SIZE };
}


/** Mount useComments, wait for the (possibly two-fetch) query to settle,
 *  and return the hook's result ref. */
async function loadComments(client: QueryClient, taskId: number | null = 42) {
  const hook = renderHook(() => useComments(taskId), { wrapper: wrapperFor(client) });
  await waitFor(() => {
    if (hook.result.current.isError) throw hook.result.current.error;
    expect(hook.result.current.isSuccess).toBe(true);
  });
  return hook.result;
}

function commentCalls() {
  return fetchCalls.filter((call) => call.url.includes("/comments"));
}

describe("useComments last-page pagination (IMPROVEMENT_PLAN 4.8)", () => {
  it("returns an empty list in ONE fetch when total is 0", async () => {
    mockFetch("GET", /\/api\/tasks\/42\/comments/, { json: envelope([], 0, 1) });
    const client = createTestQueryClient();
    const result = await loadComments(client);

    expect(result.current.data).toEqual({ items: [], total: 0 });
    expect(commentCalls()).toHaveLength(1);
  });

  it("does not over-fetch when every comment fits the first page (total ≤ 100)", async () => {
    const items = Array.from({ length: 87 }, (_, index) => commentFixture(index + 1));
    mockFetch("GET", /\/api\/tasks\/42\/comments/, { json: envelope(items, 87, 1) });
    const client = createTestQueryClient();
    const result = await loadComments(client);

    expect(result.current.data?.items.map((comment) => comment.id)).toEqual(
      items.map((comment) => comment.id),
    );
    expect(result.current.data?.total).toBe(87);
    expect(commentCalls()).toHaveLength(1);
  });

  it("treats total == page_size as one page (boundary: no second fetch)", async () => {
    const items = Array.from({ length: COMMENT_PAGE_SIZE }, (_, index) =>
      commentFixture(index + 1),
    );
    mockFetch("GET", /\/api\/tasks\/42\/comments/, { json: envelope(items, 100, 1) });
    const client = createTestQueryClient();
    const result = await loadComments(client);

    expect(result.current.data?.items).toHaveLength(COMMENT_PAGE_SIZE);
    expect(result.current.data?.total).toBe(100);
    expect(commentCalls()).toHaveLength(1);
  });

  it("fetches the LAST page ceil(total/page_size) when total exceeds one page", async () => {
    const firstPage = Array.from({ length: 100 }, (_, index) => commentFixture(index + 1));
    const lastPage = [
      commentFixture(201),
      commentFixture(202),
      commentFixture(203),
      commentFixture(250),
    ];
    mockFetch("GET", /\/api\/tasks\/42\/comments\?page=1/, {
      json: envelope(firstPage, 250, 1),
    });
    mockFetch("GET", /page=3/, { json: envelope(lastPage, 250, 3) });

    const client = createTestQueryClient();
    const result = await loadComments(client);

    const calls = commentCalls();
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toMatch(/page=1&page_size=100/);
    // ceil(250 / 100) = 3 — the NEWEST page, not the oldest one.
    expect(calls[1].url).toMatch(/page=3&page_size=100/);
    // Oldest→newest within the last page: the composer stays at the bottom.
    expect(result.current.data?.items.map((comment) => comment.id)).toEqual([201, 202, 203, 250]);
    // audit-6 F3: the header count shows the SERVER total (250), not the page
    // length (4) — the section header must agree with the board chip.
    expect(result.current.data?.total).toBe(250);
  });

  it("computes page 2 for a just-over-cap total (101 comments)", async () => {
    const firstPage = Array.from({ length: 100 }, (_, index) => commentFixture(index + 1));
    const lastPage = [commentFixture(101)];
    mockFetch("GET", /\/api\/tasks\/42\/comments\?page=1/, {
      json: envelope(firstPage, 101, 1),
    });
    mockFetch("GET", /page=2/, { json: envelope(lastPage, 101, 2) });

    const client = createTestQueryClient();
    const result = await loadComments(client);

    const calls = commentCalls();
    expect(calls).toHaveLength(2);
    expect(calls[1].url).toMatch(/page=2&page_size=100/);
    expect(result.current.data?.items.map((comment) => comment.id)).toEqual([101]);
    expect(result.current.data?.total).toBe(101);
  });

  it("stays disabled without a task id (no fetch at all)", () => {
    const client = createTestQueryClient();
    const { result } = renderHook(() => useComments(null), { wrapper: wrapperFor(client) });

    // A disabled query never leaves "idle" — no request is ever made.
    expect(result.current.fetchStatus).toBe("idle");
    expect(commentCalls()).toHaveLength(0);
  });
});
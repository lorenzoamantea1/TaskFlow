import { describe, expect, it } from "vitest";
import { createTestQueryClient, wrapperFor } from "@/test/utils";
import { act, renderHook, waitFor } from "@testing-library/react";
import { queryKeys } from "@/services/queryKeys";
import {
  useMarkAllNotificationsRead,
  useNotifications,
  useUnreadNotificationCount,
} from "@/hooks/useNotifications";
import { useToastStore } from "@/stores/toast";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import type { NotificationList } from "@/types/api";

function listFixture(overrides: Partial<NotificationList> = {}): NotificationList {
  return {
    items: [],
    total: 0,
    page: 1,
    page_size: 50,
    unread_count: 0,
    ...overrides,
  };
}

describe("useNotifications", () => {
  it("lists notifications from the envelope", async () => {
    mockFetch("GET", /\/api\/notifications(\?|$)/, {
      json: listFixture({ unread_count: 4 }),
    });
    const client = createTestQueryClient();
    const { result } = renderHook(() => useNotifications(), {
      wrapper: wrapperFor(client),
    });

    await waitFor(() => expect(result.current.data?.unread_count).toBe(4));
  });

  it("unread count reads unread_count with an unread-only, 1-item request", async () => {
    mockFetch("GET", /\/api\/notifications(\?|$)/, {
      json: listFixture({ unread_count: 7 }),
    });
    const client = createTestQueryClient();
    const { result } = renderHook(() => useUnreadNotificationCount(), {
      wrapper: wrapperFor(client),
    });

    await waitFor(() => expect(result.current.data).toBe(7));

    const call = fetchCalls.find((c) => c.url.includes("/api/notifications"));
    expect(call?.url).toMatch(/unread_only=true/);
    expect(call?.url).toMatch(/page_size=1/);
  });

  it("mark-all-read toasts the updated count", async () => {
    mockFetch("PATCH", /\/api\/notifications\/read-all$/, {
      json: { ok: true, updated: 3 },
    });
    mockFetch("GET", /\/api\/notifications(\?|$)/, { json: listFixture() });
    useToastStore.getState().clear();
    const client = createTestQueryClient();
    const { result } = renderHook(() => useMarkAllNotificationsRead(), {
      wrapper: wrapperFor(client),
    });

    await act(async () => {
      result.current.mutate();
    });

    await waitFor(() =>
      expect(
        useToastStore.getState().toasts.map((t) => t.title),
      ).toContain("3 notification(s) marked as read"),
    );
  });
});
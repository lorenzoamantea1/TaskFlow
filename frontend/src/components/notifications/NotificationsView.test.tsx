import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NotificationsView } from "@/components/notifications/NotificationsView";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import type { AppNotification } from "@/types/api";

const { routerPushMock } = vi.hoisted(() => ({ routerPushMock: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPushMock, replace: vi.fn(), back: vi.fn() }),
}));

function notification(
  overrides: Partial<AppNotification> & Pick<AppNotification, "id" | "type" | "title">,
): AppNotification {
  return {
    message: "something happened",
    link: null,
    is_read: true,
    created_at: "2026-12-01T10:00:00Z",
    ...overrides,
  };
}

function renderView() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationsView />
    </QueryClientProvider>,
  );
}

/** GET calls to /api/notifications, decoded. */
function notificationGetUrls(): string[] {
  return fetchCalls
    .filter((entry) => entry.method === "GET" && entry.url.includes("/api/notifications"))
    .map((entry) => decodeURIComponent(entry.url));
}

beforeEach(() => {
  routerPushMock.mockClear();
});

describe("NotificationsView open/marks-read consistency (Batch 6 §3)", () => {
  it("the Open button marks the notification read before navigating", async () => {
    mockFetch("GET", /\/api\/notifications/, {
      json: {
        items: [
          notification({
            id: 1,
            type: "assignment",
            title: "Assigned: Fix login",
            is_read: false,
            link: "/projects/1/tasks/2",
          }),
        ],
        total: 1,
        unread_count: 1,
      },
    });
    mockFetch("PATCH", /\/api\/notifications\/1\/read/, {
      json: notification({
        id: 1,
        type: "assignment",
        title: "Assigned: Fix login",
        is_read: true,
        link: "/projects/1/tasks/2",
      }),
    });

    renderView();

    await waitFor(() =>
      expect(screen.getByText("Assigned: Fix login")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Open" }));

    await waitFor(() =>
      expect(
        fetchCalls.some(
          (entry) =>
            entry.method === "PATCH" && /\/api\/notifications\/1\/read/.test(entry.url),
        ),
      ).toBe(true),
    );
    expect(routerPushMock).toHaveBeenCalledWith("/projects/1/tasks/2");
  });

  it("the row click also marks read and navigates (same handler)", async () => {
    mockFetch("GET", /\/api\/notifications/, {
      json: {
        items: [
          notification({
            id: 7,
            type: "comment",
            title: "New comment on #1",
            is_read: false,
            link: "/projects/1/tasks/1",
          }),
        ],
        total: 1,
        unread_count: 1,
      },
    });
    mockFetch("PATCH", /\/api\/notifications\/7\/read/, {
      json: notification({ id: 7, type: "comment", title: "New comment on #1", is_read: true }),
    });

    renderView();

    await waitFor(() =>
      expect(screen.getByText("New comment on #1")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByText("New comment on #1"));

    await waitFor(() =>
      expect(
        fetchCalls.some(
          (entry) =>
            entry.method === "PATCH" && /\/api\/notifications\/7\/read/.test(entry.url),
        ),
      ).toBe(true),
    );
    expect(routerPushMock).toHaveBeenCalledWith("/projects/1/tasks/1");
  });

  it("Mark read works without navigating", async () => {
    mockFetch("GET", /\/api\/notifications/, {
      json: {
        items: [notification({ id: 3, type: "mention", title: "Mentioned you", is_read: false })],
        total: 1,
        unread_count: 1,
      },
    });
    mockFetch("PATCH", /\/api\/notifications\/3\/read/, {
      json: notification({ id: 3, type: "mention", title: "Mentioned you", is_read: true }),
    });

    renderView();

    await waitFor(() => expect(screen.getByText("Mentioned you")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Mark read" }));

    await waitFor(() =>
      expect(
        fetchCalls.some(
          (entry) =>
            entry.method === "PATCH" && /\/api\/notifications\/3\/read/.test(entry.url),
        ),
      ).toBe(true),
    );
    expect(routerPushMock).not.toHaveBeenCalled();
  });
});

describe("NotificationsView server-side type filter (Batch 6 §3)", () => {
  it("sends the selected type to the server (csv param) alongside unread_only", async () => {
    mockFetch("GET", /\/api\/notifications/, {
      json: {
        items: [
          notification({ id: 1, type: "comment", title: "New comment on #1" }),
          notification({ id: 2, type: "assignment", title: "Assigned: Fix login" }),
        ],
        total: 2,
        unread_count: 0,
      },
    });

    renderView();

    await waitFor(() => expect(notificationGetUrls().length).toBeGreaterThan(0));
    // Default tab is "unread": the first call carries unread_only=true.
    expect(notificationGetUrls()[0]).toContain("unread_only=true");
    expect(notificationGetUrls()[0]).not.toContain("type=");

    fireEvent.click(screen.getByRole("button", { name: "Comment" }));

    await waitFor(() => {
      const urls = notificationGetUrls();
      expect(urls.some((url) => url.includes("type=comment") && url.includes("unread_only=true"))).toBe(true);
    });
  });

  it("the All chip clears the type filter", async () => {
    mockFetch("GET", /\/api\/notifications/, {
      json: {
        items: [notification({ id: 1, type: "comment", title: "New comment on #1" })],
        total: 1,
        unread_count: 0,
      },
    });

    renderView();

    await waitFor(() => expect(notificationGetUrls().length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    await waitFor(() =>
      expect(notificationGetUrls().some((url) => url.includes("type=comment"))).toBe(true),
    );

    fireEvent.click(screen.getByRole("button", { name: "All" }));
    await waitFor(() => {
      const urls = notificationGetUrls();
      const last = urls[urls.length - 1];
      expect(last).not.toContain("type=");
    });
  });

  it("queries the server per selected type (csv param)", async () => {
    mockFetch("GET", /\/api\/notifications/, {
      json: {
        items: [notification({ id: 1, type: "comment", title: "New comment on #1" })],
        total: 1,
        unread_count: 0,
      },
    });

    renderView();

    await waitFor(() => expect(notificationGetUrls().length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole("button", { name: "Deadline" }));

    await waitFor(() =>
      expect(notificationGetUrls().some((url) => url.includes("type=deadline"))).toBe(true),
    );

    // Clicking the active chip toggles back to All (no type param).
    fireEvent.click(screen.getByRole("button", { name: "Deadline" }));
    await waitFor(() => {
      const urls = notificationGetUrls();
      expect(urls[urls.length - 1]).not.toContain("type=");
    });
  });
});
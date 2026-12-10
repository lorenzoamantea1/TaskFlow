import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NotificationsView } from "@/components/notifications/NotificationsView";
import { useSettingsStore } from "@/stores/settings";
import { mockFetch } from "@/test/fetchMock";
import type { AppNotification } from "@/types/api";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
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

beforeEach(() => {
  // The settings store is module-level: filters toggled by one test must not
  // leak into the next (localStorage is cleared globally by vitest.setup).
  useSettingsStore.getState().reset();
});

describe("NotificationsView type-filter honesty (§5.7)", () => {
  it("names how many items on the page the display filters hide", async () => {
    mockFetch("GET", /\/api\/notifications/, {
      json: {
        items: [
          notification({ id: 1, type: "assignment", title: "Assigned: Fix login" }),
          notification({ id: 2, type: "comment", title: "New comment on #1" }),
          notification({ id: 3, type: "mention", title: "Mentioned in deploy notes" }),
        ],
        total: 3,
        unread_count: 0,
      },
    });
    useSettingsStore.getState().toggleNotificationFilter("comment");

    renderView();

    // The two visible types still render…
    await waitFor(() =>
      expect(screen.getByText("Assigned: Fix login")).toBeInTheDocument(),
    );
    expect(screen.getByText("Mentioned in deploy notes")).toBeInTheDocument();
    // …the filtered one does not…
    expect(screen.queryByText("New comment on #1")).not.toBeInTheDocument();
    // …and the view says so instead of pretending the page is short.
    expect(
      screen.getByText(/1 notification\(s\) on this page are hidden by your display filters \(Comment\)\./i),
    ).toBeInTheDocument();
  });

  it("shows an explicit empty state when the filters hide the whole page", async () => {
    mockFetch("GET", /\/api\/notifications/, {
      json: {
        items: [
          notification({ id: 1, type: "comment", title: "New comment on #1" }),
          notification({ id: 2, type: "comment", title: "New comment on #2" }),
        ],
        total: 2,
        unread_count: 0,
      },
    });
    useSettingsStore.getState().toggleNotificationFilter("comment");

    renderView();

    await waitFor(() =>
      expect(
        screen.getByText(/Everything on this page is filtered out/i),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText("New comment on #1")).not.toBeInTheDocument();
    // The honest copy names the hidden type and the page size.
    expect(
      screen.getByText(/All 2 notification\(s\) here are of hidden types \(Comment\)/i),
    ).toBeInTheDocument();
  });

  it("renders everything when no type filter is off", async () => {
    mockFetch("GET", /\/api\/notifications/, {
      json: {
        items: [
          notification({ id: 1, type: "assignment", title: "Assigned: Fix login" }),
          notification({ id: 2, type: "comment", title: "New comment on #1" }),
        ],
        total: 2,
        unread_count: 0,
      },
    });

    renderView();

    await waitFor(() =>
      expect(screen.getByText("New comment on #1")).toBeInTheDocument(),
    );
    expect(screen.getByText("Assigned: Fix login")).toBeInTheDocument();
    expect(
      screen.queryByText(/hidden by your display filters/i),
    ).not.toBeInTheDocument();
  });
});
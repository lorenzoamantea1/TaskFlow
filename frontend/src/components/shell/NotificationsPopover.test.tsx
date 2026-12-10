import { describe, expect, it, vi } from "vitest";
import { type ReactNode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NotificationsPopover } from "@/components/shell/NotificationsPopover";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import type { AppNotification, NotificationList } from "@/types/api";

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

function notificationFixture(overrides: Partial<AppNotification> = {}): AppNotification {
  return {
    id: 1,
    title: "Assigned",
    message: "You were assigned a task",
    type: "assignment",
    link: "/projects/7/tasks/3",
    is_read: false,
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function renderPopover(unread = 2) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  mockFetch("GET", /\/api\/notifications/, {
    json: {
      items: [
        notificationFixture({ id: 1 }),
        notificationFixture({
          id: 2,
          title: "Mentioned",
          message: "alice mentioned you in a comment",
          link: null,
          is_read: true,
        }),
      ],
      total: 2,
      page: 1,
      page_size: 5,
      unread_count: unread,
    } satisfies NotificationList,
  });
  mockFetch("PATCH", /\/api\/notifications\/\d+\/read$/, {
    json: notificationFixture({ is_read: true }),
  });
  mockFetch("PATCH", /\/api\/notifications\/read-all$/, {
    json: { ok: true, updated: 1 },
  });

  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return render(<NotificationsPopover unread={unread} />, { wrapper: Wrapper });
}

async function openPopover() {
  const user = userEvent.setup();
  await user.click(
    screen.getByRole("button", { name: /Notifications, 2 unread/i }),
  );
  return user;
}

describe("NotificationsPopover (Batch 6 §6)", () => {
  it("opens on the bell and shows the newest notifications with badge semantics", async () => {
    renderPopover();
    // Closed at rest: no dialog, but the unread badge lives on the trigger.
    expect(screen.queryByRole("dialog", { name: "Notifications" })).toBeNull();
    expect(screen.getByRole("button", { name: /Notifications, 2 unread/i })).toHaveTextContent("2");

    await openPopover();
    expect(screen.getByRole("dialog", { name: "Notifications" })).toBeInTheDocument();
    expect(screen.getByText("Assigned")).toBeInTheDocument();
    expect(screen.getByText("You were assigned a task")).toBeInTheDocument();
    expect(screen.getByText("Mentioned")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View all" })).toHaveAttribute(
      "href",
      "/notifications",
    );
  });

  it("marks a row read and navigates to its link", async () => {
    const user = userEvent.setup();
    renderPopover();
    await user.click(
      screen.getByRole("button", { name: /Notifications, 2 unread/i }),
    );

    await user.click(screen.getByRole("button", { name: /Assigned/ }));

    await waitFor(() => {
      const patch = fetchCalls.find(
        (call) => call.method === "PATCH" && /\/api\/notifications\/\d+\/read$/.test(call.url),
      );
      expect(patch).toBeDefined();
      expect(patch!.url).toMatch(/\/api\/notifications\/1\/read$/);
    });
    expect(pushMock).toHaveBeenCalledWith("/projects/7/tasks/3");
  });

  it("marks all read via the header button", async () => {
    const user = userEvent.setup();
    renderPopover();
    await user.click(
      screen.getByRole("button", { name: /Notifications, 2 unread/i }),
    );

    await user.click(screen.getByRole("button", { name: /Mark all read/i }));

    await waitFor(() => {
      const patch = fetchCalls.find(
        (call) => call.method === "PATCH" && /read-all$/.test(call.url),
      );
      expect(patch).toBeDefined();
    });
  });

  it("closes on Escape and on an outside click", async () => {
    const user = userEvent.setup();
    renderPopover();
    await user.click(
      screen.getByRole("button", { name: /Notifications, 2 unread/i }),
    );
    expect(screen.getByRole("dialog", { name: "Notifications" })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Notifications" })).toBeNull();

    // Reopen and dismiss via an outside pointer press.
    await user.click(
      screen.getByRole("button", { name: /Notifications, 2 unread/i }),
    );
    expect(screen.getByRole("dialog", { name: "Notifications" })).toBeInTheDocument();
    await user.click(document.body);
    expect(screen.queryByRole("dialog", { name: "Notifications" })).toBeNull();
  });
});
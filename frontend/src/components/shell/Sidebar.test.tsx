import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Sidebar } from "./Sidebar";
import { renderWithQueryClient } from "@/test/utils";
import { mockFetch } from "@/test/fetchMock";
import { useAuthStore } from "@/stores/auth";
import type { User } from "@/types/api";

const nav = vi.hoisted(() => ({ pathname: "/dashboard" }));

vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
}));

const ME: User = {
  id: 1,
  email: "me@example.test",
  username: "lorenzo",
  avatar_url: null,
  is_verified: true,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

function stubMatchMedia(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

beforeEach(() => {
  nav.pathname = "/dashboard";
  stubMatchMedia(false);
  useAuthStore.setState({ user: ME, status: "authenticated", ready: true });
  mockFetch("GET", /\/api\/notifications/, {
    json: { items: [], total: 0, page: 1, page_size: 1, unread_count: 0 },
  });
});

describe("Sidebar", () => {
  it("renders every nav destination", async () => {
    renderWithQueryClient(<Sidebar open onClose={vi.fn()} />);
    for (const label of [
      "Dashboard",
      "Projects",
      "Teams",
      "Analytics",
      "Activity",
      "Notifications",
      "Profile",
      "Settings",
      "MCP",
    ]) {
      expect(screen.getByRole("link", { name: label })).toBeInTheDocument();
    }
  });

  it("marks the current page with aria-current", async () => {
    nav.pathname = "/projects";
    renderWithQueryClient(<Sidebar open onClose={vi.fn()} />);
    await waitFor(() =>
      expect(screen.getByRole("link", { name: "Projects" })).toHaveAttribute(
        "aria-current",
        "page",
      ),
    );
    expect(
      screen.getByRole("link", { name: "Dashboard" }),
    ).not.toHaveAttribute("aria-current");
  });

  it("shows the unread count badge on Notifications", async () => {
    mockFetch("GET", /\/api\/notifications/, {
      json: { items: [], total: 5, page: 1, page_size: 1, unread_count: 5 },
    });
    renderWithQueryClient(<Sidebar open onClose={vi.fn()} />);
    await waitFor(() =>
      expect(screen.getByRole("link", { name: /Notifications/ })).toHaveTextContent(
        "5",
      ),
    );
  });

  it("caps the badge at 99+", async () => {
    mockFetch("GET", /\/api\/notifications/, {
      json: { items: [], total: 250, page: 1, page_size: 1, unread_count: 250 },
    });
    renderWithQueryClient(<Sidebar open onClose={vi.fn()} />);
    await waitFor(() =>
      expect(screen.getByRole("link", { name: /Notifications/ })).toHaveTextContent(
        "99+",
      ),
    );
  });

  it("Escape closes the open drawer", async () => {
    const onClose = vi.fn();
    renderWithQueryClient(<Sidebar open onClose={onClose} />);
    await userEvent.keyboard("{Escape}");
    // The mount-time "navigating dismisses the drawer" effect also fires once;
    // Escape must add another call.
    expect(onClose.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("closing the drawer on mobile hides it from assistive tech", async () => {
    stubMatchMedia(true);
    const { container } = renderWithQueryClient(
      <Sidebar open={false} onClose={vi.fn()} />,
    );
    await waitFor(() =>
      expect(container.querySelector("aside")).toHaveAttribute("aria-hidden", "true"),
    );
  });
});
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Topbar } from "./Topbar";
import { renderWithQueryClient } from "@/test/utils";
import { mockFetch } from "@/test/fetchMock";
import { useAuthStore } from "@/stores/auth";
import { useSettingsStore } from "@/stores/settings";
import type { User } from "@/types/api";

const nav = vi.hoisted(() => ({ pathname: "/dashboard" }));
const { pushMock, replaceMock, logoutMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
  replaceMock: vi.fn(),
  logoutMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ replace: replaceMock, push: pushMock }),
}));

const ME: User = {
  id: 1,
  email: "me@example.test",
  username: "lorenzo",
  avatar_url: null,
  is_verified: true,
  is_admin: false,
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

function renderTopbar() {
  return renderWithQueryClient(
    <Topbar onOpenMenu={vi.fn()} wsConnected wsReconnecting={false} />,
  );
}

beforeEach(() => {
  nav.pathname = "/dashboard";
  stubMatchMedia(false);
  pushMock.mockReset();
  replaceMock.mockReset();
  logoutMock.mockReset();
  logoutMock.mockResolvedValue(undefined);
  useAuthStore.setState({
    user: ME,
    status: "authenticated",
    ready: true,
    logout: logoutMock as unknown as () => Promise<void>,
  });
  useSettingsStore.setState({ theme: "system", projectsView: "grid" });
  mockFetch("GET", /\/api\/notifications/, {
    json: { items: [], total: 0, page: 1, page_size: 1, unread_count: 0 },
  });
});

describe("Topbar", () => {
  it("submits the search box to the search page with the query", async () => {
    renderTopbar();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search tasks" }), "ship it");
    await userEvent.keyboard("{Enter}");
    expect(pushMock).toHaveBeenCalledWith("/search?q=ship%20it");
  });

  it("submits an empty search to the bare search page", async () => {
    renderTopbar();
    await userEvent.click(screen.getByRole("searchbox", { name: "Search tasks" }));
    await userEvent.keyboard("{Enter}");
    expect(pushMock).toHaveBeenCalledWith("/search");
  });

  it("the '/' shortcut focuses the search box", async () => {
    renderTopbar();
    await userEvent.keyboard("/");
    await waitFor(() =>
      expect(screen.getByRole("searchbox", { name: "Search tasks" })).toHaveFocus(),
    );
  });

  it("toggles the theme and describes the effective next step", async () => {
    renderTopbar();
    const toggle = screen.getByRole("button", { name: "Switch to dark theme" });
    await userEvent.click(toggle);
    expect(useSettingsStore.getState().theme).toBe("dark");
    expect(
      screen.getByRole("button", { name: "Switch to light theme" }),
    ).toBeInTheDocument();
  });

  it("opens the account menu and signs out through it", async () => {
    renderTopbar();
    const trigger = document.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="menu"]',
    );
    expect(trigger).not.toBeNull();
    await userEvent.click(trigger as HTMLButtonElement);
    expect(screen.getByRole("menu")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("menuitem", { name: /Sign out/ }));
    await waitFor(() => expect(logoutMock).toHaveBeenCalled());
    expect(replaceMock).toHaveBeenCalledWith("/login");
  });

  it("menu items link to profile and settings", async () => {
    renderTopbar();
    await userEvent.click(
      document.querySelector<HTMLButtonElement>(
        'button[aria-haspopup="menu"]',
      ) as HTMLButtonElement,
    );
    expect(screen.getByRole("menuitem", { name: /Profile/ })).toHaveAttribute(
      "href",
      "/profile",
    );
    expect(screen.getByRole("menuitem", { name: /Settings/ })).toHaveAttribute(
      "href",
      "/settings",
    );
  });
});
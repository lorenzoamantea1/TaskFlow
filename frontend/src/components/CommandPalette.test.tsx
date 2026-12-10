import { describe, expect, it, vi } from "vitest";
import { type ReactNode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CommandPalette } from "@/components/CommandPalette";
import { queryKeys } from "@/services/queryKeys";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import type { Paginated, Project } from "@/types/api";

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

function projectFixture(overrides: Partial<Project> = {}): Project {
  return {
    id: 11,
    name: "Atlas",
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

function renderPalette() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  // The palette reads projects from the CACHED projects query only.
  client.setQueryData<Paginated<Project>>(queryKeys.projects(), {
    items: [projectFixture(), projectFixture({ id: 12, name: "Zeppelin", status: "archived" })],
    total: 2,
    page: 1,
    page_size: 20,
  });
  mockFetch("PATCH", /\/api\/notifications\/read-all$/, {
    json: { ok: true, updated: 2 },
  });

  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return render(<CommandPalette />, { wrapper: Wrapper });
}

function openPalette() {
  fireEvent.keyDown(window, { key: "k", metaKey: true });
}

describe("CommandPalette (Batch 6 §7)", () => {
  it("stays closed until Cmd/Ctrl+K, then opens a dialog", () => {
    renderPalette();
    expect(screen.queryByRole("dialog", { name: "Command palette" })).toBeNull();

    openPalette();
    const dialog = screen.getByRole("dialog", { name: "Command palette" });
    expect(dialog).toBeInTheDocument();
    expect(
      screen.getByRole("listbox", { name: "Commands" }),
    ).toBeInTheDocument();
    // Navigation entries are listed (mirrors the Sidebar routes + /search).
    expect(screen.getByRole("option", { name: /Dashboard/i })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Search/i })).toBeInTheDocument();
  });

  it("fuzzy-filters over navigation, cached projects and actions", async () => {
    const user = userEvent.setup();
    renderPalette();
    openPalette();

    const input = screen.getByRole("textbox", { name: "Command palette search" });
    await user.type(input, "atla");
    // "Atlas" (cached project) matches; navigation does not. Archived
    // projects stay out of the palette.
    expect(screen.getByRole("option", { name: /Atlas/i })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Zeppelin/i })).toBeNull();
    expect(screen.queryByRole("option", { name: /Dashboard/i })).toBeNull();
  });

  it("navigates with Enter on the active option", async () => {
    const user = userEvent.setup();
    renderPalette();
    openPalette();

    const input = screen.getByRole("textbox", { name: "Command palette search" });
    await user.type(input, "atla");
    await user.keyboard("{Enter}");

    expect(pushMock).toHaveBeenCalledWith("/projects/11");
    // Running an item closes the palette.
    expect(screen.queryByRole("dialog", { name: "Command palette" })).toBeNull();
  });

  it("closes on Escape and returns focus to the previously focused element", async () => {
    const user = userEvent.setup();
    renderPalette();

    const trigger = document.createElement("button");
    trigger.textContent = "palette trigger";
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    openPalette();
    expect(screen.getByRole("dialog", { name: "Command palette" })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Command palette" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it("runs the 'Mark all notifications read' quick action", async () => {
    const user = userEvent.setup();
    renderPalette();
    openPalette();

    const input = screen.getByRole("textbox", { name: "Command palette search" });
    await user.type(input, "mark all");
    await user.keyboard("{Enter}");

    await waitFor(() => {
      const patch = fetchCalls.find((call) => call.method === "PATCH");
      expect(patch).toBeDefined();
      expect(patch!.url).toMatch(/\/api\/notifications\/read-all$/);
    });
  });
});
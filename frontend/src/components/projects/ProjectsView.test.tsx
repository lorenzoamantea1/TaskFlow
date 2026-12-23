import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ProjectsView } from "./ProjectsView";
import { renderWithQueryClient } from "@/test/utils";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import { useAuthStore } from "@/stores/auth";
import { useSettingsStore } from "@/stores/settings";
import type { Project, User } from "@/types/api";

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

function project(id: number, name: string, overrides: Partial<Project> = {}): Project {
  return {
    id,
    name,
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

const PROJECTS = [project(1, "Platform"), project(2, "Website relaunch")];

function envelope(items: Project[], total = items.length) {
  return { items, total, page: 1, page_size: 50 };
}

function lastProjectsUrl(): string {
  const calls = fetchCalls.filter(
    (call) => call.method === "GET" && call.url.includes("/api/projects"),
  );
  return calls.at(-1)?.url ?? "";
}

beforeEach(() => {
  useAuthStore.setState({ user: ME, status: "authenticated", ready: true });
  useSettingsStore.setState({ projectsView: "grid" });
  mockFetch("GET", /\/api\/teams/, {
    json: { items: [], total: 0, page: 1, page_size: 100 },
  });
  mockFetch("GET", /\/api\/projects/, { json: envelope(PROJECTS) });
});

describe("ProjectsView", () => {
  it("lists the projects from the API", async () => {
    renderWithQueryClient(<ProjectsView />);
    await waitFor(() => expect(screen.getByText("Platform")).toBeInTheDocument());
    expect(screen.getByText("Website relaunch")).toBeInTheDocument();
  });

  it("debounces the search box into a q= refetch", async () => {
    renderWithQueryClient(<ProjectsView />);
    await waitFor(() => expect(screen.getByText("Platform")).toBeInTheDocument());

    await userEvent.type(screen.getByLabelText("Search projects"), "beta");
    // 300 ms debounce, then the refetch lands.
    await waitFor(() => expect(lastProjectsUrl()).toContain("q=beta"), {
      timeout: 3000,
    });
  });

  it("sends status and priority filters and can clear them", async () => {
    renderWithQueryClient(<ProjectsView />);
    await waitFor(() => expect(screen.getByText("Platform")).toBeInTheDocument());

    await userEvent.selectOptions(
      screen.getByLabelText("Filter by status"),
      "active",
    );
    await waitFor(() => expect(lastProjectsUrl()).toContain("status=active"));

    expect(screen.getByRole("button", { name: "Clear filters" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() =>
      expect(lastProjectsUrl()).not.toContain("status=active"),
    );
  });

  it("shows the empty state and opens the create modal from it", async () => {
    mockFetch("GET", /\/api\/projects/, { json: envelope([]) });
    renderWithQueryClient(<ProjectsView />);
    await waitFor(() =>
      expect(screen.getByText("No projects match your filters")).toBeInTheDocument(),
    );
    await userEvent.click(screen.getByRole("button", { name: /Create a project/ }));
    expect(screen.getByRole("dialog", { name: /New project/i })).toBeInTheDocument();
  });

  it("the header button opens the create modal", async () => {
    renderWithQueryClient(<ProjectsView />);
    await waitFor(() => expect(screen.getByText("Platform")).toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: /New project/ }));
    expect(
      screen.getByRole("dialog", { name: /New project/i }),
    ).toBeInTheDocument();
  });

  it("switches to the list layout", async () => {
    renderWithQueryClient(<ProjectsView />);
    await waitFor(() => expect(screen.getByText("Platform")).toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: /List/ }));
    expect(useSettingsStore.getState().projectsView).toBe("list");
    expect(screen.getByText("Website relaunch")).toBeInTheDocument();
  });
});
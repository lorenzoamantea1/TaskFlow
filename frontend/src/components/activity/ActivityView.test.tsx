import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ActivityView } from "@/components/activity/ActivityView";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import type { ActivityLog, Project } from "@/types/api";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));

function projectFixture(overrides: Partial<Project> & Pick<Project, "id" | "name">): Project {
  return {
    description: null,
    owner_id: 9,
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

function activityFixture(overrides: Partial<ActivityLog> & Pick<ActivityLog, "id" | "action">): ActivityLog {
  return {
    user_id: 5,
    actor: { id: 5, username: "alice", avatar_url: null },
    project_id: null,
    task_id: null,
    metadata: null,
    created_at: "2026-12-10T10:00:00Z",
    ...overrides,
  };
}

function logItem(id: number): ActivityLog {
  return activityFixture({ id, action: "task.updated", metadata: { title: `Task ${id}` } });
}

function renderView() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ActivityView />
    </QueryClientProvider>,
  );
}

const projectsResponse = {
  items: [
    projectFixture({ id: 1, name: "Platform" }),
    projectFixture({ id: 2, name: "Mobile app" }),
  ],
  total: 2,
  page: 1,
  page_size: 100,
};

describe("ActivityView (Batch 6 §2)", () => {
  it("renders a human-readable feed with actor, sentence, links and timestamps", async () => {
    mockFetch("GET", /\/api\/projects/, { json: projectsResponse });
    mockFetch("GET", /\/api\/activity/, {
      json: {
        items: [
          activityFixture({
            id: 1,
            action: "task.status_changed",
            project_id: 1,
            task_id: 42,
            metadata: { title: "Fix login", from: "todo", to: "in_progress" },
          }),
          activityFixture({
            id: 2,
            action: "team.created",
            actor: { id: 6, username: "bob", avatar_url: null },
            project_id: null,
            metadata: { name: "Platform crew" },
          }),
        ],
      },
    });

    renderView();

    // Shared ActivitySentence markup: actor medium, verb quiet, the object
    // (with woven metadata) medium again.
    await waitFor(() =>
      expect(
        screen.getByText(/“Fix login” from To Do to In Progress/),
      ).toBeInTheDocument(),
    );
    const alice = screen.getByText("alice");
    expect(alice).toBeInTheDocument();
    expect(alice.className).toContain("font-medium");
    expect(alice.parentElement).toHaveTextContent(/^alice moved/);

    // Team action: labeled, no project link.
    expect(screen.getByText(/the team “Platform crew”/)).toBeInTheDocument();
    expect(screen.getByText("Team")).toBeInTheDocument();

    // Project + task links for the task row.
    const projectLink = screen.getByRole("link", { name: "Platform" });
    expect(projectLink).toHaveAttribute("href", "/projects/1");
    const taskLink = screen.getByRole("link", { name: "View task" });
    expect(taskLink).toHaveAttribute("href", "/projects/1/tasks/42");

    // Relative timestamp (formatRelative appends "ago").
    expect(screen.getAllByText(/ago$/).length).toBeGreaterThanOrEqual(2);
  });

  it("falls back to a readable label for unknown actions", async () => {
    mockFetch("GET", /\/api\/projects/, { json: projectsResponse });
    mockFetch("GET", /\/api\/activity/, {
      json: {
        items: [activityFixture({ id: 1, action: "integration.synced" })],
      },
    });

    renderView();

    await waitFor(() =>
      expect(screen.getByText("integration").parentElement).toHaveTextContent(
        /integration synced/,
      ),
    );
  });

  it("load more grows the limit and appends the next batch", async () => {
    // First page: exactly PAGE_SIZE (25) items -> the button must appear.
    // The limit=50 route is registered FIRST so the specific pattern wins.
    mockFetch("GET", /\/api\/activity\?[^&]*limit=50/, {
      json: { items: Array.from({ length: 40 }, (_, index) => logItem(index + 1)) },
    });
    mockFetch("GET", /\/api\/activity/, {
      json: { items: Array.from({ length: 25 }, (_, index) => logItem(index + 1)) },
    });
    mockFetch("GET", /\/api\/projects/, { json: projectsResponse });

    renderView();

    await waitFor(() => expect(screen.getByText(/“Task 25”/)).toBeInTheDocument());
    expect(screen.queryByText(/“Task 40”/)).not.toBeInTheDocument();

    const loadMore = screen.getByRole("button", { name: "Load more" });
    fireEvent.click(loadMore);

    await waitFor(() => expect(screen.getByText(/“Task 40”/)).toBeInTheDocument());
    // The refetch asked for the larger limit.
    const lastCall = [...fetchCalls].reverse().find((entry) => entry.url.includes("/api/activity"));
    expect(decodeURIComponent(lastCall!.url)).toContain("limit=50");
    // The first batch is still there (superset, newest first).
    expect(screen.getByText(/“Task 1”/)).toBeInTheDocument();
  });

  it("hides load more when the last page is short", async () => {
    mockFetch("GET", /\/api\/activity/, {
      json: { items: Array.from({ length: 5 }, (_, index) => logItem(index + 1)) },
    });
    mockFetch("GET", /\/api\/projects/, { json: projectsResponse });

    renderView();

    await waitFor(() => expect(screen.getByText(/“Task 5”/)).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("filters server-side by the selected project", async () => {
    mockFetch("GET", /\/api\/activity/, {
      json: { items: [logItem(1)] },
    });
    mockFetch("GET", /\/api\/projects/, { json: projectsResponse });

    renderView();
    await waitFor(() => expect(screen.getByText(/“Task 1”/)).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText("Filter by project"), {
      target: { value: "2" },
    });

    await waitFor(() => {
      const calls = fetchCalls.filter((entry) => entry.url.includes("/api/activity"));
      const last = calls[calls.length - 1];
      expect(decodeURIComponent(last.url)).toContain("project_id=2");
    });
  });

  it("shows the empty state when there is no activity", async () => {
    mockFetch("GET", /\/api\/projects/, { json: projectsResponse });
    mockFetch("GET", /\/api\/activity/, { json: { items: [] } });

    renderView();

    await waitFor(() =>
      expect(screen.getByText("No activity yet")).toBeInTheDocument(),
    );
  });

  it("shows an error state with retry when the feed fails", async () => {
    mockFetch("GET", /\/api\/projects/, { json: projectsResponse });
    mockFetch("GET", /\/api\/activity/, { status: 500, json: { detail: "boom" } });

    renderView();

    const errorState = await screen.findByRole("alert");
    expect(
      within(errorState).getByText("Activity could not be loaded"),
    ).toBeInTheDocument();
    expect(
      within(errorState).getByRole("button", { name: /Retry/i }),
    ).toBeInTheDocument();
  });
});
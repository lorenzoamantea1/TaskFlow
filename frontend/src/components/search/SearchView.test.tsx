import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestQueryClient, wrapperFor } from "@/test/utils";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SearchView } from "@/components/search/SearchView";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import type { Project, Task } from "@/types/api";

// The URL is the filter state, so tests drive it through a mutable ref that
// the mocked useSearchParams reads (same pattern as BoardView.test).
const { searchParamsState, routerReplaceMock, routerPushMock } = vi.hoisted(() => ({
  searchParamsState: { current: new URLSearchParams() },
  // Stateful on purpose: a real router.replace changes the URL the next
  // render reads, and the audit-6 F1 resurrection only shows up when the
  // component can observe its own cleared URL.
  routerReplaceMock: vi.fn((href: string) => {
    const query = href.includes("?") ? href.slice(href.indexOf("?") + 1) : "";
    searchParamsState.current = new URLSearchParams(query);
  }),
  routerPushMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => searchParamsState.current,
  useRouter: () => ({ replace: routerReplaceMock, push: routerPushMock, back: vi.fn() }),
}));

function setSearch(search: string) {
  searchParamsState.current = new URLSearchParams(search);
}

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

function taskFixture(overrides: Partial<Task> & Pick<Task, "id" | "project_id" | "title">): Task {
  return {
    description: null,
    status: "todo",
    priority: "medium",
    due_date: null,
    assigned_user_id: null,
    assignee: null,
    tags: [],
    position: 1000,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    completed_at: null,
    comment_count: 0,
    attachment_count: 0,
    ...overrides,
  };
}

function renderView() {
  const queryClient = createTestQueryClient();
  return render(<SearchView />, { wrapper: wrapperFor(queryClient) });
}

/** Decoded URL of the most recent router.replace call. */
function lastReplacedUrl(): string {
  const call = routerReplaceMock.mock.calls.at(-1)?.[0];
  return typeof call === "string" ? decodeURIComponent(call) : "";
}

/** Decoded query string of the (single) /api/tasks call. */
function tasksQueryUrl(): string {
  const call = fetchCalls.find((entry) => entry.url.includes("/api/tasks?"));
  if (!call) throw new Error("No /api/tasks call recorded");
  return decodeURIComponent(call.url);
}

beforeEach(() => {
  setSearch("");
  routerReplaceMock.mockClear();
  routerPushMock.mockClear();
});

describe("SearchView filter matrix (Batch 6 §1)", () => {
  it("consumes dashboard deep-link URL params into the tasks query", async () => {
    setSearch(
      "q=fix&status=todo,in_progress&project_id=3&assignee_id=none&overdue=1&priority=high&due_after=2026-01-01&due_before=2026-12-31&sort=due_date&order=asc",
    );
    mockFetch("GET", /\/api\/projects/, {
      json: {
        items: [
          projectFixture({ id: 3, name: "Platform", members: [{ user_id: 5, username: "alice", role: "member", avatar_url: null }] }),
        ],
        total: 1,
        page: 1,
        page_size: 100,
      },
    });
    mockFetch("GET", /\/api\/tasks/, {
      json: { items: [], total: 0, page: 1, page_size: 20 },
    });

    renderView();

    await waitFor(() => expect(tasksQueryUrl()).toContain("q=fix"));
    const url = tasksQueryUrl();
    expect(url).toContain("status=todo,in_progress");
    expect(url).toContain("project_id=3");
    expect(url).toContain("assignee_id=none");
    expect(url).toContain("overdue=true");
    expect(url).toContain("priority=high");
    expect(url).toContain("due_after=2026-01-01");
    expect(url).toContain("due_before=2026-12-31");
    expect(url).toContain("sort=due_date");
    expect(url).toContain("order=asc");
    expect(url).toContain("page_size=20");
  });

  it("requests a large projects page and labels result groups correctly", async () => {
    mockFetch("GET", /\/api\/projects/, {
      json: {
        items: [
          projectFixture({ id: 1, name: "Platform" }),
          projectFixture({ id: 2, name: "Mobile app" }),
        ],
        total: 2,
        page: 1,
        page_size: 100,
      },
    });
    mockFetch("GET", /\/api\/tasks/, {
      json: {
        items: [
          taskFixture({ id: 11, project_id: 1, title: "Ship API" }),
          taskFixture({ id: 12, project_id: 2, title: "Polish onboarding" }),
        ],
        total: 2,
        page: 1,
        page_size: 20,
      },
    });

    renderView();

    await waitFor(() => expect(screen.getByText("Ship API")).toBeInTheDocument());
    // The projects query must ask for a large page (the old default of 20
    // produced "Project {id}" fallback labels).
    const projectsCall = fetchCalls.find((entry) => entry.url.includes("/api/projects?"));
    expect(projectsCall).toBeDefined();
    expect(decodeURIComponent(projectsCall!.url)).toContain("page_size=100");
    // Group headers use real project names, never the fallback.
    expect(screen.getByRole("link", { name: "Platform" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Mobile app" })).toBeInTheDocument();
    expect(screen.queryByText(/^Project \d+$/)).not.toBeInTheDocument();
  });

  it("derives assignee candidates from the union of project members", async () => {
    mockFetch("GET", /\/api\/projects/, {
      json: {
        items: [
          projectFixture({
            id: 1,
            name: "Platform",
            members: [
              { user_id: 5, username: "alice", role: "member", avatar_url: null },
              { user_id: 6, username: "bob", role: "admin", avatar_url: null },
            ],
          }),
          projectFixture({
            id: 2,
            name: "Mobile app",
            // Same user in a second project: must appear only once.
            members: [{ user_id: 5, username: "alice", role: "member", avatar_url: null }],
          }),
        ],
        total: 2,
        page: 1,
        page_size: 100,
      },
    });
    mockFetch("GET", /\/api\/tasks/, {
      json: { items: [], total: 0, page: 1, page_size: 20 },
    });

    renderView();

    const select = (await screen.findByLabelText(
      "Filter by assignee",
    )) as HTMLSelectElement;
    await waitFor(() =>
      expect(Array.from(select.options).map((option) => option.textContent)).toContain("alice"),
    );
    const optionTexts = Array.from(select.options).map((option) => option.textContent);
    expect(optionTexts).toContain("Any assignee");
    expect(optionTexts).toContain("Unassigned");
    // alice is a member of BOTH projects but must appear only once.
    expect(optionTexts.filter((text) => text === "alice")).toHaveLength(1);
    expect(optionTexts).toContain("bob");
  });

  it("serializes priority chip toggles into the query string", async () => {
    // NOTE: the mocked useSearchParams is static, so each chip interaction is
    // asserted from a fresh render with the pre-click URL state.
    mockFetch("GET", /\/api\/projects/, {
      json: { items: [], total: 0, page: 1, page_size: 100 },
    });
    mockFetch("GET", /\/api\/tasks/, {
      json: { items: [], total: 0, page: 1, page_size: 20 },
    });

    setSearch("q=api");
    const { unmount } = renderView();
    await waitFor(() => expect(screen.getByRole("search")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "High" }));
    expect(lastReplacedUrl()).toContain("q=api");
    expect(lastReplacedUrl()).toContain("priority=high");
    unmount();
    routerReplaceMock.mockClear();

    // A second priority appends to the existing csv (canonical order).
    setSearch("q=api&priority=high");
    renderView();
    await waitFor(() => expect(screen.getByRole("search")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Urgent" }));
    expect(lastReplacedUrl()).toContain("priority=high,urgent");
  });

  it("merges status chips into an existing status filter", async () => {
    mockFetch("GET", /\/api\/projects/, {
      json: { items: [], total: 0, page: 1, page_size: 100 },
    });
    mockFetch("GET", /\/api\/tasks/, {
      json: { items: [], total: 0, page: 1, page_size: 20 },
    });

    setSearch("status=todo");
    const { unmount } = renderView();
    await waitFor(() => expect(screen.getByRole("search")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "In Progress" }));
    expect(lastReplacedUrl()).toContain("status=todo,in_progress");
    unmount();
    routerReplaceMock.mockClear();

    // Toggling the only remaining status off clears the param entirely.
    setSearch("status=in_progress");
    renderView();
    await waitFor(() => expect(screen.getByRole("search")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "In Progress" }));
    expect(routerReplaceMock).toHaveBeenCalledWith("/search");
  });

  it("writes due-date range and sort controls into the URL", async () => {
    mockFetch("GET", /\/api\/projects/, {
      json: { items: [], total: 0, page: 1, page_size: 100 },
    });
    mockFetch("GET", /\/api\/tasks/, {
      json: { items: [], total: 0, page: 1, page_size: 20 },
    });

    renderView();
    await waitFor(() => expect(screen.getByRole("search")).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText("Due after"), {
      target: { value: "2026-05-01" },
    });
    expect(lastReplacedUrl()).toContain("due_after=2026-05-01");

    routerReplaceMock.mockClear();
    fireEvent.change(screen.getByLabelText("Sort by"), {
      target: { value: "priority" },
    });
    expect(lastReplacedUrl()).toContain("sort=priority");

    routerReplaceMock.mockClear();
    fireEvent.change(screen.getByLabelText("Sort direction"), {
      target: { value: "asc" },
    });
    expect(lastReplacedUrl()).toContain("order=asc");
  });

  it("shows a clear-filters affordance only when a filter is active", async () => {
    mockFetch("GET", /\/api\/projects/, {
      json: { items: [], total: 0, page: 1, page_size: 100 },
    });
    mockFetch("GET", /\/api\/tasks/, {
      json: { items: [], total: 0, page: 1, page_size: 20 },
    });

    setSearch("");
    const { unmount } = renderView();
    await waitFor(() => expect(screen.getByRole("search")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /Clear filters/i })).not.toBeInTheDocument();
    unmount();

    setSearch("overdue=1&status=todo");
    renderView();
    const clearButton = await screen.findByRole("button", { name: /Clear filters/i });
    fireEvent.click(clearButton);
    expect(routerReplaceMock).toHaveBeenCalledWith("/search");
  });

  it("clearing filters also clears the text query and keeps it cleared (audit-6 F1)", async () => {
    mockFetch("GET", /\/api\/projects/, {
      json: { items: [], total: 0, page: 1, page_size: 100 },
    });
    mockFetch("GET", /\/api\/tasks/, {
      json: { items: [], total: 0, page: 1, page_size: 20 },
    });

    setSearch("q=foo");
    renderView();
    const input = await screen.findByLabelText("Search tasks");
    expect(input).toHaveValue("foo");

    const clearButton = await screen.findByRole("button", { name: /Clear filters/i });
    fireEvent.click(clearButton);

    // The URL clears...
    await waitFor(() => {
      expect(routerReplaceMock).toHaveBeenLastCalledWith("/search");
    });
    // ...and stays cleared past the debounce window: without the hook's
    // reset(), the pending debounce would re-add q=foo to the URL and the
    // input would resurrect itself.
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(routerReplaceMock).toHaveBeenLastCalledWith("/search");
    expect(input).toHaveValue("");
  });

  it("does not show page-local counts on the status chips (honesty fix)", async () => {
    mockFetch("GET", /\/api\/projects/, {
      json: { items: [], total: 0, page: 1, page_size: 100 },
    });
    mockFetch("GET", /\/api\/tasks/, {
      json: {
        items: [taskFixture({ id: 11, project_id: 1, title: "Only todo task", status: "todo" })],
        total: 1,
        page: 1,
        page_size: 20,
      },
    });

    renderView();

    await waitFor(() => expect(screen.getByText("Only todo task")).toBeInTheDocument());
    // The old chips rendered CountChips computed from the current page only;
    // a count inside a chip would change its accessible name ("To Do 1").
    expect(screen.getByRole("button", { name: "To Do" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /To Do \d/ })).not.toBeInTheDocument();
  });
});
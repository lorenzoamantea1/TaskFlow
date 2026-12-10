import { describe, expect, it, vi } from "vitest";
import { type ReactNode } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TaskDetailView } from "@/components/tasks/TaskDetailView";
import { queryKeys } from "@/services/queryKeys";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import type { Comment, Project, Task, User } from "@/types/api";

// The URL's project segment is intentionally DIFFERENT from the task's real
// project (7): breadcrumbs and the post-delete redirect must derive from
// task.project_id, never from the URL param (IMPROVEMENT_PLAN 1.2 regression).
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "42", taskId: "3" }),
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/hooks/useTasks", () => ({
  useTask: () => ({
    data: taskFixture(),
    isLoading: false,
    isError: false,
    error: null,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useUpdateTask: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteTask: () => ({ mutate: vi.fn(), isPending: false }),
  useDuplicateTask: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/useProjects", () => ({
  useProject: () => ({
    data: projectFixture(),
    isLoading: false,
    isError: false,
    error: null,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: (selector: (state: { user: User | null }) => unknown) =>
    selector({ user: userFixture() }),
}));

function userFixture(): User {
  return {
    id: 1,
    username: "demo.view",
    email: "demo.view@taskflow.test",
    avatar_url: null,
    is_verified: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
}

function taskFixture(): Task {
  return {
    id: 3,
    project_id: 7,
    title: "Ship the release",
    description: null,
    status: "todo",
    priority: "high",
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
  };
}

function projectFixture(): Project {
  return {
    id: 7,
    name: "Apollo",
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
    members: [
      { user_id: 1, username: "demo.view", avatar_url: null, role: "owner" },
      { user_id: 2, username: "ada", avatar_url: null, role: "member" },
    ],
  };
}

function commentFixture(overrides: Partial<Comment> = {}): Comment {
  return {
    id: 55,
    task_id: 3,
    user_id: 1,
    author: { id: 1, username: "demo.view", avatar_url: null },
    content: "original body",
    created_at: "2026-01-01T00:00:00Z",
    edited_at: null,
    ...overrides,
  };
}

/**
 * The detail page now runs real react-query hooks (subtasks, comments,
 * attachment lists, the comment-edit mutation), so every render needs a
 * provider with retries off and the three section endpoints routed.
 */
function renderDetail(options: { comments?: Comment[] } = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  mockFetch("GET", /\/api\/tasks\/3\/comments/, {
    json: {
      items: options.comments ?? [],
      total: (options.comments ?? []).length,
      page: 1,
      page_size: 100,
    },
  });
  mockFetch("GET", /\/api\/tasks\/3\/attachments/, { json: { items: [] } });
  mockFetch("GET", /\/api\/tasks\/3\/subtasks/, { json: { items: [] } });

  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return { ...render(<TaskDetailView />, { wrapper: Wrapper }), client };
}

describe("TaskDetailView", () => {
  it("builds breadcrumb links from the task's project, not the URL param", () => {
    renderDetail();

    expect(screen.getByText("Ship the release")).toBeInTheDocument();
    const projectLink = screen.getByRole("link", { name: "Apollo" });
    const boardLink = screen.getByRole("link", { name: "Board" });
    expect(projectLink).toHaveAttribute("href", "/projects/7");
    expect(boardLink).toHaveAttribute("href", "/projects/7/board");
    expect(screen.getByRole("link", { name: "Projects" })).toHaveAttribute(
      "href",
      "/projects",
    );
    // The old bug read params.projectId (undefined) → "/projects/NaN".
    expect(projectLink.getAttribute("href")).not.toContain("NaN");
  });

  it("offers Duplicate next to Delete in the task actions menu", async () => {
    const user = userEvent.setup();
    renderDetail();

    await user.click(screen.getByRole("button", { name: "Task actions" }));
    expect(screen.getByRole("menuitem", { name: /Duplicate task/i })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Delete task/i })).toBeInTheDocument();
  });
});

describe("TaskDetailView @mention autocomplete (Batch 6 §2)", () => {
  it("opens a members listbox on @, filters by the typed text, and inserts on Enter", async () => {
    const user = userEvent.setup();
    renderDetail();

    const composer = await screen.findByLabelText("New comment");
    await user.type(composer, "hey @");

    const listbox = await screen.findByRole("listbox", { name: "Mention a member" });
    expect(listbox).toBeInTheDocument();
    expect(
      within(listbox).getByRole("option", { name: /@demo\.view/ }),
    ).toBeInTheDocument();
    expect(within(listbox).getByRole("option", { name: /@ada/ })).toBeInTheDocument();

    // Typing after "@" narrows the list…
    await user.type(composer, "ad");
    expect(within(listbox).getAllByRole("option")).toHaveLength(1);
    expect(within(listbox).getByRole("option", { name: /@ada/ })).toBeInTheDocument();

    // …and Enter inserts "@username " at the caret instead of submitting.
    await user.keyboard("{Enter}");
    expect(composer).toHaveValue("hey @ada ");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("dismisses the listbox on Escape and on a non-mention character", async () => {
    const user = userEvent.setup();
    renderDetail();

    const composer = await screen.findByLabelText("New comment");
    await user.type(composer, "@");
    expect(await screen.findByRole("listbox", { name: "Mention a member" })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();

    // A word that is not a mention (no "@" token before the caret) keeps it closed.
    await user.type(composer, "hello");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("walks the list with the arrow keys", async () => {
    const user = userEvent.setup();
    renderDetail();

    const composer = await screen.findByLabelText("New comment");
    await user.type(composer, "@");
    const listbox = await screen.findByRole("listbox", { name: "Mention a member" });

    const options = within(listbox).getAllByRole("option");
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowDown}");
    expect(options[1]).toHaveAttribute("aria-selected", "true");
    expect(options[0]).toHaveAttribute("aria-selected", "false");
  });
});

describe("TaskDetailView comment editing (Batch 6 §3)", () => {
  it("edits a comment inline and PUTs the new content", async () => {
    const user = userEvent.setup();
    mockFetch("PUT", /\/api\/comments\/55$/, {
      json: commentFixture({ content: "revised body", edited_at: "2026-01-02T00:00:00Z" }),
    });
    renderDetail({ comments: [commentFixture()] });

    expect(await screen.findByText("original body")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Edit comment" }));
    const editBox = screen.getByLabelText("Edit comment 55");
    await user.clear(editBox);
    await user.type(editBox, "revised body");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      const put = fetchCalls.find((call) => call.method === "PUT");
      expect(put).toBeDefined();
      expect(put!.url).toMatch(/\/api\/comments\/55$/);
      expect(JSON.parse(String(put!.body))).toEqual({ content: "revised body" });
    });
    // The inline editor closes once the save lands.
    await waitFor(() =>
      expect(screen.queryByLabelText("Edit comment 55")).toBeNull(),
    );
  });

  it("shows the subtle edited marker when edited_at is set", async () => {
    renderDetail({
      comments: [commentFixture({ edited_at: "2026-01-02T00:00:00Z" })],
    });

    expect(await screen.findByText("original body")).toBeInTheDocument();
    expect(screen.getByText("· edited")).toBeInTheDocument();
  });

  it("caches the edited comment in place after a successful save", async () => {
    const user = userEvent.setup();
    const { client } = renderDetail({ comments: [commentFixture()] });
    mockFetch("PUT", /\/api\/comments\/55$/, {
      json: commentFixture({ content: "revised body", edited_at: "2026-01-02T00:00:00Z" }),
    });

    await user.click(await screen.findByRole("button", { name: "Edit comment" }));
    const editBox = screen.getByLabelText("Edit comment 55");
    await user.clear(editBox);
    await user.type(editBox, "revised body");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      const cached = client.getQueryData<Comment[]>(queryKeys.comments(3));
      // The PATCHed comment replaced the cached row (the trailing invalidation
      // refetch may reconcile afterwards; the id set stays the same).
      expect(cached?.map((comment) => comment.id)).toEqual([55]);
    });
  });
});
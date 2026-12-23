import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ProjectDetailView } from "./ProjectDetailView";
import { renderWithQueryClient } from "@/test/utils";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import { useAuthStore } from "@/stores/auth";
import type { ActivityLog, Project, Task, User } from "@/types/api";

const nav = vi.hoisted(() => ({ tab: null as string | null }));

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "1" }),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => ({ get: (key: string) => (key === "tab" ? nav.tab : null) }),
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

function project(overrides: Partial<Project> = {}): Project {
  return {
    id: 1,
    name: "Platform",
    description: "The core product",
    owner_id: 1,
    team_id: null,
    status: "active",
    priority: "high",
    start_date: null,
    deadline: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    progress: 0.5,
    task_count: 2,
    completed_task_count: 1,
    members: [
      { user_id: 2, username: "alice", avatar_url: null, role: "admin" },
    ],
    ...overrides,
  };
}

function task(id: number, title: string): Task {
  return {
    id,
    project_id: 1,
    title,
    description: null,
    status: "todo",
    priority: "medium",
    due_date: null,
    assigned_user_id: null,
    assignee: null,
    tags: [],
    position: id,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    completed_at: null,
    comment_count: 0,
    attachment_count: 0,
  };
}

const ACTIVITY: ActivityLog = {
  id: 5,
  user_id: 1,
  actor: { id: 1, username: "lorenzo", avatar_url: null },
  project_id: 1,
  task_id: 11,
  action: "task.created",
  metadata: { title: "Ship the audit fixes" },
  created_at: "2026-01-02T00:00:00Z",
};

function mockProjectApis(opts: {
  project?: Project;
  tasks?: Task[];
  activity?: ActivityLog[];
  projectStatus?: number;
} = {}) {
  const {
    project: proj = project(),
    tasks = [task(11, "Ship it"), task(12, "Write docs")],
    activity = [ACTIVITY],
    projectStatus = 200,
  } = opts;
  if (projectStatus === 200) {
    mockFetch("GET", /\/api\/projects\/1$/, { json: proj });
  } else {
    mockFetch("GET", /\/api\/projects\/1$/, {
      status: projectStatus,
      json: { detail: "Project not found" },
    });
  }
  mockFetch("GET", /\/api\/projects\/1\/tasks/, {
    json: { items: tasks, total: tasks.length, page: 1, page_size: 100 },
  });
  mockFetch("GET", /\/api\/projects\/1\/activity/, {
    json: { items: activity, total: activity.length, page: 1, page_size: 30 },
  });
  mockFetch("GET", /\/api\/projects\/1\/tags/, { json: { items: [] } });
}

beforeEach(() => {
  nav.tab = null;
  useAuthStore.setState({ user: ME, status: "authenticated", ready: true });
  mockProjectApis();
});

describe("ProjectDetailView", () => {
  it("renders header, breadcrumbs and the meta strip for the owner", async () => {
    renderWithQueryClient(<ProjectDetailView />);
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Platform" })).toBeInTheDocument(),
    );

    expect(
      screen.getByRole("link", { name: "Projects" }),
    ).toHaveAttribute("href", "/projects");
    expect(screen.getByText("1/2 tasks")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /New task/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open board/ })).toHaveAttribute(
      "href",
      "/projects/1/board",
    );
  });

  it("filters the task list from the filter box", async () => {
    renderWithQueryClient(<ProjectDetailView />);
    await waitFor(() => expect(screen.getByText("Ship it")).toBeInTheDocument());
    expect(screen.getByText("Write docs")).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Filter tasks"), "ship");
    await waitFor(() => expect(screen.getByText("1 shown")).toBeInTheDocument());
    expect(screen.queryByText("Write docs")).not.toBeInTheDocument();
  });

  it("hides owner controls from a viewer", async () => {
    useAuthStore.setState({ user: { ...ME, id: 1 } });
    mockProjectApis({
      project: project({
        owner_id: 9,
        members: [{ user_id: 1, username: "lorenzo", avatar_url: null, role: "viewer" }],
      }),
    });
    renderWithQueryClient(<ProjectDetailView />);
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Platform" })).toBeInTheDocument(),
    );

    expect(screen.queryByRole("button", { name: "Settings" })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /New task/ }),
    ).not.toBeInTheDocument();
  });

  it("honours the ?tab=members deep link", async () => {
    nav.tab = "members";
    renderWithQueryClient(<ProjectDetailView />);
    await waitFor(() => expect(screen.getByText("alice")).toBeInTheDocument());
    // Members tab content is visible without any click.
    expect(screen.queryByText("Ship it")).not.toBeInTheDocument();
  });

  it("renders the activity tab through the shared sentence", async () => {
    renderWithQueryClient(<ProjectDetailView />);
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Platform" })).toBeInTheDocument(),
    );
    await userEvent.click(screen.getByRole("button", { name: "Activity" }));

    await waitFor(() =>
      expect(screen.getByText("Recent activity")).toBeInTheDocument(),
    );
    expect(screen.getByText(/Ship the audit fixes/)).toBeInTheDocument();
  });

  it("archived project: settings show the true status and save without status", async () => {
    // audit-4 F-P2-2: the status select used to render blank for an archived
    // project, and every save sent status:"archived" → 422 (the backend
    // rejects any status transition on archived projects).
    const user = userEvent.setup();
    mockProjectApis({ project: project({ status: "archived" }) });
    mockFetch("PUT", /\/api\/projects\/1$/, {
      json: project({ status: "archived" }),
    });
    renderWithQueryClient(<ProjectDetailView />);
    await screen.findByRole("heading", { name: "Platform" });

    await user.click(screen.getByRole("button", { name: "Settings" }));

    const select = screen.getByLabelText("Status");
    expect(select).toHaveValue("archived");
    expect(screen.getByRole("option", { name: /archived/i })).toBeDisabled();
    // audit-6 F2: the select itself is disabled on archived projects — an
    // editable select would show a status the save silently drops.
    expect(select).toBeDisabled();

    const description = screen.getByLabelText(/Description/i);
    await user.clear(description);
    await user.type(description, "Frozen but editable.");
    await user.click(screen.getByRole("button", { name: /Save changes/i }));

    await waitFor(() => {
      const put = fetchCalls.find(
        (call) => call.method === "PUT" && /\/api\/projects\/1$/.test(call.url),
      );
      expect(put).toBeDefined();
      const body = JSON.parse(put?.body as string);
      expect(body).not.toHaveProperty("status");
      expect(body.description).toBe("Frozen but editable.");
    });
  });

  it("shows the access-neutral error state when the project 404s", async () => {
    mockProjectApis({ projectStatus: 404 });
    renderWithQueryClient(<ProjectDetailView />);
    await waitFor(() =>
      expect(screen.getByText("Project unavailable")).toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });
});
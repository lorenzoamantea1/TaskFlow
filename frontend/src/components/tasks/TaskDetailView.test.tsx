import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TaskDetailView } from "@/components/tasks/TaskDetailView";
import type { Project, Task, User } from "@/types/api";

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

vi.mock("@/hooks/useTaskDetail", () => ({
  useComments: () => ({ data: [], isLoading: false, isError: false, error: null }),
  useAttachments: () => ({ data: [], isLoading: false, isError: false, error: null }),
  useAddComment: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteComment: () => ({ mutate: vi.fn(), isPending: false }),
  useUploadAttachment: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteAttachment: () => ({ mutate: vi.fn(), isPending: false }),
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
    members: [{ user_id: 1, username: "demo.view", avatar_url: null, role: "owner" }],
  };
}

describe("TaskDetailView", () => {
  it("builds breadcrumb links from the task's project, not the URL param", () => {
    render(<TaskDetailView />);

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
});
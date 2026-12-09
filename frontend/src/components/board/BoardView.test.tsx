import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BoardView } from "./BoardView";
import type { Project, Task } from "@/types/api";

// Fixtures must exist before the vi.mock factories run (hoisting), hence hoisted.
const { projectFixture, taskFixtures, mutateMock } = vi.hoisted(() => {
  const projectFixture: Project = {
    id: 1,
    name: "Board Test Project",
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
    task_count: 2,
    completed_task_count: 0,
    members: [{ user_id: 9, username: "bob", role: "owner", avatar_url: null }],
  };
  const task = (id: number, title: string): Task => ({
    id,
    project_id: 1,
    title,
    description: null,
    status: "todo",
    priority: "medium",
    due_date: null,
    assigned_user_id: 9,
    assignee: { id: 9, username: "bob", avatar_url: null },
    tags: [],
    position: id * 1000,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    completed_at: null,
    comment_count: 0,
    attachment_count: 0,
  });
  return {
    projectFixture,
    taskFixtures: [task(10, "First card"), task(11, "Second card")],
    mutateMock: vi.fn(),
  };
});

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "1" }),
}));
vi.mock("@/hooks/useProjects", () => ({
  useProject: () => ({
    data: projectFixture,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    isFetching: false,
  }),
  useProjectTags: () => ({ data: { items: [] }, isLoading: false, isError: false }),
}));
vi.mock("@/hooks/useTasks", () => ({
  useProjectTasks: () => ({
    data: taskFixtures,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    isFetching: false,
  }),
  useMoveTask: () => ({ mutate: mutateMock, isPending: false }),
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: (selector: (state: { user: { id: number } }) => unknown) =>
    selector({ user: { id: 9 } }),
}));

describe("BoardView keyboard drag", () => {
  beforeEach(() => {
    mutateMock.mockClear();
    sessionStorage.clear();
  });

  it("exposes a keyboard-reachable drag handle and runs Space/arrows/Space safely", async () => {
    const user = userEvent.setup();
    render(<BoardView />);

    const card = await screen.findByTestId("task-card-10");
    // The library makes the drag handle focusable (tabIndex 0, role button)
    // and stamps it with the handle attributes the keyboard sensor resolves
    // via closest() — the keyboard DnD entry point our restyle must not break.
    const handle = card.closest<HTMLElement>('[tabindex="0"]');
    expect(handle).not.toBeNull();
    expect(handle!.getAttribute("role")).toBe("button");
    expect(handle!.getAttribute("data-rfd-drag-handle-draggable-id")).toBe("10");

    handle!.focus();
    // jsdom has no layout, so the library's keyboard state machine cannot
    // commit a move here; this guard proves the full sequence runs without
    // crashing the board and leaves every card mounted. Real-browser keyboard
    // movement is verified end to end with a CDP probe (Phase 3 note).
    await user.keyboard(" ");
    await user.keyboard("{arrowdown}");
    await user.keyboard(" ");
    expect(screen.getByTestId("task-card-10")).toBeInTheDocument();
    expect(screen.getByTestId("task-card-11")).toBeInTheDocument();
  });

  it("shows the one-line keyboard hint on the first board visit per session", async () => {
    render(<BoardView />);
    expect(
      await screen.findByText(/focus a card and press Space, then arrow keys/i),
    ).toBeInTheDocument();
    // Second mount in the same session: hint is spent. Assert against the
    // second container only — the first mount still shows its hint.
    const second = render(<BoardView />);
    expect(
      second.container.querySelector("p.mb-4"),
    ).toBeNull();
  });
});
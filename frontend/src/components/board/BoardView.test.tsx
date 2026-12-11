import { beforeEach, describe, expect, it, vi } from "vitest";
import { type ReactNode } from "react";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BoardView } from "./BoardView";
import { KANBAN_COLUMNS, planTaskMoveByIds, type MoveTarget } from "@/utils/kanban";
import type { Project, Task } from "@/types/api";

/** The subset of the library's DropResult that BoardView's onDragEnd reads. */
interface DragEndLike {
  source: { droppableId: string; index: number };
  destination: { droppableId: string; index: number } | null;
}

// Fixtures must exist before the vi.mock factories run (hoisting), hence hoisted.
const { projectFixture, taskFixtures, taskFactory, boardTasks, mutateMock, dndCapture, searchParamsState, routerReplaceMock, routerPushMock, duplicateMutateMock } =
  vi.hoisted(() => {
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
    task_count: 4,
    completed_task_count: 0,
    members: [
      { user_id: 9, username: "bob", role: "owner", avatar_url: null },
      { user_id: 8, username: "alice", role: "member", avatar_url: null },
    ],
  };
  const task = (id: number, title: string, overrides: Partial<Task> = {}): Task => ({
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
    ...overrides,
  });
  const taskFixtures = [
    task(10, "First card"),
    task(11, "Second card"),
    task(12, "Ship API docs", {
      priority: "high",
      assigned_user_id: 8,
      assignee: { id: 8, username: "alice", avatar_url: null },
      tags: ["docs"],
      due_date: "2000-01-01", // far past the due date → overdue while open
    }),
    task(13, "Refine billing page", {
      status: "in_progress",
      priority: "low",
      assigned_user_id: null,
      assignee: null,
      tags: ["ui"],
    }),
  ];
  return {
    projectFixture,
    taskFixtures,
    taskFactory: task,
    // Mutable board contents: the render-cap tests swap this in before
    // rendering; every describe's beforeEach restores the 4-card default.
    boardTasks: { current: taskFixtures as Task[] },
    mutateMock: vi.fn(),
    // Seam capture for the mocked-dnd describe (see its header comment).
    dndCapture: {
      onDragEnd: null as null | ((result: DragEndLike) => void),
      withPlaceholder: false,
    },
    // Batch 6 §8: the board URL is a mutable seam — tests seed filters by
    // swapping `.current` before render. The replace mock behaves like a real
    // router: it rewrites the simulated search params, so the board's URL-sync
    // effect sees its own writes (and a Clear actually produces a diff).
    searchParamsState: { current: new URLSearchParams() },
    routerReplaceMock: vi.fn((href: string) => {
      const queryIndex = href.indexOf("?");
      searchParamsState.current = new URLSearchParams(
        queryIndex >= 0 ? href.slice(queryIndex + 1) : "",
      );
    }),
    routerPushMock: vi.fn(),
    duplicateMutateMock: vi.fn(),
  };
});

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "1" }),
  useSearchParams: () => searchParamsState.current,
  useRouter: () => ({ replace: routerReplaceMock, push: routerPushMock }),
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
  useProjectTags: () => ({
    data: {
      items: [
        { id: 1, name: "docs" },
        { id: 2, name: "ui" },
      ],
    },
    isLoading: false,
    isError: false,
  }),
}));
vi.mock("@/hooks/useTasks", () => ({
  useProjectTasks: () => ({
    data: boardTasks.current,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    isFetching: false,
  }),
  useMoveTask: () => ({ mutate: mutateMock, isPending: false }),
  useDuplicateTask: () => ({ mutate: duplicateMutateMock, isPending: false }),
}));

/**
 * Wait out the board search debounce (300 ms, IMPROVEMENT_PLAN 4.7b): the
 * input updates instantly, but filtering only reads the debounced query.
 */
async function settleBoardSearch() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 350));
  });
}
vi.mock("@/stores/auth", () => ({
  useAuthStore: (selector: (state: { user: { id: number } }) => unknown) =>
    selector({ user: { id: 9 } }),
}));

// The URL seam is module-global state: every test starts from a clean, empty
// board URL (the stateful replace mock would otherwise leak filters between
// tests through the shared searchParams instance).
beforeEach(() => {
  searchParamsState.current = new URLSearchParams();
  routerReplaceMock.mockClear();
  routerPushMock.mockClear();
});

describe("BoardView keyboard drag", () => {
  beforeEach(() => {
    mutateMock.mockClear();
    sessionStorage.clear();
    boardTasks.current = taskFixtures;
  });

  it("exposes a keyboard-reachable drag handle and runs Space/arrows/Space safely", async () => {
    const user = userEvent.setup();
    render(<BoardView />);

    const card = await screen.findByTestId("task-card-10");
    // The library makes the drag handle focusable (tabIndex 0, role button)
    // and stamps it with the handle attributes the keyboard sensor resolves
    // via closest() — the keyboard DnD entry point our restyle must not break.
    // audit-8 a11y P2-8: the handle is now a dedicated grip that is a
    // SIBLING of the card (not an ancestor wrapping its links/buttons).
    const handle = card.parentElement?.querySelector<HTMLElement>(
      '[data-testid="drag-handle"]',
    );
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

describe("BoardView toolbar filters", () => {
  beforeEach(() => {
    mutateMock.mockClear();
    sessionStorage.clear();
    boardTasks.current = taskFixtures;
  });

  it("search text narrows the rendered cards and the mono counter", async () => {
    const user = userEvent.setup();
    render(<BoardView />);
    await screen.findByTestId("task-card-10");

    expect(screen.getByText(/4 \/ 4 tasks/)).toBeInTheDocument();

    await user.type(screen.getByLabelText("Search tasks"), "api");
    // The input is instant; the applied filter trails by the debounce window
    // (IMPROVEMENT_PLAN 4.7b), so the board catches up after the settle.
    expect(screen.getByLabelText("Search tasks")).toHaveValue("api");
    await settleBoardSearch();
    expect(screen.getByTestId("task-card-12")).toBeInTheDocument();
    expect(screen.queryByTestId("task-card-10")).toBeNull();
    expect(screen.queryByTestId("task-card-11")).toBeNull();
    expect(screen.queryByTestId("task-card-13")).toBeNull();
    expect(screen.getByText(/1 \/ 4 tasks/)).toBeInTheDocument();

    // Clearing the query restores the full board.
    const search = screen.getByLabelText("Search tasks");
    await user.clear(search);
    expect(search).toHaveValue("");
    await settleBoardSearch();
    expect(screen.getByTestId("task-card-10")).toBeInTheDocument();
    expect(screen.getByTestId("task-card-13")).toBeInTheDocument();
    expect(screen.getByText(/4 \/ 4 tasks/)).toBeInTheDocument();
  });

  it("priority select filters to the chosen level", async () => {
    const user = userEvent.setup();
    render(<BoardView />);
    await screen.findByTestId("task-card-10");

    await user.selectOptions(screen.getByLabelText("Filter by priority"), "high");
    expect(screen.getByTestId("task-card-12")).toBeInTheDocument();
    expect(screen.queryByTestId("task-card-10")).toBeNull();
    expect(screen.queryByTestId("task-card-13")).toBeNull();
    expect(screen.getByText(/1 \/ 4 tasks/)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Filter by priority"), "medium");
    expect(screen.getByTestId("task-card-10")).toBeInTheDocument();
    expect(screen.getByTestId("task-card-11")).toBeInTheDocument();
    expect(screen.queryByTestId("task-card-12")).toBeNull();
    expect(screen.getByText(/2 \/ 4 tasks/)).toBeInTheDocument();
  });

  it("assignee select filters by member and by unassigned", async () => {
    const user = userEvent.setup();
    render(<BoardView />);
    await screen.findByTestId("task-card-10");

    const select = screen.getByLabelText("Filter by assignee");
    await user.selectOptions(select, "8"); // alice
    expect(screen.getByTestId("task-card-12")).toBeInTheDocument();
    expect(screen.queryByTestId("task-card-10")).toBeNull();
    expect(screen.getByText(/1 \/ 4 tasks/)).toBeInTheDocument();

    await user.selectOptions(select, "none");
    expect(screen.getByTestId("task-card-13")).toBeInTheDocument();
    expect(screen.queryByTestId("task-card-12")).toBeNull();
    expect(screen.getByText(/1 \/ 4 tasks/)).toBeInTheDocument();
  });

  it("tag select filters by tag", async () => {
    const user = userEvent.setup();
    render(<BoardView />);
    await screen.findByTestId("task-card-10");

    await user.selectOptions(screen.getByLabelText("Filter by tag"), "docs");
    expect(screen.getByTestId("task-card-12")).toBeInTheDocument();
    expect(screen.queryByTestId("task-card-13")).toBeNull();
    expect(screen.getByText(/1 \/ 4 tasks/)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Filter by tag"), "ui");
    expect(screen.getByTestId("task-card-13")).toBeInTheDocument();
    expect(screen.queryByTestId("task-card-12")).toBeNull();
  });

  it("Overdue only toggle keeps just the overdue card and reports pressed state", async () => {
    const user = userEvent.setup();
    render(<BoardView />);
    await screen.findByTestId("task-card-10");

    const toggle = screen.getByRole("button", { name: "Overdue only" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("task-card-12")).toBeInTheDocument();
    expect(screen.queryByTestId("task-card-10")).toBeNull();
    expect(screen.queryByTestId("task-card-11")).toBeNull();
    expect(screen.queryByTestId("task-card-13")).toBeNull();
    expect(screen.getByText(/1 \/ 4 tasks/)).toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("task-card-10")).toBeInTheDocument();
    expect(screen.getByText(/4 \/ 4 tasks/)).toBeInTheDocument();
  });

  it("Clear appears only while a filter is active and resets everything", async () => {
    const user = userEvent.setup();
    render(<BoardView />);
    await screen.findByTestId("task-card-10");

    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();

    await user.type(screen.getByLabelText("Search tasks"), "zzz-no-match");
    await user.click(screen.getByRole("button", { name: "Overdue only" }));
    expect(screen.getByRole("button", { name: "Clear" })).toBeInTheDocument();
    await settleBoardSearch();
    expect(screen.queryByTestId(/^task-card-/)).toBeNull();
    expect(screen.getByText(/0 \/ 4 tasks/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByLabelText("Search tasks")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Overdue only" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
    await settleBoardSearch();
    expect(screen.getByTestId("task-card-10")).toBeInTheDocument();
    expect(screen.getByText(/4 \/ 4 tasks/)).toBeInTheDocument();
  });

  it("empty columns explain themselves, per filter state", async () => {
    const user = userEvent.setup();
    render(<BoardView />);
    await screen.findByTestId("task-card-10");

    // Untouched board: backlog / in_review / completed are empty → "No tasks".
    expect(screen.getAllByText("No tasks")).toHaveLength(3);
    expect(screen.queryByText("No matches")).toBeNull();

    // Any active filter switches every empty column to "No matches"; the todo
    // column keeps its single match, so four columns are empty. (The applied
    // query is debounced — 4.7b — so settle before asserting the board.)
    await user.type(screen.getByLabelText("Search tasks"), "api");
    await settleBoardSearch();
    expect(screen.queryByText("No tasks")).toBeNull();
    expect(screen.getAllByText("No matches")).toHaveLength(4);
  });
});

describe("BoardView column render cap (IMPROVEMENT_PLAN 4.8)", () => {
  beforeEach(() => {
    mutateMock.mockClear();
    sessionStorage.clear();
    boardTasks.current = taskFixtures;
  });

  it("caps a huge column at 50 cards and toggles via Show all / Show less", async () => {
    boardTasks.current = Array.from({ length: 55 }, (_, index) =>
      taskFactory(100 + index, `Card ${index}`, { position: index * 1000 }),
    );
    const user = userEvent.setup();
    render(<BoardView />);

    // The todo column holds all 55 tasks but renders only the first 50…
    expect(screen.getAllByTestId(/^task-card-/)).toHaveLength(50);
    // …while the header chip and toolbar counter keep telling the truth.
    expect(screen.getByText("55")).toBeInTheDocument();
    expect(screen.getByText(/55 \/ 55 tasks/)).toBeInTheDocument();

    const showAll = screen.getByRole("button", { name: /Show all \(55\)/ });
    await user.click(showAll);
    expect(screen.getAllByTestId(/^task-card-/)).toHaveLength(55);
    expect(screen.getByRole("button", { name: "Show less" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Show all/ })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Show less" }));
    expect(screen.getAllByTestId(/^task-card-/)).toHaveLength(50);
    expect(
      screen.getByRole("button", { name: /Show all \(55\)/ }),
    ).toBeInTheDocument();
  });

  it("leaves columns at or below the cap untouched", async () => {
    render(<BoardView />);
    await screen.findByTestId("task-card-10");
    expect(screen.queryByRole("button", { name: /Show all/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Show less" })).toBeNull();
  });
});

/* -------------------------------------------------------------------------
 * Why this describe mounts BoardView against a MOCKED @hello-pangea/dnd
 * -------------------------------------------------------------------------
 * The library's drag machinery is layout-driven: pointer drags need real
 * hit-test coordinates and the keyboard sensor resolves destinations from
 * measured column geometry. jsdom reports zero-sized, unpositioned boxes for
 * everything, so the library never even enters a dragging state here —
 * empirically verified: Space/arrow/Space on the drag handle (see the guard
 * test above) runs without crashing but never lifts the card, and no
 * `.drop-slot` placeholder renders at rest, after Space, after the arrows or
 * after the second Space. Real-browser keyboard DnD is proven separately by
 * the CDP probe in ui-review/kbd-dnd.mjs (Phase 3 note).
 *
 * The library-level drop therefore cannot COMMIT in jsdom, and synthesising
 * pointer events would only exercise the library, not TaskFlow. The genuine
 * seam that exists WITHOUT production refactors: BoardView hands its
 * `onDragEnd` handler to <DragDropContext>. Replacing the module with a
 * passthrough that captures that prop lets us drive the REAL handler with a
 * synthetic DropResult — exactly the object the library passes on a completed
 * drop — and assert both:
 *   1. the id-based MoveTarget BoardView computes (the filter-safe drop
 *      resolution), and
 *   2. the PATCH variables useMoveTask will send, by running the captured
 *      target through planTaskMoveByIds — the same helper its mutationFn
 *      calls against the board cache.
 *
 * The static import above stays bound to the REAL library for the keyboard
 * tests, so the seam resets the module registry and imports an isolated copy
 * (vi.doMock + vi.resetModules + dynamic import).
 * ------------------------------------------------------------------------- */

async function mountWithMockedDnd(options: { withPlaceholder?: boolean } = {}) {
  vi.resetModules();
  dndCapture.onDragEnd = null;
  dndCapture.withPlaceholder = options.withPlaceholder ?? false;
  vi.doMock("@hello-pangea/dnd", async () => {
    const React = await import("react");
    const { createElement, Fragment } = React;

    const DragDropContext = (props: {
      onDragEnd: (result: DragEndLike) => void;
      children?: ReactNode;
    }) => {
      dndCapture.onDragEnd = props.onDragEnd;
      return createElement(Fragment, null, props.children);
    };

    const Droppable = (props: {
      droppableId: string;
      children: (
        provided: {
          innerRef: (element: Element | null) => void;
          droppableProps: Record<string, unknown>;
          placeholder: ReactNode;
        },
        snapshot: { isDraggingOver: boolean },
      ) => ReactNode;
    }) =>
      props.children(
        {
          innerRef: () => {},
          droppableProps: {},
          // The library only supplies a non-null placeholder while a drag is
          // in flight; the flag lets the placeholder test feed it that
          // contract so BoardView's cloneElement styling path runs.
          placeholder: dndCapture.withPlaceholder
            ? createElement("div", { "data-testid": "library-placeholder" })
            : null,
        },
        { isDraggingOver: false },
      );

    const Draggable = (props: {
      draggableId: string;
      index: number;
      isDragDisabled?: boolean;
      children: (
        provided: {
          innerRef: (element: Element | null) => void;
          draggableProps: Record<string, unknown>;
          dragHandleProps: Record<string, unknown>;
        },
        snapshot: { isDragging: boolean },
      ) => ReactNode;
    }) =>
      props.children(
        { innerRef: () => {}, draggableProps: {}, dragHandleProps: {} },
        { isDragging: false },
      );

    return { DragDropContext, Draggable, Droppable };
  });

  const React = await import("react");
  const rtl = await import("@testing-library/react");
  const { BoardView: IsolatedBoardView } = await import("./BoardView");
  return { React, rtl, IsolatedBoardView };
}

describe("BoardView drop handler (mocked-dnd seam)", () => {
  beforeEach(() => {
    mutateMock.mockClear();
    sessionStorage.clear();
    boardTasks.current = taskFixtures;
  });

  it("resolves a cross-column drop to neighbour ids and the expected PATCH variables", async () => {
    const { React, rtl, IsolatedBoardView } = await mountWithMockedDnd();
    rtl.render(React.createElement(IsolatedBoardView));
    expect(rtl.screen.getAllByTestId(/^task-card-/)).toHaveLength(4);

    const onDragEnd = dndCapture.onDragEnd!;
    // Drag "Ship API docs" (todo, visible index 2) below the only In
    // Progress card (destination index 1 = bottom of that column).
    rtl.act(() => {
      onDragEnd({
        source: { droppableId: "todo", index: 2 },
        destination: { droppableId: "in_progress", index: 1 },
      });
    });

    expect(mutateMock).toHaveBeenCalledTimes(1);
    const variables = mutateMock.mock.calls[0][0] as {
      projectId: number;
      target: MoveTarget;
    };
    expect(variables).toEqual({
      projectId: 1,
      target: { taskId: 12, status: "in_progress", beforeId: 13, afterId: null },
    });

    // The boundary useMoveTask crosses: planTaskMoveByIds turns the id-based
    // target into the PATCH /api/tasks/{id}/move variables {status, position}.
    const plan = planTaskMoveByIds(taskFixtures, variables.target);
    expect(plan).not.toBeNull();
    expect(plan!.taskId).toBe(12);
    expect({ status: plan!.status, position: plan!.position }).toEqual({
      status: "in_progress",
      position: 13100, // 100 below the existing In Progress card (13000)
    });
    expect(plan!.tasks.find((task) => task.id === 12)?.status).toBe("in_progress");
    rtl.cleanup();
  });

  it("resolves a same-column reorder to neighbour ids and the expected PATCH variables", async () => {
    const { React, rtl, IsolatedBoardView } = await mountWithMockedDnd();
    rtl.render(React.createElement(IsolatedBoardView));

    const onDragEnd = dndCapture.onDragEnd!;
    // Drag "Second card" (todo, visible index 1) above "First card".
    rtl.act(() => {
      onDragEnd({
        source: { droppableId: "todo", index: 1 },
        destination: { droppableId: "todo", index: 0 },
      });
    });

    expect(mutateMock).toHaveBeenCalledTimes(1);
    const variables = mutateMock.mock.calls[0][0] as {
      projectId: number;
      target: MoveTarget;
    };
    // Same-column drops exclude the dragged card from the neighbour list.
    expect(variables.target).toEqual({
      taskId: 11,
      status: "todo",
      beforeId: null,
      afterId: 10,
    });

    const plan = planTaskMoveByIds(taskFixtures, variables.target);
    expect(plan).not.toBeNull();
    expect({ status: plan!.status, position: plan!.position }).toEqual({
      status: "todo",
      position: 9900, // 100 above the card that now sits below the drop point
    });
    rtl.cleanup();
  });

  it("ignores no-op drops and drops outside any droppable", async () => {
    const { React, rtl, IsolatedBoardView } = await mountWithMockedDnd();
    rtl.render(React.createElement(IsolatedBoardView));

    const onDragEnd = dndCapture.onDragEnd!;
    rtl.act(() => {
      onDragEnd({
        source: { droppableId: "todo", index: 0 },
        destination: { droppableId: "todo", index: 0 },
      });
    });
    rtl.act(() => {
      onDragEnd({ source: { droppableId: "todo", index: 0 }, destination: null });
    });
    expect(mutateMock).not.toHaveBeenCalled();
    rtl.cleanup();
  });

  it("resolves drops against the FULL column when the render cap hides cards", async () => {
    const { React, rtl, IsolatedBoardView } = await mountWithMockedDnd();
    // 55 todo cards; the render cap (4.8) shows only the first 50.
    boardTasks.current = Array.from({ length: 55 }, (_, index) =>
      taskFactory(200 + index, `C${index}`, { position: index * 1000 }),
    );
    rtl.render(React.createElement(IsolatedBoardView));
    expect(rtl.screen.getAllByTestId(/^task-card-/)).toHaveLength(50);

    const onDragEnd = dndCapture.onDragEnd!;
    // Drag the LAST VISIBLE card (rendered index 49) into the empty In
    // Progress column.
    rtl.act(() => {
      onDragEnd({
        source: { droppableId: "todo", index: 49 },
        destination: { droppableId: "in_progress", index: 0 },
      });
    });

    expect(mutateMock).toHaveBeenCalledTimes(1);
    const variables = mutateMock.mock.calls[0][0] as {
      projectId: number;
      target: MoveTarget;
    };
    // The cap slices a PREFIX, so rendered index 49 is still full-column
    // index 49 — visible-card drag resolution is never shifted by the cap.
    expect(variables.target.taskId).toBe(249);
    expect(variables.target).toEqual({
      taskId: 249,
      status: "in_progress",
      beforeId: null,
      afterId: null,
    });
    rtl.cleanup();
  });

  it("clones the library drop-slot placeholder with the accent class", async () => {
    const { React, rtl, IsolatedBoardView } = await mountWithMockedDnd({
      withPlaceholder: true,
    });
    rtl.render(React.createElement(IsolatedBoardView));

    // One placeholder per column, each cloned with the .drop-slot accent line
    // (BoardView's cloneElement branch; the real library supplies it mid-drag,
    // which jsdom cannot produce — see the header comment above).
    const slots = rtl.screen.getAllByTestId("library-placeholder");
    expect(slots).toHaveLength(KANBAN_COLUMNS.length);
    for (const slot of slots) {
      expect(slot).toHaveClass("drop-slot");
    }
    rtl.cleanup();
  });
});
describe("BoardView URL filter persistence (Batch 6 §8)", () => {
  beforeEach(() => {
    mutateMock.mockClear();
    duplicateMutateMock.mockClear();
    routerReplaceMock.mockClear();
    routerPushMock.mockClear();
    sessionStorage.clear();
    boardTasks.current = taskFixtures;
    searchParamsState.current = new URLSearchParams();
  });

  it("initializes filters from the board URL", async () => {
    searchParamsState.current = new URLSearchParams(
      "q=api&priority=high&assignee=8&tag=docs&overdue=1",
    );
    render(<BoardView />);
    await screen.findByTestId("task-card-12");

    // Every filter seeds from the URL: only the overdue high-priority
    // "Ship API docs" card owned by alice tagged #docs survives.
    expect(screen.getByLabelText("Search tasks")).toHaveValue("api");
    expect(screen.getByLabelText("Filter by priority")).toHaveValue("high");
    expect(screen.getByLabelText("Filter by assignee")).toHaveValue("8");
    expect(screen.getByLabelText("Filter by tag")).toHaveValue("docs");
    expect(screen.getByRole("button", { name: "Overdue only" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await settleBoardSearch();
    expect(screen.getByTestId("task-card-12")).toBeInTheDocument();
    expect(screen.queryByTestId("task-card-10")).toBeNull();
    expect(screen.queryByTestId("task-card-11")).toBeNull();
    expect(screen.queryByTestId("task-card-13")).toBeNull();
  });

  it("writes the applied (debounced) filters back via router.replace", async () => {
    const user = userEvent.setup();
    render(<BoardView />);
    await screen.findByTestId("task-card-10");

    await user.type(screen.getByLabelText("Search tasks"), "api");
    await settleBoardSearch();

    expect(routerReplaceMock).toHaveBeenCalledWith("/projects/1/board?q=api", {
      scroll: false,
    });
  });

  it("clearing the filters removes the query string", async () => {
    const user = userEvent.setup();
    render(<BoardView />);
    await screen.findByTestId("task-card-10");

    const search = screen.getByLabelText("Search tasks");
    await user.type(search, "api");
    await settleBoardSearch();
    routerReplaceMock.mockClear();

    await user.click(screen.getByRole("button", { name: "Clear" }));
    await settleBoardSearch();

    expect(routerReplaceMock).toHaveBeenLastCalledWith("/projects/1/board", {
      scroll: false,
    });
  });
});

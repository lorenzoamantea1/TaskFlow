import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TaskCard } from "@/components/tasks/TaskCard";
import type { Task } from "@/types/api";

// Count Avatar renders: TaskCard renders an Avatar only when the task has an
// assignee, so this is the observable proxy for "did the card subtree render?".
const { avatarRenders } = vi.hoisted(() => ({ avatarRenders: { count: 0 } }));
vi.mock("@/components/ui/Avatar", () => ({
  Avatar: ({ name }: { name?: string | null }) => {
    avatarRenders.count += 1;
    return <span data-testid="avatar-mock" data-name={name ?? ""} />;
  },
}));

function taskFixture(overrides: Partial<Task> = {}): Task {
  const past = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10);
  return {
    id: 1,
    project_id: 1,
    title: "Ship the release",
    description: null,
    status: "todo",
    priority: "high",
    due_date: past,
    assigned_user_id: 9,
    assignee: { id: 9, username: "bob", avatar_url: null },
    tags: ["release", "backend"],
    position: 1000,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    completed_at: null,
    comment_count: 3,
    attachment_count: 2,
    ...overrides,
  };
}

describe("TaskCard", () => {
  it("renders title, tags and counters", () => {
    render(<TaskCard task={taskFixture()} />);
    expect(screen.getByText("Ship the release")).toBeInTheDocument();
    expect(screen.getByText("#release")).toBeInTheDocument();
    expect(screen.getByText("#backend")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument(); // comment count
    expect(screen.getByText("2")).toBeInTheDocument(); // attachment count
  });

  it("marks an unfinished past-due task as overdue", () => {
    render(<TaskCard task={taskFixture()} />);
    expect(screen.getByTestId("task-card-1")).toHaveAttribute("data-overdue", "true");
  });

  it("does not mark completed tasks overdue even with past due dates", () => {
    render(<TaskCard task={taskFixture({ status: "completed", completed_at: "2026-01-01T00:00:00Z" })} />);
    expect(screen.getByTestId("task-card-1")).toHaveAttribute("data-overdue", "false");
  });

  it("shows a neutral label when there is no due date", () => {
    render(<TaskCard task={taskFixture({ due_date: null })} />);
    expect(screen.getByText("No due date")).toBeInTheDocument();
  });
});

describe("TaskCard memoization (IMPROVEMENT_PLAN 4.7b)", () => {
  it("skips re-renders on shallow-equal props and re-renders on task change", () => {
    const task = taskFixture();

    // Harness mirrors the real call sites (BoardView/ProjectDetailView/
    // SearchView): a cache-stable task object plus primitive props, with
    // unrelated parent state changing between renders.
    function Harness({ task: taskProp, nonce }: { task: Task; nonce: number }) {
      return (
        <div>
          <span data-testid="nonce">{nonce}</span>
          <TaskCard task={taskProp} href="/projects/1/tasks/1" />
        </div>
      );
    }

    const { rerender } = render(<Harness task={task} nonce={0} />);
    const rendersBefore = avatarRenders.count;
    expect(rendersBefore).toBeGreaterThan(0);

    // Unrelated parent re-render, identical TaskCard props → the memo must
    // skip the card subtree entirely.
    rerender(<Harness task={task} nonce={1} />);
    expect(screen.getByTestId("nonce")).toHaveTextContent("1");
    expect(avatarRenders.count).toBe(rendersBefore);

    // A changed task object must re-render the card.
    rerender(<Harness task={{ ...task, title: "Changed title" }} nonce={2} />);
    expect(avatarRenders.count).toBeGreaterThan(rendersBefore);
    expect(screen.getByText("Changed title")).toBeInTheDocument();
  });
});

describe("TaskCard kebab (Batch 6 §4)", () => {
  it("hides the kebab unless canDuplicate is set", () => {
    render(<TaskCard task={taskFixture()} />);
    expect(
      screen.queryByRole("button", { name: /^Actions for/ }),
    ).toBeNull();
  });

  it("shows Duplicate and calls onDuplicate with the task", async () => {
    const user = userEvent.setup();
    const onDuplicate = vi.fn();
    const task = taskFixture();
    render(<TaskCard task={task} canDuplicate onDuplicate={onDuplicate} />);

    await user.click(
      screen.getByRole("button", { name: `Actions for ${task.title}` }),
    );
    await user.click(screen.getByRole("menuitem", { name: /Duplicate/ }));
    expect(onDuplicate).toHaveBeenCalledTimes(1);
    expect(onDuplicate).toHaveBeenCalledWith(task);
  });
});

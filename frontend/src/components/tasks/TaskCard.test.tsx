import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { TaskCard } from "@/components/tasks/TaskCard";
import type { Task } from "@/types/api";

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

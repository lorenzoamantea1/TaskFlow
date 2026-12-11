import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TaskFormModal } from "./TaskFormModal";
import { renderWithQueryClient } from "@/test/utils";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import type { ProjectMember, Task } from "@/types/api";

const MEMBERS: ProjectMember[] = [
  { user_id: 7, username: "alice", avatar_url: null, role: "member" },
];

const CREATED: Task = {
  id: 99,
  project_id: 1,
  title: "Ship it",
  description: null,
  status: "todo",
  priority: "medium",
  due_date: null,
  assigned_user_id: null,
  assignee: null,
  tags: [],
  position: 1,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  completed_at: null,
  comment_count: 0,
  attachment_count: 0,
};

function lastPostBody(): Record<string, unknown> {
  const post = fetchCalls.filter((call) => call.method === "POST").at(-1);
  expect(post).toBeDefined();
  return JSON.parse(post?.body as string) as Record<string, unknown>;
}

beforeEach(() => {
  mockFetch("GET", /\/api\/projects\/1\/tags$/, { json: { items: [] } });
  mockFetch("POST", /\/api\/tasks$/, { json: CREATED });
});

function renderModal(onClose = vi.fn()) {
  return {
    onClose,
    ...renderWithQueryClient(
      <TaskFormModal projectId={1} members={MEMBERS} open onClose={onClose} />,
    ),
  };
}

describe("TaskFormModal", () => {
  it("blocks a too-short title without posting", async () => {
    const { onClose } = renderModal();
    await userEvent.type(screen.getByLabelText(/Title/), "ab");
    await userEvent.click(screen.getByRole("button", { name: "Create task" }));
    expect(
      screen.getByText("Title must be at least 3 characters."),
    ).toBeInTheDocument();
    expect(fetchCalls.filter((call) => call.method === "POST")).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("posts the trimmed payload with null optionals and closes on success", async () => {
    const { onClose } = renderModal();
    await userEvent.type(screen.getByLabelText(/Title/), "  Ship it  ");
    await userEvent.type(screen.getByLabelText(/Description/), "Details…");
    await userEvent.click(screen.getByRole("button", { name: "Create task" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const body = lastPostBody();
    expect(body).toMatchObject({
      project_id: 1,
      title: "Ship it",
      description: "Details…",
      status: "todo",
      priority: "medium",
      due_date: null,
      assigned_user_id: null,
      tags: [],
    });
  });

  it("sends the selected assignee id", async () => {
    const { onClose } = renderModal();
    await userEvent.type(screen.getByLabelText(/Title/), "Ship it");
    await userEvent.selectOptions(screen.getByLabelText(/Assignee/), "7");
    await userEvent.click(screen.getByRole("button", { name: "Create task" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(lastPostBody().assigned_user_id).toBe(7);
  });

  it("Cancel dismisses without posting", async () => {
    const { onClose } = renderModal();
    await userEvent.type(screen.getByLabelText(/Title/), "Ship it");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    expect(fetchCalls.filter((call) => call.method === "POST")).toHaveLength(0);
  });
});
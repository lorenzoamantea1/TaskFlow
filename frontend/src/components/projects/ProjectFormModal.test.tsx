import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ProjectFormModal } from "./ProjectFormModal";
import { renderWithQueryClient } from "@/test/utils";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import type { Project, Team } from "@/types/api";

const TEAMS: Team[] = [
  {
    id: 3,
    name: "Platform",
    description: null,
    owner_id: 1,
    created_at: "2026-01-01T00:00:00Z",
    members: [],
  },
];

const CREATED: Project = {
  id: 42,
  name: "Website relaunch",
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
  members: [],
};

function lastPostBody(): Record<string, unknown> {
  const post = fetchCalls.filter((call) => call.method === "POST").at(-1);
  expect(post).toBeDefined();
  return JSON.parse(post?.body as string) as Record<string, unknown>;
}

beforeEach(() => {
  mockFetch("GET", /\/api\/teams/, {
    json: { items: TEAMS, total: 1, page: 1, page_size: 100 },
  });
  mockFetch("POST", /\/api\/projects$/, { json: CREATED });
});

function renderModal(onClose = vi.fn()) {
  return {
    onClose,
    ...renderWithQueryClient(<ProjectFormModal open onClose={onClose} />),
  };
}

describe("ProjectFormModal", () => {
  it("blocks a too-short name without posting", async () => {
    const { onClose } = renderModal();
    await userEvent.type(screen.getByLabelText(/Name/), "ab");
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));
    expect(
      screen.getByText("Name must be at least 3 characters."),
    ).toBeInTheDocument();
    expect(fetchCalls.filter((call) => call.method === "POST")).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("rejects a deadline before the start date", async () => {
    const { onClose } = renderModal();
    await userEvent.type(screen.getByLabelText(/Name/), "Website relaunch");
    fireEvent.change(screen.getByLabelText(/Start date/), { target: { value: "2026-03-01" } });
    fireEvent.change(screen.getByLabelText(/Deadline/), { target: { value: "2026-02-01" } });
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));
    expect(
      screen.getByText("Deadline cannot be before the start date."),
    ).toBeInTheDocument();
    expect(fetchCalls.filter((call) => call.method === "POST")).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("posts the trimmed payload with null optionals and closes on success", async () => {
    const { onClose } = renderModal();
    await userEvent.type(screen.getByLabelText(/Name/), "  Website relaunch  ");
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(lastPostBody()).toMatchObject({
      name: "Website relaunch",
      description: null,
      priority: "medium",
      team_id: null,
      start_date: null,
      deadline: null,
    });
  });

  it("sends the selected team id", async () => {
    const { onClose } = renderModal();
    await userEvent.type(screen.getByLabelText(/Name/), "Website relaunch");
    await userEvent.selectOptions(await screen.findByLabelText(/Team/), "3");
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(lastPostBody().team_id).toBe(3);
  });

  it("Cancel dismisses without posting", async () => {
    const { onClose } = renderModal();
    await userEvent.type(screen.getByLabelText(/Name/), "Website relaunch");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    expect(fetchCalls.filter((call) => call.method === "POST")).toHaveLength(0);
  });
});
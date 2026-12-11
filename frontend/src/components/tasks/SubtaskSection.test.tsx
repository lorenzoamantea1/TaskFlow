import { describe, expect, it } from "vitest";
import { createTestQueryClient, wrapperFor } from "@/test/utils";
import {  } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SubtaskSection } from "@/components/tasks/SubtaskSection";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import type { Subtask } from "@/types/api";

function subtaskFixture(overrides: Partial<Subtask> = {}): Subtask {
  return {
    id: 1,
    task_id: 4,
    title: "Write the migration",
    done: false,
    position: 1000,
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function renderSection(options: {
  items?: Subtask[];
  canEdit?: boolean;
} = {}) {
  const client = createTestQueryClient();
  mockFetch("GET", /\/api\/tasks\/4\/subtasks$/, {
    json: { items: options.items ?? [] },
  });
  mockFetch("POST", /\/api\/tasks\/4\/subtasks$/, {
    json: subtaskFixture({ id: 3, title: "Created item", position: 3000 }),
  });
  mockFetch("PATCH", /\/api\/tasks\/4\/subtasks\/\d+$/, {
    json: subtaskFixture({ id: 1, done: true }),
  });
  mockFetch("DELETE", /\/api\/tasks\/4\/subtasks\/\d+$/, { json: { ok: true } });

  const Wrapper = wrapperFor(client);
  return render(<SubtaskSection taskId={4} canEdit={options.canEdit ?? true} />, {
    wrapper: Wrapper,
  });
}

describe("SubtaskSection", () => {
  it("renders the checklist with a done/total progress indicator", async () => {
    renderSection({
      items: [
        subtaskFixture({ id: 1, title: "First", done: true }),
        subtaskFixture({ id: 2, title: "Second", done: false, position: 2000 }),
      ],
    });

    expect(await screen.findByText("First")).toBeInTheDocument();
    expect(screen.getByText("Second")).toBeInTheDocument();
    expect(screen.getByText("1/2 done")).toBeInTheDocument();
  });

  it("shows the subtle empty state when there are no subtasks", async () => {
    renderSection({ items: [] });
    expect(await screen.findByText("No subtasks yet.")).toBeInTheDocument();
    expect(screen.queryByText(/done/)).toBeNull();
  });

  it("adds a subtask on Enter and clears the input", async () => {
    const user = userEvent.setup();
    renderSection({ items: [] });

    const input = await screen.findByLabelText("Add subtask");
    await user.type(input, "New checklist item{Enter}");

    await waitFor(() => {
      const post = fetchCalls.find((call) => call.method === "POST");
      expect(post).toBeDefined();
      expect(post!.url).toMatch(/\/api\/tasks\/4\/subtasks$/);
      expect(JSON.parse(String(post!.body))).toEqual({ title: "New checklist item" });
    });
    // The cache patch appends the created row and the input clears.
    expect(await screen.findByText("Created item")).toBeInTheDocument();
    expect(input).toHaveValue("");
  });

  it("adds a subtask via the + button", async () => {
    const user = userEvent.setup();
    renderSection({ items: [] });

    const input = await screen.findByLabelText("Add subtask");
    await user.type(input, "Button item");
    await user.click(screen.getByRole("button", { name: /^Add$/ }));

    await waitFor(() => {
      expect(fetchCalls.some((call) => call.method === "POST")).toBe(true);
    });
    expect(await screen.findByText("Created item")).toBeInTheDocument();
  });

  it("toggles done via PATCH", async () => {
    const user = userEvent.setup();
    renderSection({
      items: [subtaskFixture({ id: 7, done: false, title: "First" })],
    });

    const checkbox = await screen.findByLabelText("Mark done: First");
    await user.click(checkbox);

    await waitFor(() => {
      const patch = fetchCalls.find((call) => call.method === "PATCH");
      expect(patch).toBeDefined();
      expect(patch!.url).toMatch(/\/api\/tasks\/4\/subtasks\/7$/);
      expect(JSON.parse(String(patch!.body))).toEqual({ done: true });
    });
  });

  it("deletes a subtask via DELETE and drops it from the list", async () => {
    const user = userEvent.setup();
    renderSection({
      items: [
        subtaskFixture({ id: 7, title: "Doomed" }),
        subtaskFixture({ id: 8, title: "Keeper", position: 2000 }),
      ],
    });

    await user.click(await screen.findByRole("button", { name: "Delete subtask: Doomed" }));

    // Audit-3 F7: deletion is confirmed first — nothing is sent until then.
    expect(fetchCalls.find((call) => call.method === "DELETE")).toBeUndefined();
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Delete this subtask?");
    await user.click(within(dialog).getByRole("button", { name: "Delete subtask" }));

    await waitFor(() => {
      const del = fetchCalls.find((call) => call.method === "DELETE");
      expect(del).toBeDefined();
      expect(del!.url).toMatch(/\/api\/tasks\/4\/subtasks\/7$/);
    });
    expect(await screen.findByText("Keeper")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Doomed")).toBeNull());
  });

  it("hides every write control for viewers", async () => {
    renderSection({
      items: [subtaskFixture({ id: 7 })],
      canEdit: false,
    });

    expect(await screen.findByText("Write the migration")).toBeInTheDocument();
    expect(screen.queryByLabelText("Add subtask")).toBeNull();
    expect(screen.queryByRole("button", { name: /Delete subtask/ })).toBeNull();
    expect(screen.getByRole("checkbox")).toBeDisabled();
  });
});
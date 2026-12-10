import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { McpView } from "@/components/mcp/McpView";
import { API_URL } from "@/services/api";
import { useToastStore } from "@/stores/toast";

/** Every tool the MCP server exposes — the page must document all of them. */
const ALL_TOOLS = [
  "taskflow_whoami",
  "get_overview",
  "list_activity",
  "list_projects",
  "get_project",
  "create_project",
  "update_project",
  "archive_project",
  "list_tasks",
  "get_task",
  "create_task",
  "update_task",
  "move_task",
  "delete_task",
  "duplicate_task",
  "list_comments",
  "add_comment",
  "list_subtasks",
  "add_subtask",
  "update_subtask",
  "list_teams",
  "create_team",
];

function mockClipboard(impl?: () => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn(impl ?? (async () => {})) },
  });
}

beforeEach(() => {
  useToastStore.getState().clear();
});

describe("McpView", () => {
  it("renders every setup section", () => {
    render(<McpView />);
    expect(
      screen.getByRole("heading", { name: "MCP server", level: 1 }),
    ).toBeInTheDocument();
    for (const section of [
      "How it works",
      "1 · Install & run",
      "2 · Connect your client",
      "3 · Environment variables",
      "Security notes",
    ]) {
      expect(
        screen.getByRole("heading", { name: section, level: 2 }),
      ).toBeInTheDocument();
    }
    expect(
      screen.getByRole("heading", {
        name: /4 · Tool reference \(22 tools\)/,
        level: 2,
      }),
    ).toBeInTheDocument();
  });

  it("documents all 22 tools", () => {
    render(<McpView />);
    for (const tool of ALL_TOOLS) {
      expect(screen.getByText(tool)).toBeInTheDocument();
    }
    expect(ALL_TOOLS).toHaveLength(22);
  });

  it("pre-fills this instance's API URL into the configs", () => {
    render(<McpView />);
    // The "How it works" chip shows the bare URL.
    expect(screen.getByText(API_URL)).toBeInTheDocument();
    // Install script + every harness config embeds it (6 blocks: install + 5 clients).
    const blocks = Array.from(document.querySelectorAll("pre"))
      .map((el) => el.textContent ?? "")
      .filter((text) => text.includes(API_URL));
    expect(blocks).toHaveLength(6);
    expect(blocks.join("")).toContain(`TASKFLOW_URL=${API_URL}`);
  });

  it("covers every supported harness", () => {
    render(<McpView />);
    for (const harness of [
      "Claude Desktop",
      "Claude Code",
      "DeepSeek Harness",
      "Pi",
      "Hermes",
    ]) {
      expect(
        screen.getByRole("heading", { name: harness, level: 3 }),
      ).toBeInTheDocument();
    }
  });

  it("copies a snippet to the clipboard and confirms via toast", async () => {
    const user = userEvent.setup();
    mockClipboard();
    render(<McpView />);

    // First code block = the install script.
    await user.click(
      screen.getAllByRole("button", { name: /^copy /i })[0],
    );

    await waitFor(() =>
      expect(
        useToastStore.getState().toasts.map((t) => t.title),
      ).toContain("Copied to clipboard"),
    );
    const writeText = navigator.clipboard.writeText as Mock;
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toContain("uv venv .venv");
  });

  it("surfaces an error toast when the clipboard is blocked", async () => {
    const user = userEvent.setup();
    mockClipboard(async () => {
      throw new Error("denied");
    });
    render(<McpView />);

    await user.click(
      screen.getAllByRole("button", { name: /^copy /i })[1],
    );

    await waitFor(() =>
      expect(
        useToastStore.getState().toasts.map((t) => t.title),
      ).toContain("Copy failed"),
    );
  });
});
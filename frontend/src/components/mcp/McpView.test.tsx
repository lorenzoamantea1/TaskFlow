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

/** Every harness the page documents a dropdown for. */
const HARNESS_NAMES = [
  "Claude Desktop",
  "Claude Code",
  "DeepSeek Harness",
  "Pi",
  "Hermes",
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

  it("pre-fills this instance's API URL into the configs", async () => {
    const user = userEvent.setup();
    render(<McpView />);
    // The "How it works" chip shows the bare URL.
    expect(screen.getByText(API_URL)).toBeInTheDocument();
    // Harness configs live behind dropdowns; open them all…
    for (const harness of HARNESS_NAMES) {
      await user.click(screen.getByRole("button", { name: new RegExp(harness) }));
    }
    // …then install script + every harness config embeds the URL (6 blocks).
    const blocks = Array.from(document.querySelectorAll("pre"))
      .map((el) => el.textContent ?? "")
      .filter((text) => text.includes(API_URL));
    expect(blocks).toHaveLength(6);
    expect(blocks.join("")).toContain(`TASKFLOW_URL=${API_URL}`);
  });

  it("covers every supported harness with a logo dropdown", () => {
    render(<McpView />);
    for (const harness of HARNESS_NAMES) {
      const trigger = screen.getByRole("button", { name: new RegExp(harness) });
      expect(trigger).toBeInTheDocument();
      expect(trigger).toHaveAttribute("aria-expanded", "false");
      // Each row carries that harness's logo.
      expect(trigger.querySelector("img")).not.toBeNull();
    }
    const logos = Array.from(document.querySelectorAll("img")).filter((img) =>
      img.getAttribute("src")?.startsWith("/mcp-logos/"),
    );
    expect(logos).toHaveLength(HARNESS_NAMES.length);
  });

  it("keeps harness configs collapsed until the row is opened", async () => {
    const user = userEvent.setup();
    render(<McpView />);
    expect(
      screen.queryByText(/failOnStartupError/),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: /DeepSeek Harness/ }),
    );
    // Blurb and code block both name the plugin once the row is open.
    expect(
      screen.getAllByText(/failOnStartupError/).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: /DeepSeek Harness/ }),
    ).toHaveAttribute("aria-expanded", "true");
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

    // Open a harness row first — collapsed configs carry no copy button.
    await user.click(
      screen.getByRole("button", { name: /Claude Desktop/ }),
    );
    await user.click(
      screen.getByRole("button", { name: /^copy claude_desktop_config/i }),
    );

    await waitFor(() =>
      expect(
        useToastStore.getState().toasts.map((t) => t.title),
      ).toContain("Copy failed"),
    );
  });
});
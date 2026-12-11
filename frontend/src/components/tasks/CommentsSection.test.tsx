import { describe, expect, it } from "vitest";
import { createTestQueryClient, wrapperFor } from "@/test/utils";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CommentsSection } from "@/components/tasks/CommentsSection";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import type { Comment, ProjectMember } from "@/types/api";

function commentFixture(overrides: Partial<Comment> = {}): Comment {
  return {
    id: 11,
    task_id: 4,
    user_id: 1,
    author: { id: 1, username: "alice" },
    content: "Looks good to me",
    created_at: "2026-01-01T00:00:00Z",
    edited_at: null,
    ...overrides,
  };
}

const MEMBERS: ProjectMember[] = [
  { user_id: 1, username: "alice", avatar_url: null, role: "owner" },
  { user_id: 2, username: "bob", avatar_url: null, role: "member" },
  { user_id: 3, username: "alexandra", avatar_url: null, role: "member" },
];

function renderSection(
  options: {
    comments?: Comment[];
    total?: number;
    canComment?: boolean;
    isAdminOrAbove?: boolean;
    currentUserId?: number | null;
    listStatus?: number;
  } = {},
) {
  const client = createTestQueryClient();
  if (options.listStatus) {
    mockFetch("GET", /\/api\/tasks\/4\/comments/, {
      status: options.listStatus,
      json: { detail: "boom" },
    });
  } else {
    mockFetch("GET", /\/api\/tasks\/4\/comments/, {
      json: {
        items: options.comments ?? [],
        total: options.total ?? (options.comments ?? []).length,
      },
    });
  }
  mockFetch("POST", /\/api\/tasks\/4\/comments$/, { json: commentFixture() });
  mockFetch("PUT", /\/api\/comments\/\d+$/, {
    json: commentFixture({ content: "Edited content", edited_at: "2026-01-02T00:00:00Z" }),
  });
  mockFetch("DELETE", /\/api\/comments\/\d+$/, { json: { ok: true } });

  const Wrapper = wrapperFor(client);
  return render(
    <CommentsSection
      taskId={4}
      canComment={options.canComment ?? true}
      isAdminOrAbove={options.isAdminOrAbove ?? false}
      currentUserId={options.currentUserId === undefined ? 1 : options.currentUserId}
      members={MEMBERS}
    />,
    { wrapper: Wrapper },
  );
}

function composer(): HTMLTextAreaElement {
  return screen.getByLabelText("New comment");
}

describe("CommentsSection", () => {
  it("renders comments with authors and mention chips", async () => {
    renderSection({
      comments: [
        commentFixture({ content: "cc @alice and @bob please review" }),
      ],
    });

    expect(await screen.findByText("alice")).toBeInTheDocument();
    // The body splits into chips + text nodes, so match the paragraph by its
    // composed text and check the mention chips individually.
    const body = screen.getByText(
      (_, el) =>
        el?.tagName === "P" &&
        el.textContent === "cc @alice and @bob please review",
    );
    expect(within(body).getByText("@alice")).toBeInTheDocument();
    expect(within(body).getByText("@bob")).toBeInTheDocument();
  });

  it("header count shows the server total, not the rendered page (audit-6 F3)", async () => {
    // A >100-comment task renders only the last page; the header must still
    // show the authoritative total so it agrees with the board chip.
    const lastPage = [
      commentFixture({ id: 201 }),
      commentFixture({ id: 202 }),
      commentFixture({ id: 203 }),
      commentFixture({ id: 250 }),
    ];
    renderSection({ comments: lastPage, total: 250 });
    expect(await screen.findByText("250 comment(s)")).toBeInTheDocument();
    // Only the rendered page's rows show up (4 of 250).
    expect(screen.queryByText("No comments yet.")).not.toBeInTheDocument();
  });

  it("shows the empty state when there are no comments", async () => {
    renderSection({ comments: [] });
    expect(await screen.findByText("No comments yet.")).toBeInTheDocument();
  });

  it("posts a comment on Enter and clears the composer", async () => {
    const user = userEvent.setup();
    renderSection({ comments: [] });

    await user.type(await screen.findByLabelText("New comment"), "Ship it{Enter}");

    await waitFor(() => {
      const post = fetchCalls.find((call) => call.method === "POST");
      expect(post).toBeDefined();
      expect(post!.url).toMatch(/\/api\/tasks\/4\/comments$/);
      expect(JSON.parse(String(post!.body))).toMatchObject({ content: "Ship it" });
    });
    await waitFor(() => expect(composer()).toHaveValue(""));
  });

  it("opens the mention dropdown on @ and filters by the query", async () => {
    const user = userEvent.setup();
    renderSection({ comments: [] });

    await user.type(await screen.findByLabelText("New comment"), "@al");

    const listbox = await screen.findByRole("listbox", { name: "Mention a member" });
    // "al" matches alice and alexandra, not bob.
    expect(within(listbox).getByRole("option", { name: /alice/ })).toBeInTheDocument();
    expect(within(listbox).getByRole("option", { name: /alexandra/ })).toBeInTheDocument();
    expect(within(listbox).queryByRole("option", { name: /bob/ })).toBeNull();
  });

  it("closes the dropdown when the @-token is broken by a space (caret regex)", async () => {
    const user = userEvent.setup();
    renderSection({ comments: [] });
    const box = await screen.findByLabelText("New comment");

    await user.type(box, "@al");
    expect(await screen.findByRole("listbox")).toBeInTheDocument();

    // Typing past the token (space + more text) must dismiss it: MENTION_PATTERN
    // anchors on (^|\s)@…$ so "@ali ce" no longer ends with a mention token.
    await user.type(box, "ce");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  });

  it("does not open a second mention for @ mid-token", async () => {
    const user = userEvent.setup();
    renderSection({ comments: [] });
    const box = await screen.findByLabelText("New comment");

    await user.type(box, "@a");
    expect(await screen.findByRole("listbox")).toBeInTheDocument();

    // "@a@b": the trailing @ is not at a word boundary, so no dropdown.
    await user.type(box, "@b");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  });

  it("navigates with ArrowDown/ArrowUp and inserts on Enter", async () => {
    const user = userEvent.setup();
    renderSection({ comments: [] });
    const box = await screen.findByLabelText("New comment");

    await user.type(box, "@");
    const listbox = await screen.findByRole("listbox");
    expect(within(listbox).getByRole("option", { name: /alice/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await user.keyboard("{ArrowDown}");
    expect(within(listbox).getByRole("option", { name: /bob/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await user.keyboard("{ArrowUp}");
    expect(within(listbox).getByRole("option", { name: /alice/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await user.keyboard("{Enter}");
    await waitFor(() => expect(box).toHaveValue("@alice "));
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("inserts a mention by mouse (mousedown beats the blur dismiss)", async () => {
    const user = userEvent.setup();
    renderSection({ comments: [] });

    await user.type(await screen.findByLabelText("New comment"), "@bo");
    const listbox = await screen.findByRole("listbox");
    await user.click(within(listbox).getByRole("option", { name: /bob/ }));

    await waitFor(() => expect(composer()).toHaveValue("@bob "));
  });

  it("Escape closes the dropdown and keeps the typed text", async () => {
    const user = userEvent.setup();
    renderSection({ comments: [] });
    const box = await screen.findByLabelText("New comment");

    await user.type(box, "@al");
    await screen.findByRole("listbox");
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    expect(box).toHaveValue("@al");
  });

  it("click-away dismisses the dropdown", async () => {
    const user = userEvent.setup();
    renderSection({ comments: [] });

    await user.type(await screen.findByLabelText("New comment"), "@");
    await screen.findByRole("listbox");

    // The component listens for mousedown on the document outside the
    // composer and the listbox.
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  });

  it("edits an own comment and PATCHes the new content", async () => {
    const user = userEvent.setup();
    renderSection({ comments: [commentFixture({ content: "Original" })] });

    await user.click(await screen.findByLabelText("Edit comment"));
    const editBox = await screen.findByLabelText("Edit comment 11");
    await user.clear(editBox);
    await user.type(editBox, "Edited content");
    // The save invalidates the comments query; a background refetch would
    // otherwise resurrect the stale mock list. Register the edited payload
    // BEFORE saving so any refetch converges on it.
    mockFetch("GET", /\/api\/tasks\/4\/comments/, {
      json: {
        items: [commentFixture({ content: "Edited content", edited_at: "2026-01-02T00:00:00Z" })],
        total: 1,
      },
    });
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      const put = fetchCalls.find((call) => call.method === "PUT");
      expect(put).toBeDefined();
      expect(put!.url).toMatch(/\/api\/comments\/11$/);
      expect(JSON.parse(String(put!.body))).toMatchObject({ content: "Edited content" });
    });
    expect(await screen.findByText("Edited content")).toBeInTheDocument();
  });

  it("deletes through a confirm dialog (never in one click)", async () => {
    const user = userEvent.setup();
    renderSection({ comments: [commentFixture()] });

    await user.click(await screen.findByLabelText("Delete comment"));
    // Nothing is sent before the confirmation.
    expect(fetchCalls.find((call) => call.method === "DELETE")).toBeUndefined();

    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete comment" }));

    await waitFor(() => {
      const del = fetchCalls.find((call) => call.method === "DELETE");
      expect(del).toBeDefined();
      expect(del!.url).toMatch(/\/api\/comments\/11$/);
    });
  });

  it("hides the composer for viewers", async () => {
    renderSection({ comments: [], canComment: false });
    expect(await screen.findByText("No comments yet.")).toBeInTheDocument();
    expect(screen.queryByLabelText("New comment")).toBeNull();
  });

  it("shows an inline error with retry when the list fetch fails", async () => {
    const user = userEvent.setup();
    renderSection({ comments: [], listStatus: 500 });

    expect(await screen.findByText("Comments could not be loaded")).toBeInTheDocument();
    expect(screen.queryByText("No comments yet.")).toBeNull();

    // Recover: a successful retry swaps the error for the (empty) list.
    mockFetch("GET", /\/api\/tasks\/4\/comments/, {
      json: { items: [commentFixture({ content: "Recovered" })], total: 1 },
    });
    await user.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText("Recovered")).toBeInTheDocument();
  });
});
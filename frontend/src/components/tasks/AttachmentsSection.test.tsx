import { describe, expect, it } from "vitest";
import { createTestQueryClient, wrapperFor } from "@/test/utils";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AttachmentsSection } from "@/components/tasks/AttachmentsSection";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import { useToastStore } from "@/stores/toast";
import type { Attachment } from "@/types/api";

function attachmentFixture(overrides: Partial<Attachment> = {}): Attachment {
  return {
    id: 21,
    task_id: 4,
    uploaded_by: 1,
    uploader: { id: 1, username: "alice" },
    filename: "notes.txt",
    mime_type: "text/plain",
    file_size: 2048,
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function renderSection(
  options: {
    items?: Attachment[];
    canUpload?: boolean;
    isAdminOrAbove?: boolean;
    currentUserId?: number | null;
    listStatus?: number;
  } = {},
) {
  const client = createTestQueryClient();
  if (options.listStatus) {
    mockFetch("GET", /\/api\/tasks\/4\/attachments/, {
      status: options.listStatus,
      json: { detail: "boom" },
    });
  } else {
    mockFetch("GET", /\/api\/tasks\/4\/attachments/, {
      json: { items: options.items ?? [] },
    });
  }
  mockFetch("POST", /\/api\/tasks\/4\/attachments$/, {
    json: attachmentFixture({ id: 22, filename: "fresh.txt", file_size: 1024 }),
  });
  mockFetch("DELETE", /\/api\/attachments\/\d+$/, { json: { ok: true } });

  const Wrapper = wrapperFor(client);
  return render(
    <AttachmentsSection
      taskId={4}
      canUpload={options.canUpload ?? true}
      isAdminOrAbove={options.isAdminOrAbove ?? false}
      currentUserId={options.currentUserId === undefined ? 1 : options.currentUserId}
    />,
    { wrapper: Wrapper },
  );
}

describe("AttachmentsSection", () => {
  it("renders attachment rows with size and uploader", async () => {
    renderSection({ items: [attachmentFixture()] });

    expect(await screen.findByText("notes.txt")).toBeInTheDocument();
    expect(screen.getByText(/alice/)).toBeInTheDocument();
    // 2048 bytes renders through formatFileSize — assert the KB shape.
    expect(screen.getByText(/2\.0 KB|2 KB/)).toBeInTheDocument();
  });

  it("shows the empty state with an inline upload", async () => {
    renderSection({ items: [] });
    expect(await screen.findByText("No attachments yet.")).toBeInTheDocument();
    // The slim empty state carries its own inline upload control (a label +
    // hidden file input, not a button).
    expect(screen.getByText("Upload")).toBeInTheDocument();
    expect(
      document.querySelector('input[type="file"]'),
    ).not.toBeNull();
  });

  it("uploads a valid file and appends the returned row", async () => {
    const { container } = renderSection({ items: [] });

    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input).not.toBeNull();
    fireEvent.change(input!, {
      target: {
        files: [new File(["hello world"], "fresh.txt", { type: "text/plain" })],
      },
    });

    await waitFor(() => {
      const post = fetchCalls.find((call) => call.method === "POST");
      expect(post).toBeDefined();
      expect(post!.url).toMatch(/\/api\/tasks\/4\/attachments$/);
    });
    expect(await screen.findByText("fresh.txt")).toBeInTheDocument();
  });

  it("rejects unsupported file types client-side (no request sent)", async () => {
    useToastStore.getState().clear();
    const { container } = renderSection({ items: [] });

    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    fireEvent.change(input!, {
      target: {
        files: [new File(["MZ"], "installer.exe", { type: "application/octet-stream" })],
      },
    });

    // validateAttachment throws before the network — nothing is posted and a
    // toast surfaces the reason (the Toaster isn't mounted in this harness,
    // so assert on the store).
    await waitFor(() => {
      const messages = useToastStore
        .getState()
        .toasts.map((t) => `${t.title} ${t.description ?? ""}`);
      expect(messages.join(" ")).toMatch(/not supported/i);
    });
    expect(fetchCalls.find((call) => call.method === "POST")).toBeUndefined();
  });

  it("deletes through a confirm dialog and drops the row", async () => {
    const user = userEvent.setup();
    renderSection({ items: [attachmentFixture()] });

    await user.click(await screen.findByLabelText("Delete notes.txt"));
    // Irreversible action — nothing is sent before the confirmation.
    expect(fetchCalls.find((call) => call.method === "DELETE")).toBeUndefined();

    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: /delete/i }),
    );

    await waitFor(() => {
      const del = fetchCalls.find((call) => call.method === "DELETE");
      expect(del).toBeDefined();
      expect(del!.url).toMatch(/\/api\/attachments\/21$/);
    });
    await waitFor(() => expect(screen.queryByText("notes.txt")).toBeNull());
  });

  it("hides upload and delete for a viewer who uploaded nothing", async () => {
    renderSection({
      items: [attachmentFixture({ uploaded_by: 2, uploader: { id: 2, username: "bob" } })],
      canUpload: false,
      isAdminOrAbove: false,
      currentUserId: 1,
    });

    expect(await screen.findByText("notes.txt")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /upload/i })).toBeNull();
    expect(screen.queryByLabelText("Delete notes.txt")).toBeNull();
  });

  it("shows delete for an admin even on someone else's attachment", async () => {
    renderSection({
      items: [attachmentFixture({ uploaded_by: 2, uploader: { id: 2, username: "bob" } })],
      isAdminOrAbove: true,
      currentUserId: 1,
    });

    expect(await screen.findByLabelText("Delete notes.txt")).toBeInTheDocument();
  });

  it("shows an inline error with retry when the list fetch fails", async () => {
    const user = userEvent.setup();
    renderSection({ listStatus: 500 });

    expect(
      await screen.findByText("Attachments could not be loaded"),
    ).toBeInTheDocument();
    expect(screen.queryByText("No attachments yet.")).toBeNull();

    mockFetch("GET", /\/api\/tasks\/4\/attachments/, {
      json: { items: [attachmentFixture({ filename: "recovered.txt" })] },
    });
    await user.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText("recovered.txt")).toBeInTheDocument();
  });
});
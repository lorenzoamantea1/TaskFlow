"use client";

import { useState } from "react";
import { Download, Paperclip, Trash2, Upload } from "lucide-react";
import { SectionCard } from "@/components/shell/Blocks";
import { ConfirmDialog } from "@/components/ui/Modal";
import { InlineError } from "@/components/ui/States";
import { Icon } from "@/components/ui/Icon";
import {
  useAttachments,
  useDeleteAttachment,
  useUploadAttachment,
} from "@/hooks/useTaskDetail";
import { ApiError, downloadAttachmentFile } from "@/services/api";
import { toast } from "@/stores/toast";
import type { Attachment } from "@/types/api";
import { formatRelative } from "@/utils/dates";
import { formatFileSize } from "@/utils/files";

export function AttachmentsSection({
  taskId,
  canUpload: allowed,
  isAdminOrAbove,
  currentUserId,
}: {
  taskId: number;
  canUpload: boolean;
  isAdminOrAbove: boolean;
  currentUserId: number | null;
}) {
  const attachmentsQuery = useAttachments(taskId);
  const upload = useUploadAttachment(taskId);
  const removeAttachment = useDeleteAttachment(taskId);
  const [downloading, setDownloading] = useState<number | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const download = async (attachment: Attachment) => {
    setDownloading(attachment.id);
    try {
      await downloadAttachmentFile(attachment);
    } catch (error) {
      toast.error(
        "Download failed",
        error instanceof ApiError ? error.message : "Please try again.",
      );
    } finally {
      setDownloading(null);
    }
  };

  // Batch 6 §9: while the upload mutation is in flight the label becomes a
  // disabled "Uploading…" indicator — a file picker mid-upload would queue a
  // second mutation on top of the first.
  // The idle label carries a focus-within ring: the file input is sr-only but
  // tabbable, and every other control in the app shows a focus ring
  // (audit-6 F6).
  const uploadButton = allowed ? (
    upload.isPending ? (
      <span
        aria-busy="true"
        className="btn btn-secondary cursor-wait opacity-70"
      >
        <Icon icon={Upload} className="h-4 w-4" />
        Uploading…
      </span>
    ) : (
      <label className="btn btn-secondary cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
        <Icon icon={Upload} className="h-4 w-4" />
        Upload
        <input
          type="file"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) upload.mutate(file);
            event.target.value = "";
          }}
        />
      </label>
    )
  ) : undefined;

  const attachments = attachmentsQuery.data ?? [];
  const isEmpty =
    attachmentsQuery.data !== undefined && attachments.length === 0;

  return (
    <SectionCard
      title="Attachments"
      description="Up to 10 MiB — pdf, images, text, archives."
      // The slim empty state carries its own inline Upload, so the header
      // action only shows when there is something to upload next to.
      actions={isEmpty || attachmentsQuery.isError ? undefined : uploadButton}
    >
      {attachmentsQuery.isError ? (
        /* A failed fetch must be distinguishable from "no attachments yet"
           (audit-3 F8) — same treatment SubtaskSection already has. */
        <InlineError
          title="Attachments could not be loaded"
          message={
            attachmentsQuery.error instanceof ApiError
              ? attachmentsQuery.error.message
              : undefined
          }
          onRetry={() => void attachmentsQuery.refetch()}
          retrying={attachmentsQuery.isFetching}
        />
      ) : (
        <>
          {isEmpty && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-line-strong px-3 py-2">
              <p className="text-ui text-ink-3">No attachments yet.</p>
              {uploadButton}
            </div>
          )}
          <ul className="divide-y divide-line">
            {attachments.map((attachment) => (
              <li key={attachment.id} className="flex items-center gap-3 py-2">
                <Icon
                  icon={Paperclip}
                  className="h-4 w-4 shrink-0 text-ink-3"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-ui font-medium text-ink-1">
                    {attachment.filename}
                  </p>
                  <p className="text-caption text-ink-3">
                    <span className="num">
                      {formatFileSize(attachment.file_size)}
                    </span>{" "}
                    · {attachment.uploader.username} ·{" "}
                    {formatRelative(attachment.created_at)}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost h-7 w-7 p-0"
                  aria-label={`Download ${attachment.filename}`}
                  disabled={downloading === attachment.id}
                  onClick={() => void download(attachment)}
                >
                  <Icon icon={Download} className="h-4 w-4" />
                </button>
                {(attachment.uploaded_by === currentUserId ||
                  isAdminOrAbove) && (
                  <button
                    type="button"
                    className="btn btn-ghost h-7 w-7 p-0 text-ink-3 hover:text-danger-text"
                    aria-label={`Delete ${attachment.filename}`}
                    onClick={() => setConfirmDeleteId(attachment.id)}
                  >
                    <Icon icon={Trash2} className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      <ConfirmDialog
        open={confirmDeleteId !== null}
        title="Delete this attachment?"
        description="The file is removed for everyone."
        confirmLabel="Delete attachment"
        busy={pendingDeleteId !== null}
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={() => {
          if (confirmDeleteId === null) return;
          const id = confirmDeleteId;
          setPendingDeleteId(id);
          removeAttachment.mutate(id, {
            onSettled: () => {
              setPendingDeleteId(null);
              setConfirmDeleteId(null);
            },
          });
        }}
      />
    </SectionCard>
  );
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { SectionCard } from "@/components/shell/Blocks";
import { ConfirmDialog } from "@/components/ui/Modal";
import { InlineError } from "@/components/ui/States";
import { Icon } from "@/components/ui/Icon";
import { Avatar } from "@/components/ui/Avatar";
import {
  useAddComment,
  useComments,
  useDeleteComment,
  useUpdateComment,
} from "@/hooks/useTaskDetail";

import { ApiError } from "@/services/api";
import type { Comment, ProjectMember } from "@/types/api";
import { formatRelative } from "@/utils/dates";
import { pluralize } from "@/utils/labels";
import { cn } from "@/utils/cn";

function CommentBody({ content }: { content: string }) {
  const parts = content.split(/(@[A-Za-z0-9_.-]+)/g);
  return (
    <p className="whitespace-pre-wrap text-body text-ink-1">
      {parts.map((part, index) =>
        /^@[A-Za-z0-9_.-]+$/.test(part) ? (
          <span
            key={index}
            className="rounded-sm bg-accent-soft px-1 font-medium text-accent-strong"
          >
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </p>
  );
}

/** How many mention suggestions to show at once. */
const MENTION_LIMIT = 8;

/** The "@query" token immediately before the caret, if any. */
const MENTION_PATTERN = /(^|\s)@([A-Za-z0-9_.-]*)$/;

interface MentionState {
  /** Index of the "@" that opened the dropdown. */
  at: number;
  /** Text typed after the "@" (may be empty). */
  query: string;
}

export function CommentsSection({
  taskId,
  canComment: allowed,
  isAdminOrAbove,
  currentUserId,
  members,
}: {
  taskId: number;
  canComment: boolean;
  isAdminOrAbove: boolean;
  currentUserId: number | null;
  members: ProjectMember[];
}) {
  const commentsQuery = useComments(taskId);
  const addComment = useAddComment(taskId);
  const deleteComment = useDeleteComment(taskId);
  const [draft, setDraft] = useState("");
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // Batch 6 §2: @mention autocomplete over the project's members.
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [mention, setMention] = useState<MentionState | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);

  // Batch 6 §3: inline comment editing (own comment, or admin+ on any).
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const updateComment = useUpdateComment(taskId);

  const mentionCandidates = useMemo(() => {
    if (!mention) return [];
    const needle = mention.query.toLowerCase();
    return members
      .filter((member) => member.username.toLowerCase().includes(needle))
      .slice(0, MENTION_LIMIT);
  }, [mention, members]);

  // Click-away dismisses the dropdown (Escape is handled in the keydown flow).
  useEffect(() => {
    if (!mention) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (composerRef.current?.contains(target)) return;
      if (document.getElementById("comment-mention-listbox")?.contains(target))
        return;
      setMention(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [mention]);

  const syncMention = (value: string, caret: number) => {
    const match = MENTION_PATTERN.exec(value.slice(0, caret));
    if (match) {
      setMention({ at: caret - match[2].length - 1, query: match[2] });
      setMentionIndex(0);
    } else {
      setMention(null);
    }
  };

  const insertMention = (username: string) => {
    if (!mention) return;
    const textarea = composerRef.current;
    // Clamp: `mention.at` is captured on change, but the caret can move
    // afterwards (arrow keys, click). Left of the "@", splicing with the raw
    // caret would duplicate the draft (audit-4 F-P3-4).
    const caret = Math.max(textarea?.selectionStart ?? draft.length, mention.at);
    const before = draft.slice(0, mention.at);
    const after = draft.slice(caret);
    const inserted = `@${username} `;
    const next = `${before}${inserted}${after}`;
    setDraft(next);
    setMention(null);
    // Restore focus and park the caret after the inserted token once React
    // has re-rendered the controlled textarea (a timeout lands after the
    // commit; setting the range earlier would be wiped by the value update).
    window.setTimeout(() => {
      const position = before.length + inserted.length;
      textarea?.focus();
      textarea?.setSelectionRange(position, position);
    }, 0);
  };

  const submitDraft = () => {
    const trimmed = draft.trim();
    if (!trimmed || addComment.isPending) return;
    addComment.mutate(trimmed, { onSuccess: () => setDraft("") });
  };

  const startEditing = (comment: Comment) => {
    setEditingId(comment.id);
    setEditDraft(comment.content);
  };

  const saveEdit = (id: number) => {
    const trimmed = editDraft.trim();
    if (!trimmed || updateComment.isPending) return;
    updateComment.mutate(
      { id, content: trimmed },
      { onSuccess: () => setEditingId(null) },
    );
  };

  const mentionOpen = mention !== null && mentionCandidates.length > 0;

  return (
    <SectionCard
      title="Comments"
      // Gate on data !== undefined: a fresh load must not flash "0 comment(s)"
      // (and the error branch must not sit behind a zero count) — audit-4 F-P3-9.
      description={
        commentsQuery.data !== undefined
          ? pluralize(commentsQuery.data.total, "comment")
          : undefined
      }
    >
      {commentsQuery.isError ? (
        /* A failed fetch must be distinguishable from "no comments yet"
           (audit-3 F8) — same treatment SubtaskSection already has. */
        <InlineError
          title="Comments could not be loaded"
          message={
            commentsQuery.error instanceof ApiError
              ? commentsQuery.error.message
              : undefined
          }
          onRetry={() => void commentsQuery.refetch()}
          retrying={commentsQuery.isFetching}
        />
      ) : (commentsQuery.data?.items ?? []).length === 0 ? (
        <p className="py-2 text-ui text-ink-3">No comments yet.</p>
      ) : (
        <ul>
          {(commentsQuery.data?.items ?? []).map((comment) => (
            <li
              key={comment.id}
              className="group/comment flex min-h-10 items-start gap-3 border-b border-line py-2.5 last:border-b-0"
            >
              <Avatar
                name={comment.author.username}
                avatarUrl={comment.author.avatar_url}
                size="sm"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <p className="truncate text-ui font-semibold text-ink-1">
                    {comment.author.username}
                  </p>
                  <p className="num ml-auto whitespace-nowrap text-micro text-ink-3">
                    {formatRelative(comment.created_at)}
                    {comment.edited_at && (
                      <span className="ml-1" title="This comment was edited">
                        · edited
                      </span>
                    )}
                  </p>
                </div>
                <div className="mt-0.5">
                  {editingId === comment.id ? (
                    <div className="space-y-2">
                      <textarea
                        aria-label={`Edit comment ${comment.id}`}
                        maxLength={10000}
                        value={editDraft}
                        onChange={(event) => setEditDraft(event.target.value)}
                        className="min-h-16 w-full resize-y rounded-md border border-line-strong bg-surface-2 px-2.5 py-1.5 text-body text-ink-1 outline-none focus:border-accent focus:bg-surface focus:ring-2 focus:ring-accent/25"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={
                            !editDraft.trim() || updateComment.isPending
                          }
                          onClick={() => saveEdit(comment.id)}
                        >
                          {updateComment.isPending ? "Saving…" : "Save"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => setEditingId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <CommentBody content={comment.content} />
                  )}
                </div>
              </div>
              {(comment.user_id === currentUserId || isAdminOrAbove) &&
                editingId !== comment.id && (
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      className="btn btn-ghost h-7 w-7 p-0 text-ink-3 opacity-0 transition-opacity focus-visible:opacity-100 group-hover/comment:opacity-100"
                      aria-label="Edit comment"
                      onClick={() => startEditing(comment)}
                    >
                      <Icon icon={Pencil} className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost h-7 w-7 shrink-0 p-0 text-ink-3 hover:text-danger-text"
                      aria-label="Delete comment"
                      onClick={() => setConfirmDeleteId(comment.id)}
                    >
                      <Icon icon={Trash2} className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
            </li>
          ))}
        </ul>
      )}

      {allowed ? (
        <form
          className="relative mt-4 rounded-md border border-line-strong bg-surface transition-colors focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25"
          onSubmit={(event) => {
            event.preventDefault();
            if (mentionOpen) return;
            submitDraft();
          }}
        >
          {mentionOpen && mention && (
            <div
              id="comment-mention-listbox"
              role="listbox"
              aria-label="Mention a member"
              className="animate-menu-in absolute bottom-full left-2 z-30 mb-1.5 w-56 origin-bottom-left overflow-hidden rounded-lg border border-line bg-surface p-1 shadow-e2"
            >
              {mentionCandidates.map((member, index) => (
                <button
                  key={member.user_id}
                  type="button"
                  role="option"
                  // audit-8 a11y P2-4: options stay out of the tab order —
                  // arrow keys on the textarea drive the active descendant
                  // (Tab would walk focus out of the activedescendant flow).
                  tabIndex={-1}
                  id={`comment-mention-option-${index}`}
                  aria-selected={index === mentionIndex}
                  className={cn(
                    "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-ui transition-colors",
                    index === mentionIndex
                      ? "bg-surface-2 text-ink-1"
                      : "text-ink-2 hover:bg-surface-2 hover:text-ink-1",
                  )}
                  onMouseEnter={() => setMentionIndex(index)}
                  onMouseDown={(event) => {
                    // mousedown (not click): beat the composer blur/dismiss.
                    event.preventDefault();
                    insertMention(member.username);
                  }}
                >
                  <Avatar
                    name={member.username}
                    avatarUrl={member.avatar_url}
                    size="xs"
                  />
                  <span className="truncate">@{member.username}</span>
                </button>
              ))}
            </div>
          )}
          <textarea
            ref={composerRef}
            aria-label="New comment"
            maxLength={10000}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              syncMention(
                event.target.value,
                event.target.selectionStart ?? event.target.value.length,
              );
            }}
            onKeyDown={(event) => {
              if (mentionOpen && mention) {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setMentionIndex(
                    (current) => (current + 1) % mentionCandidates.length,
                  );
                  return;
                }
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setMentionIndex(
                    (current) =>
                      (current - 1 + mentionCandidates.length) %
                      mentionCandidates.length,
                  );
                  return;
                }
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  insertMention(
                    mentionCandidates[mentionIndex]?.username ?? "",
                  );
                  return;
                }
                if (event.key === "Escape" || event.key === "Tab") {
                  setMention(null);
                  return;
                }
              }
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                submitDraft();
              }
            }}
            // audit-8 a11y P2-3: combobox semantics for the @mention
            // activedescendant listbox.
            role="combobox"
            aria-expanded={mentionOpen}
            aria-controls={mentionOpen ? "comment-mention-listbox" : undefined}
            aria-activedescendant={
              mentionOpen ? `comment-mention-option-${mentionIndex}` : undefined
            }
            placeholder="Write a comment… (type @ to mention)"
            className="min-h-20 w-full resize-y rounded-md bg-transparent px-3 py-2 text-body text-ink-1 outline-none placeholder:text-ink-3"
          />
          <div className="flex items-center justify-between gap-2 px-2 pb-2">
            <span className="text-caption text-ink-3">Enter to send</span>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={addComment.isPending || !draft.trim()}
            >
              {addComment.isPending ? "Posting…" : "Comment"}
            </button>
          </div>
        </form>
      ) : (
        <p className="mt-4 text-ui text-ink-3">Only members can comment.</p>
      )}

      <ConfirmDialog
        open={confirmDeleteId !== null}
        title="Delete this comment?"
        description="The comment is removed for everyone."
        confirmLabel="Delete comment"
        busy={pendingDeleteId !== null}
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={() => {
          if (confirmDeleteId === null) return;
          const id = confirmDeleteId;
          setPendingDeleteId(id);
          deleteComment.mutate(id, {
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

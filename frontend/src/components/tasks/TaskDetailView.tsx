"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Copy, Download, Paperclip, Pencil, Trash2, Upload } from "lucide-react";
import { SectionCard } from "@/components/shell/Blocks";
import { ConfirmDialog } from "@/components/ui/Modal";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { Input, Select, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Menu } from "@/components/ui/Menu";
import { TagInput } from "@/components/ui/TagInput";
import { RichText } from "@/components/ui/RichText";
import { Avatar } from "@/components/ui/Avatar";
import { SubtaskSection } from "@/components/tasks/SubtaskSection";
import { useProject } from "@/hooks/useProjects";
import { useDeleteTask, useDuplicateTask, useTask, useUpdateTask } from "@/hooks/useTasks";
import {
  useAddComment,
  useAttachments,
  useComments,
  useDeleteAttachment,
  useDeleteComment,
  useUploadAttachment,
} from "@/hooks/useTaskDetail";
import { useAuthStore } from "@/stores/auth";
import { toast } from "@/stores/toast";
import { ApiError, api, downloadAttachmentFile } from "@/services/api";
import { queryKeys } from "@/services/queryKeys";
import {
  effectiveProjectRole,
  canComment,
  canEditTasks,
  canManageContent,
  canUpload,
} from "@/utils/rbac";
import { COLUMN_TITLES } from "@/utils/kanban";
import { formatFileSize } from "@/utils/files";
import { formatDateTime, formatRelative } from "@/utils/dates";
import {
  PRIORITIES,
  TASK_STATUSES,
  type Attachment,
  type Comment,
  type Priority,
  type ProjectMember,
  type TaskStatus,
} from "@/types/api";
import { PRIORITY_DOT, PRIORITY_LABELS, STATUS_DOT } from "@/utils/labels";
import { cn } from "@/utils/cn";

export function TaskDetailView() {
  // Route is /projects/[id]/tasks/[taskId]: useParams keys are the dynamic
  // segment names, so the project segment arrives as `id`. Links and the
  // post-delete redirect use task.project_id instead (IMPROVEMENT_PLAN 1.2).
  const params = useParams<{ id: string; taskId: string }>();
  const taskId = Number(params.taskId);

  const taskQuery = useTask(Number.isFinite(taskId) ? taskId : null);

  if (taskQuery.isLoading) {
    return (
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-4">
          <Skeleton className="h-7 w-2/3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
        <div className="space-y-4">
          <div className="card p-4">
            <Skeleton className="h-4 w-24" />
            <div className="mt-4 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-8 w-full" />
              ))}
            </div>
          </div>
          <div className="card p-4">
            <Skeleton className="h-4 w-20" />
            <div className="mt-4 space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-5 w-full" />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (taskQuery.isError || !taskQuery.data) {
    return (
      <ErrorState
        title="Task unavailable"
        message={
          taskQuery.error instanceof ApiError
            ? taskQuery.error.status === 404 || taskQuery.error.status === 403
              ? "This task does not exist or you do not have access."
              : taskQuery.error.message
            : undefined
        }
        onRetry={() => void taskQuery.refetch()}
        retrying={taskQuery.isFetching}
      />
    );
  }

  return <TaskWorkspace key={taskQuery.data.id} task={taskQuery.data} />;
}

function TaskWorkspace({ task }: { task: import("@/types/api").Task }) {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const projectQuery = useProject(task.project_id);
  const project = projectQuery.data;
  const role = effectiveProjectRole(project, user?.id);

  const update = useUpdateTask(task.id);
  const remove = useDeleteTask(task.project_id);
  const duplicate = useDuplicateTask();

  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? "");
  const [tags, setTags] = useState<string[]>(task.tags);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [editingDescription, setEditingDescription] = useState(false);
  const [editingTags, setEditingTags] = useState(false);

  // Invariant: each form field mirrors the server copy until the user edits
  // it. Realtime task updates (new object identity from the cache) resync
  // ONLY fields whose local value still equals the last server value we saw —
  // a dirty-ed field keeps the user's text, so a stale "Save" can never
  // silently overwrite a teammate's change, and untouched fields never keep
  // showing pre-update data.
  const syncedRef = useRef({
    title: task.title,
    description: task.description ?? "",
    tags: task.tags,
  });
  useEffect(() => {
    const prev = syncedRef.current;
    const next = {
      title: task.title,
      description: task.description ?? "",
      tags: task.tags,
    };
    syncedRef.current = next;
    setTitle((current) => (current === prev.title ? next.title : current));
    setDescription((current) => (current === prev.description ? next.description : current));
    setTags((current) =>
      JSON.stringify(current) === JSON.stringify(prev.tags) ? next.tags : current,
    );
  }, [task]);

  const titleDirty = title !== task.title && title.trim().length >= 3;
  // Batch 6 §9: below the 3-char minimum the Save button would silently
  // vanish (titleDirty stays false) — surface a hint instead.
  const titleTooShort = title.trim().length < 3;
  const descriptionDirty = (description || null) !== task.description;
  const tagsDirty =
    JSON.stringify([...tags].sort()) !== JSON.stringify([...task.tags].sort());
  const canEdit = canEditTasks(role);
  const assignee = (project?.members ?? []).find(
    (member) => member.user_id === task.assigned_user_id,
  );

  return (
    <>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <nav className="text-micro text-ink-3">
          <Link href="/projects" className="hover:text-accent-strong">
            Projects
          </Link>
          <span className="mx-1">/</span>
          <Link href={`/projects/${task.project_id}`} className="hover:text-accent-strong">
            {project?.name ?? "Project"}
          </Link>
          <span className="mx-1">/</span>
          <Link href={`/projects/${task.project_id}/board`} className="hover:text-accent-strong">
            Board
          </Link>
        </nav>
        {canEdit && (
          <Menu
            label="Task actions"
            width="w-44"
            items={[
              {
                key: "duplicate",
                label: "Duplicate task",
                icon: <Icon icon={Copy} className="h-4 w-4" />,
                onSelect: () =>
                  duplicate.mutate(task.id, {
                    onSuccess: (copy) =>
                      router.push(
                        `/projects/${copy.project_id}/tasks/${copy.id}`,
                      ),
                  }),
              },
              {
                key: "delete",
                label: "Delete task",
                icon: <Icon icon={Trash2} className="h-4 w-4" />,
                danger: true,
                onSelect: () => setConfirmDelete(true),
              },
            ]}
          />
        )}
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-6">
          {/* Editable heading: document text at rest, input only while editing. */}
          {canEdit && !editingTitle ? (
            <div className="group/title flex items-start gap-2">
              <h1 className="min-w-0 flex-1 text-xl font-semibold tracking-[-0.01em] text-ink-1">
                {task.title}
              </h1>
              <button
                type="button"
                aria-label="Edit title"
                onClick={() => setEditingTitle(true)}
                className="btn btn-ghost h-7 w-7 shrink-0 p-0 opacity-0 transition-opacity focus-visible:opacity-100 group-hover/title:opacity-100"
              >
                <Icon icon={Pencil} className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : canEdit ? (
            <div className="space-y-2">
              <Input
                aria-label="Task title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={200}
              />
              <div className="flex items-center gap-2">
                {titleDirty && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={update.isPending}
                    onClick={() => {
                      update.mutate({ title: title.trim() });
                      setEditingTitle(false);
                    }}
                  >
                    Save title
                  </button>
                )}
                {titleTooShort && (
                  <p className="text-caption text-danger-text" role="status">
                    Titles need at least 3 characters.
                  </p>
                )}
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setTitle(task.title);
                    setEditingTitle(false);
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <h1 className="text-xl font-semibold tracking-[-0.01em] text-ink-1">
              {task.title}
            </h1>
          )}
          <p className="num text-caption text-ink-3">Task #{task.id}</p>

          <section className="group/desc">
            <header className="flex items-center gap-1">
              <h2 className="text-micro font-medium uppercase tracking-[0.04em] text-ink-3">
                Description
              </h2>
              {canEdit && !editingDescription && (
                <button
                  type="button"
                  aria-label="Edit description"
                  onClick={() => setEditingDescription(true)}
                  className="btn btn-ghost h-6 w-6 p-0 opacity-0 transition-opacity focus-visible:opacity-100 group-hover/desc:opacity-100"
                >
                  <Icon icon={Pencil} className="h-3.5 w-3.5" />
                </button>
              )}
            </header>
            <div className="mt-1">
              {canEdit && editingDescription ? (
                <div className="space-y-2">
                  <Textarea
                    aria-label="Task description"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    className="min-h-32"
                  />
                  <div className="flex items-center gap-2">
                    {descriptionDirty && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={update.isPending}
                        onClick={() => {
                          update.mutate({ description: description || null });
                          setEditingDescription(false);
                        }}
                      >
                        Save description
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => {
                        setDescription(task.description ?? "");
                        setEditingDescription(false);
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : description ? (
                <RichText content={description} />
              ) : (
                <p className="text-ui text-ink-3">No description.</p>
              )}
            </div>
          </section>

          <SubtaskSection taskId={task.id} canEdit={canEdit} />

          <section>
            <header className="flex items-center gap-2">
              <h2 className="text-micro font-medium uppercase tracking-[0.04em] text-ink-3">
                Tags
              </h2>
              {canEdit && !editingTags && (
                <button
                  type="button"
                  onClick={() => setEditingTags(true)}
                  className="text-caption font-medium text-accent-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Edit tags
                </button>
              )}
            </header>
            {canEdit && editingTags ? (
              <div className="mt-2 space-y-2">
                <TagInput id="task-tags-edit" value={tags} onChange={setTags} />
                <div className="flex items-center gap-2">
                  {tagsDirty && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={update.isPending}
                      onClick={() => {
                        update.mutate({ tags });
                        setEditingTags(false);
                      }}
                    >
                      Save tags
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      setTags(task.tags);
                      setEditingTags(false);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : tags.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex h-6 items-center rounded-sm border border-line bg-surface px-2 font-mono text-micro text-ink-2"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-1 text-ui text-ink-3">No tags.</p>
            )}
          </section>

          <CommentsSection
            taskId={task.id}
            canComment={canComment(role)}
            isAdminOrAbove={canManageContent(role)}
            currentUserId={user?.id ?? null}
            members={project?.members ?? []}
          />

          <AttachmentsSection
            taskId={task.id}
            canUpload={canUpload(role)}
            isAdminOrAbove={canManageContent(role)}
            currentUserId={user?.id ?? null}
          />
        </div>

        <div className="space-y-4">
          <RailCard title="Properties">
            <div className="mt-2">
              <PropRow label="Status">
                <Select
                  id="task-status"
                  aria-label="Status"
                  value={task.status}
                  disabled={!canEdit || update.isPending}
                  className="w-36 py-1 text-ui"
                  onChange={(event) =>
                    update.mutate({ status: event.target.value as TaskStatus })
                  }
                >
                  {TASK_STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {COLUMN_TITLES[value]}
                    </option>
                  ))}
                </Select>
              </PropRow>
              <PropRow label="Priority">
                <span className="relative inline-flex items-center">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute left-2.5 h-1.5 w-1.5 rounded-full",
                      PRIORITY_DOT[task.priority],
                    )}
                  />
                  <Select
                    id="task-priority"
                    aria-label="Priority"
                    value={task.priority}
                    disabled={!canEdit || update.isPending}
                    className="w-36 py-1 pl-7 text-ui"
                    onChange={(event) =>
                      update.mutate({ priority: event.target.value as Priority })
                    }
                  >
                    {PRIORITIES.map((value) => (
                      <option key={value} value={value}>
                        {PRIORITY_LABELS[value]}
                      </option>
                    ))}
                  </Select>
                </span>
              </PropRow>
              <PropRow label="Due date">
                <Input
                  id="task-due"
                  aria-label="Due date"
                  type="date"
                  value={task.due_date ?? ""}
                  disabled={!canEdit || update.isPending}
                  className="w-36 py-1 text-ui"
                  onChange={(event) =>
                    update.mutate({ due_date: event.target.value || null })
                  }
                />
              </PropRow>
              <PropRow label="Assignee">
                <span className="flex items-center gap-2">
                  {assignee && (
                    <Avatar
                      name={assignee.username}
                      avatarUrl={assignee.avatar_url}
                      size="xs"
                    />
                  )}
                  <Select
                    id="task-assignee"
                    aria-label="Assignee"
                    value={task.assigned_user_id ?? 0}
                    disabled={!canEdit || update.isPending}
                    className="w-32 py-1 text-ui"
                    onChange={(event) =>
                      update.mutate({
                        assigned_user_id: Number(event.target.value) || null,
                      })
                    }
                  >
                    <option value={0}>Unassigned</option>
                    {(project?.members ?? []).map((member) => (
                      <option key={member.user_id} value={member.user_id}>
                        {member.username}
                      </option>
                    ))}
                  </Select>
                </span>
              </PropRow>
            </div>
          </RailCard>

          <RailCard title="Timeline">
            <dl className="mt-2">
              <TimelineRow label="Created">
                <span className="num text-caption text-ink-1">
                  {formatDateTime(task.created_at)}
                </span>
              </TimelineRow>
              <TimelineRow label="Updated">
                <span className="num text-caption text-ink-1">
                  {formatRelative(task.updated_at)}
                </span>
              </TimelineRow>
              {task.completed_at && (
                <TimelineRow label="Completed">
                  <span className="num text-caption text-ink-1">
                    {formatDateTime(task.completed_at)}
                  </span>
                </TimelineRow>
              )}
              <TimelineRow label="Status">
                <span className="inline-flex items-center gap-1.5 text-caption text-ink-2">
                  <span
                    aria-hidden="true"
                    className={cn("h-1.5 w-1.5 rounded-full", STATUS_DOT[task.status])}
                  />
                  {COLUMN_TITLES[task.status]}
                </span>
              </TimelineRow>
            </dl>
          </RailCard>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete “${task.title}”?`}
        description="Comments and attachments are removed too."
        confirmLabel="Delete task"
        busy={remove.isPending}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() =>
          remove.mutate(task.id, { onSuccess: () => router.push(`/projects/${task.project_id}`) })
        }
      />
    </>
  );
}

/* Rail primitives (plan §4.7): 16px padding, 36px label/value rows. */

function RailCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card p-4">
      <h2 className="text-body font-semibold text-ink-1">{title}</h2>
      {children}
    </section>
  );
}

function PropRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3 py-1">
      <span className="shrink-0 text-ui text-ink-2">{label}</span>
      {children}
    </div>
  );
}

function TimelineRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-2 py-1">
      <dt className="text-ui text-ink-3">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

/** Comment body with @mentions rendered as accent-soft chips (§4.7). */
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

function CommentsSection({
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
  const queryClient = useQueryClient();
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
  const updateComment = useMutation({
    mutationFn: (variables: { id: number; content: string }) =>
      api.comments.update(variables.id, variables.content),
    onSuccess: (comment) => {
      queryClient.setQueryData<Comment[]>(queryKeys.comments(taskId), (current) =>
        current
          ? current.map((item) => (item.id === comment.id ? comment : item))
          : current,
      );
      queryClient.invalidateQueries({
        queryKey: queryKeys.comments(taskId),
        exact: true,
      });
      setEditingId(null);
    },
    onError: (error: ApiError) =>
      toast.error("Could not save comment", error.message),
  });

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
      if (document.getElementById("comment-mention-listbox")?.contains(target)) return;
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
    const caret = textarea?.selectionStart ?? draft.length;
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
    updateComment.mutate({ id, content: trimmed });
  };

  const mentionOpen = mention !== null && mentionCandidates.length > 0;

  return (
    <SectionCard title="Comments" description={`${commentsQuery.data?.length ?? 0} comment(s)`}>
      {(commentsQuery.data ?? []).length === 0 ? (
        <p className="py-2 text-ui text-ink-3">No comments yet.</p>
      ) : (
        <ul>
          {(commentsQuery.data ?? []).map((comment) => (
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
                        value={editDraft}
                        onChange={(event) => setEditDraft(event.target.value)}
                        className="min-h-16 w-full resize-y rounded-md border border-line-strong bg-surface-2 px-2.5 py-1.5 text-body text-ink-1 outline-none focus:border-accent focus:bg-surface focus:ring-2 focus:ring-accent/25"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={!editDraft.trim() || updateComment.isPending}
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
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              syncMention(event.target.value, event.target.selectionStart ?? event.target.value.length);
            }}
            onKeyDown={(event) => {
              if (mentionOpen && mention) {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setMentionIndex((current) => (current + 1) % mentionCandidates.length);
                  return;
                }
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setMentionIndex(
                    (current) =>
                      (current - 1 + mentionCandidates.length) % mentionCandidates.length,
                  );
                  return;
                }
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  insertMention(mentionCandidates[mentionIndex]?.username ?? "");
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

function AttachmentsSection({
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
      <label className="btn btn-secondary cursor-pointer">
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
  const isEmpty = attachmentsQuery.data !== undefined && attachments.length === 0;

  return (
    <SectionCard
      title="Attachments"
      description="Up to 10 MiB — pdf, images, text, archives."
      // The slim empty state carries its own inline Upload, so the header
      // action only shows when there is something to upload next to.
      actions={isEmpty ? undefined : uploadButton}
    >
      {isEmpty && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-line-strong px-3 py-2">
          <p className="text-ui text-ink-3">No attachments yet.</p>
          {uploadButton}
        </div>
      )}
      <ul className="divide-y divide-line">
        {attachments.map((attachment) => (
          <li key={attachment.id} className="flex items-center gap-3 py-2">
            <Icon icon={Paperclip} className="h-4 w-4 shrink-0 text-ink-3" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-ui font-medium text-ink-1">
                {attachment.filename}
              </p>
              <p className="text-caption text-ink-3">
                <span className="num">{formatFileSize(attachment.file_size)}</span> ·{" "}
                {attachment.uploader.username} ·{" "}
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
            {(attachment.uploaded_by === currentUserId || isAdminOrAbove) && (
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
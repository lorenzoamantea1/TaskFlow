"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Download, Paperclip, Trash2, Upload } from "lucide-react";
import { PageHeader, SectionCard } from "@/components/shell/Blocks";
import { ConfirmDialog } from "@/components/ui/Modal";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Field, Input, Select } from "@/components/ui/Field";
import { TagInput } from "@/components/ui/TagInput";
import { RichText } from "@/components/ui/RichText";
import { Avatar } from "@/components/ui/Avatar";
import { PillBadge } from "@/components/ui/Badge";
import { useProject } from "@/hooks/useProjects";
import { useDeleteTask, useTask, useUpdateTask } from "@/hooks/useTasks";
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
import { ApiError, downloadAttachmentFile } from "@/services/api";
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
import { PRIORITIES, TASK_STATUSES, type Attachment, type Priority, type TaskStatus } from "@/types/api";
import { PRIORITY_LABELS } from "@/utils/labels";

export function TaskDetailView() {
  const params = useParams<{ projectId: string; taskId: string }>();
  const projectId = Number(params.projectId);
  const taskId = Number(params.taskId);

  const taskQuery = useTask(Number.isFinite(taskId) ? taskId : null);

  if (taskQuery.isLoading) {
    return (
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="card h-64 animate-pulse" />
        <div className="card h-64 animate-pulse" />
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

  return <TaskWorkspace key={taskQuery.data.id} task={taskQuery.data} urlProjectId={projectId} />;
}

function TaskWorkspace({
  task,
  urlProjectId,
}: {
  task: import("@/types/api").Task;
  urlProjectId: number;
}) {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const projectQuery = useProject(task.project_id);
  const project = projectQuery.data;
  const role = effectiveProjectRole(project, user?.id);

  const update = useUpdateTask(task.id);
  const remove = useDeleteTask(task.project_id);

  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? "");
  const [tags, setTags] = useState<string[]>(task.tags);
  const [confirmDelete, setConfirmDelete] = useState(false);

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
  const descriptionDirty = (description || null) !== task.description;

  return (
    <>
      <PageHeader
        title={task.title}
        description={`Task #${task.id}`}
        breadcrumbs={
          <>
            <Link href="/projects" className="hover:text-indigo-600">
              Projects
            </Link>
            <span className="mx-1">/</span>
            <Link href={`/projects/${urlProjectId}`} className="hover:text-indigo-600">
              {project?.name ?? "Project"}
            </Link>
            <span className="mx-1">/</span>
            <Link href={`/projects/${urlProjectId}/board`} className="hover:text-indigo-600">
              Board
            </Link>
          </>
        }
        actions={
          canEditTasks(role) ? (
            <button
              type="button"
              className="btn btn-ghost text-red-600 dark:text-red-400"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Delete task
            </button>
          ) : undefined
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <SectionCard title="Details">
            {canEditTasks(role) ? (
              <Field label="Title" htmlFor="task-edit-title">
                <div className="flex gap-2">
                  <Input
                    id="task-edit-title"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    maxLength={200}
                  />
                  {titleDirty && (
                    <button
                      type="button"
                      className="btn btn-primary shrink-0"
                      disabled={update.isPending}
                      onClick={() => update.mutate({ title: title.trim() })}
                    >
                      Save title
                    </button>
                  )}
                </div>
              </Field>
            ) : (
              <p className="text-sm text-slate-900 dark:text-slate-100">{task.title}</p>
            )}

            <div className="mt-4">
              <p className="field-label">Description</p>
              {canEditTasks(role) ? (
                <>
                  <textarea
                    aria-label="Task description"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    className="field-input min-h-32 w-full resize-y"
                  />
                  {descriptionDirty && (
                    <button
                      type="button"
                      className="btn btn-primary mt-2"
                      disabled={update.isPending}
                      onClick={() => update.mutate({ description: description || null })}
                    >
                      Save description
                    </button>
                  )}
                </>
              ) : description ? (
                <RichText content={description} />
              ) : (
                <p className="text-sm text-slate-400">No description.</p>
              )}
            </div>

            {canEditTasks(role) && (
              <Field label="Tags" htmlFor="task-edit-tags" className="mt-4" hint="Press Enter to add.">
                <TagInput id="task-edit-tags" value={tags} onChange={setTags} />
                {JSON.stringify([...tags].sort()) !== JSON.stringify([...task.tags].sort()) && (
                  <button
                    type="button"
                    className="btn btn-secondary mt-2"
                    disabled={update.isPending}
                    onClick={() => update.mutate({ tags })}
                  >
                    Save tags
                  </button>
                )}
              </Field>
            )}
          </SectionCard>

          <CommentsSection
            taskId={task.id}
            canComment={canComment(role)}
            isAdminOrAbove={canManageContent(role)}
            currentUserId={user?.id ?? null}
          />

          <AttachmentsSection
            taskId={task.id}
            canUpload={canUpload(role)}
            isAdminOrAbove={canManageContent(role)}
            currentUserId={user?.id ?? null}
          />
        </div>

        <div className="space-y-4">
          <SectionCard title="Properties">
            <div className="space-y-4">
              <Field label="Status" htmlFor="task-status">
                <Select
                  id="task-status"
                  value={task.status}
                  disabled={!canEditTasks(role) || update.isPending}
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
              </Field>
              <Field label="Priority" htmlFor="task-priority">
                <Select
                  id="task-priority"
                  value={task.priority}
                  disabled={!canEditTasks(role) || update.isPending}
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
              </Field>
              <Field label="Due date" htmlFor="task-due">
                <Input
                  id="task-due"
                  type="date"
                  value={task.due_date ?? ""}
                  disabled={!canEditTasks(role) || update.isPending}
                  onChange={(event) =>
                    update.mutate({ due_date: event.target.value || null })
                  }
                />
              </Field>
              <Field label="Assignee" htmlFor="task-assignee">
                <Select
                  id="task-assignee"
                  value={task.assigned_user_id ?? 0}
                  disabled={!canEditTasks(role) || update.isPending}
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
              </Field>
            </div>
          </SectionCard>

          <SectionCard title="Timeline">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Created</dt>
                <dd className="text-slate-700 dark:text-slate-300">
                  {formatDateTime(task.created_at)}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Updated</dt>
                <dd className="text-slate-700 dark:text-slate-300">
                  {formatRelative(task.updated_at)}
                </dd>
              </div>
              {task.completed_at && (
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Completed</dt>
                  <dd className="text-slate-700 dark:text-slate-300">
                    {formatDateTime(task.completed_at)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Status</dt>
                <dd>
                  <PillBadge
                    className={
                      task.status === "completed"
                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                        : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                    }
                  >
                    {COLUMN_TITLES[task.status]}
                  </PillBadge>
                </dd>
              </div>
            </dl>
          </SectionCard>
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
          remove.mutate(task.id, { onSuccess: () => router.push(`/projects/${urlProjectId}`) })
        }
      />
    </>
  );
}

function CommentsSection({
  taskId,
  canComment: allowed,
  isAdminOrAbove,
  currentUserId,
}: {
  taskId: number;
  canComment: boolean;
  isAdminOrAbove: boolean;
  currentUserId: number | null;
}) {
  const commentsQuery = useComments(taskId);
  const addComment = useAddComment(taskId);
  const deleteComment = useDeleteComment(taskId);
  const [draft, setDraft] = useState("");

  return (
    <SectionCard title="Comments" description={`${commentsQuery.data?.length ?? 0} comment(s)`}>
      <ul className="space-y-4">
        {(commentsQuery.data ?? []).map((comment) => (
          <li key={comment.id} className="flex items-start gap-3">
            <Avatar name={comment.author.username} avatarUrl={comment.author.avatar_url} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {comment.author.username}
                </span>{" "}
                · {formatRelative(comment.created_at)}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700 dark:text-slate-300">
                {comment.content}
              </p>
            </div>
            {(comment.user_id === currentUserId || isAdminOrAbove) && (
              <button
                type="button"
                className="btn btn-ghost px-2 text-slate-400 hover:text-red-600"
                aria-label="Delete comment"
                onClick={() => deleteComment.mutate(comment.id)}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ul>

      {allowed ? (
        <form
          className="mt-4 flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!draft.trim()) return;
            addComment.mutate(draft.trim(), { onSuccess: () => setDraft("") });
          }}
        >
          <textarea
            aria-label="New comment"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Write a comment…"
            className="field-input min-h-20 w-full resize-y"
          />
          <div className="flex justify-end">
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
        <p className="mt-4 text-sm text-slate-400">Only members can comment.</p>
      )}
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

  return (
    <SectionCard
      title="Attachments"
      description="Up to 10 MiB — pdf, images, text, archives."
      actions={
        allowed ? (
          <label className="btn btn-secondary cursor-pointer">
            <Upload className="h-4 w-4" aria-hidden="true" />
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
        ) : undefined
      }
    >
      {attachmentsQuery.data && attachmentsQuery.data.length === 0 && (
        <EmptyState title="No attachments" description="Upload files to share context." />
      )}
      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
        {(attachmentsQuery.data ?? []).map((attachment) => (
          <li key={attachment.id} className="flex items-center gap-3 py-2.5">
            <Paperclip className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-800 dark:text-slate-200">
                {attachment.filename}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {formatFileSize(attachment.file_size)} · {attachment.uploader.username} ·{" "}
                {formatRelative(attachment.created_at)}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost px-2"
              aria-label={`Download ${attachment.filename}`}
              disabled={downloading === attachment.id}
              onClick={() => void download(attachment)}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
            </button>
            {(attachment.uploaded_by === currentUserId || isAdminOrAbove) && (
              <button
                type="button"
                className="btn btn-ghost px-2 text-slate-400 hover:text-red-600"
                aria-label={`Delete ${attachment.filename}`}
                onClick={() => removeAttachment.mutate(attachment.id)}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

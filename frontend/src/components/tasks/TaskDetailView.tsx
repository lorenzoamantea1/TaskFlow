"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Copy, Pencil, Trash2 } from "lucide-react";

import { ConfirmDialog } from "@/components/ui/Modal";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { Input, Select, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Menu } from "@/components/ui/Menu";
import { TagInput } from "@/components/ui/TagInput";
import { RichText } from "@/components/ui/RichText";
import { Avatar } from "@/components/ui/Avatar";
import { AttachmentsSection } from "@/components/tasks/AttachmentsSection";
import { CommentsSection } from "@/components/tasks/CommentsSection";
import { SubtaskSection } from "@/components/tasks/SubtaskSection";
import { useProject } from "@/hooks/useProjects";
import { useDeleteTask, useDuplicateTask, useTask, useUpdateTask } from "@/hooks/useTasks";

import { useAuthStore } from "@/stores/auth";

import {
  effectiveProjectRole,
  canComment,
  canEditTasks,
  canManageContent,
  canUpload,
} from "@/utils/rbac";
import { COLUMN_TITLES } from "@/utils/kanban";
import { resourceErrorMessage } from "@/utils/errors";

import { formatDateTime, formatRelative } from "@/utils/dates";
import {
  PRIORITIES,
  TASK_STATUSES,
  Priority,
  TaskStatus,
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
          resourceErrorMessage(taskQuery.error, "task")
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
        <nav aria-label="Breadcrumb" className="text-micro text-ink-3">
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
                maxLength={255}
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
                    // Server cap (audit-7 F4).
                    maxLength={65536}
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
                <TagInput
                  id="task-tags-edit"
                  ariaLabel="Tags"
                  value={tags}
                  onChange={setTags}
                />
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

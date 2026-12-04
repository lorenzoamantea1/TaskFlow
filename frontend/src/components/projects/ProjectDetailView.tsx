"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Archive, ArchiveRestore, KanbanSquare, Plus, Trash2 } from "lucide-react";
import { PageHeader, SectionCard } from "@/components/shell/Blocks";
import { TaskCard } from "@/components/tasks/TaskCard";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { ConfirmDialog } from "@/components/ui/Modal";
import { EmptyState, ErrorState, SkeletonCard } from "@/components/ui/States";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { Tabs } from "@/components/ui/Tabs";
import { PillBadge } from "@/components/ui/Badge";
import { Avatar } from "@/components/ui/Avatar";
import { ProgressBar } from "@/components/ui/Progress";
import {
  useArchiveProject,
  useDeleteProject,
  useProject,
  useProjectActivity,
  useProjectMemberMutations,
  useUpdateProject,
} from "@/hooks/useProjects";
import { useProjectTasks } from "@/hooks/useTasks";
import { useAuthStore } from "@/stores/auth";
import { ApiError } from "@/services/api";
import {
  effectiveProjectRole,
  canDeleteProject,
  canEditProject,
  canEditTasks,
  canManageMembers,
  isOwnerRow,
} from "@/utils/rbac";
import { filterBoardTasks } from "@/utils/kanban";
import { describeActivity } from "@/utils/labels";
import { formatDateTime, formatDate } from "@/utils/dates";
import {
  PRIORITIES,
  PROJECT_STATUSES,
  ROLES,
  type ProjectMember,
  type Role,
} from "@/types/api";
import {
  PRIORITY_BADGE,
  PRIORITY_LABELS,
  PROJECT_STATUS_BADGE,
  PROJECT_STATUS_LABELS,
  ROLE_BADGE,
  ROLE_LABELS,
} from "@/utils/labels";

type Tab = "tasks" | "members" | "settings" | "activity";

export function ProjectDetailView() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const projectId = Number(params.id);
  const safeProjectId = Number.isFinite(projectId) ? projectId : null;
  const user = useAuthStore((state) => state.user);

  const projectQuery = useProject(safeProjectId);
  const project = projectQuery.data;
  const role = effectiveProjectRole(project, user?.id);
  const tasksQuery = useProjectTasks(safeProjectId);

  const [tab, setTab] = useState<Tab>("tasks");
  const [taskModal, setTaskModal] = useState(false);
  const [taskFilter, setTaskFilter] = useState("");

  if (projectQuery.isLoading) {
    return (
      <div className="grid gap-4">
        <div className="card h-24 animate-pulse" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      </div>
    );
  }

  if (projectQuery.isError || !project) {
    return (
      <ErrorState
        title="Project unavailable"
        message={
          projectQuery.error instanceof ApiError
            ? projectQuery.error.status === 404 || projectQuery.error.status === 403
              ? "This project does not exist or you do not have access."
              : projectQuery.error.message
            : undefined
        }
        onRetry={() => void projectQuery.refetch()}
        retrying={projectQuery.isFetching}
      />
    );
  }

  const filteredTasks = filterBoardTasks(tasksQuery.data ?? [], {
    q: taskFilter || undefined,
  });

  return (
    <>
      <PageHeader
        title={project.name}
        description={project.description ?? undefined}
        breadcrumbs={
          <>
            <Link href="/projects" className="hover:text-indigo-600">
              Projects
            </Link>
            <span className="mx-1">/</span>
            <span>{project.name}</span>
          </>
        }
        actions={
          <>
            <Link href={`/projects/${project.id}/board`} className="btn btn-secondary">
              <KanbanSquare className="h-4 w-4" aria-hidden="true" />
              Open board
            </Link>
            {canEditTasks(role) && (
              <button
                type="button"
                onClick={() => setTaskModal(true)}
                className="btn btn-primary"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                New task
              </button>
            )}
          </>
        }
      />

      <div className="card mb-6 flex flex-wrap items-center gap-x-8 gap-y-4 p-5">
        <div className="min-w-40 flex-1">
          <ProgressBar value={project.progress} label="Completion" />
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {project.completed_task_count} of {project.task_count} tasks completed
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <PillBadge className={PROJECT_STATUS_BADGE[project.status]}>
            {PROJECT_STATUS_LABELS[project.status]}
          </PillBadge>
          <PillBadge className={PRIORITY_BADGE[project.priority]}>
            {PRIORITY_LABELS[project.priority]}
          </PillBadge>
          {project.start_date && (
            <span className="text-slate-500 dark:text-slate-400">
              Start {formatDate(project.start_date)}
            </span>
          )}
          {project.deadline && (
            <span className="text-slate-500 dark:text-slate-400">
              Deadline {formatDate(project.deadline)}
            </span>
          )}
        </div>
      </div>

      <Tabs
        className="mb-4"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "tasks", label: "Tasks", count: project.task_count },
          { value: "members", label: "Members", count: project.members.length },
          ...(canEditProject(role) ? [{ value: "settings" as Tab, label: "Settings" }] : []),
          { value: "activity", label: "Activity" },
        ]}
      />

      {tab === "tasks" && (
        <section>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Input
              value={taskFilter}
              onChange={(event) => setTaskFilter(event.target.value)}
              placeholder="Filter tasks…"
              aria-label="Filter tasks"
              className="max-w-64"
            />
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {filteredTasks.length} shown
            </span>
          </div>
          {tasksQuery.isLoading && (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <SkeletonCard key={i} />
              ))}
            </div>
          )}
          {tasksQuery.data && filteredTasks.length === 0 && (
            <EmptyState
              title="No tasks yet"
              description={
                taskFilter
                  ? "No tasks match the filter."
                  : "Create the first task for this project."
              }
              action={
                canEditTasks(role) ? (
                  <button
                    type="button"
                    onClick={() => setTaskModal(true)}
                    className="btn btn-primary"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    New task
                  </button>
                ) : undefined
              }
            />
          )}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filteredTasks.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                href={`/projects/${project.id}/tasks/${task.id}`}
              />
            ))}
          </div>
        </section>
      )}

      {tab === "members" && <MembersTab projectId={project.id} members={project.members} role={role} />}

      {tab === "settings" && canEditProject(role) && (
        <SettingsTab
          projectId={project.id}
          role={role}
          onDeleted={() => router.push("/projects")}
        />
      )}

      {tab === "activity" && <ActivityTab projectId={project.id} />}

      <TaskFormModal
        projectId={project.id}
        members={project.members}
        open={taskModal}
        onClose={() => setTaskModal(false)}
      />
    </>
  );
}

function MembersTab({
  projectId,
  members,
  role,
}: {
  projectId: number;
  members: ProjectMember[];
  role: Role | null;
}) {
  const members_ = useProjectMemberMutations(projectId);
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("member");

  return (
    <SectionCard title="Members">
      {canManageMembers(role) && (
        <form
          className="mb-4 flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!email.trim()) return;
            members_.invite.mutate(
              { email: email.trim(), role: inviteRole },
              { onSuccess: () => setEmail("") },
            );
          }}
        >
          <Field label="Invite by email" htmlFor="invite-email" className="min-w-56 flex-1">
            <Input
              id="invite-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="teammate@example.com"
            />
          </Field>
          <Field label="Role" htmlFor="invite-role">
            <Select
              id="invite-role"
              value={inviteRole}
              onChange={(event) => setInviteRole(event.target.value as Role)}
            >
              {ROLES.filter((r) => r !== "owner").map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </Select>
          </Field>
          <button
            type="submit"
            disabled={members_.invite.isPending}
            className="btn btn-primary"
          >
            {members_.invite.isPending ? "Inviting…" : "Invite"}
          </button>
        </form>
      )}

      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
        {members.map((member) => (
          <li key={member.user_id} className="flex flex-wrap items-center gap-3 py-3">
            <Avatar name={member.username} avatarUrl={member.avatar_url} size="sm" />
            <span className="min-w-32 flex-1 text-sm font-medium text-slate-900 dark:text-slate-100">
              {member.username}
            </span>
            {isOwnerRow(member.role) ? (
              <PillBadge className={ROLE_BADGE.owner}>{ROLE_LABELS.owner}</PillBadge>
            ) : canManageMembers(role) ? (
              <Select
                aria-label={`Role for ${member.username}`}
                value={member.role}
                className="w-auto"
                disabled={members_.changeRole.isPending}
                onChange={(event) =>
                  members_.changeRole.mutate({
                    userId: member.user_id,
                    role: event.target.value as Role,
                  })
                }
              >
                {ROLES.filter((r) => r !== "owner").map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </Select>
            ) : (
              <PillBadge className={ROLE_BADGE[member.role]}>{ROLE_LABELS[member.role]}</PillBadge>
            )}
            {!isOwnerRow(member.role) && canManageMembers(role) && (
              <button
                type="button"
                className="btn btn-ghost text-red-600 dark:text-red-400"
                disabled={members_.removeMember.isPending}
                onClick={() => members_.removeMember.mutate(member.user_id)}
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

function SettingsTab({
  projectId,
  role,
  onDeleted,
}: {
  projectId: number;
  role: Role | null;
  onDeleted: () => void;
}) {
  const projectQuery = useProject(projectId);
  const update = useUpdateProject(projectId);
  const archive = useArchiveProject(projectId);
  const deleteProject = useDeleteProject(projectId);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const project = projectQuery.data;
  const [name, setName] = useState(project?.name ?? "");
  const [description, setDescription] = useState(project?.description ?? "");
  const [status, setStatus] = useState(project?.status ?? "active");
  const [priority, setPriority] = useState(project?.priority ?? "medium");
  const [startDate, setStartDate] = useState(project?.start_date ?? "");
  const [deadline, setDeadline] = useState(project?.deadline ?? "");
  const [saved, setSaved] = useState(false);

  if (!project) return null;

  const dirty =
    name !== project.name ||
    (description || null) !== project.description ||
    status !== project.status ||
    priority !== project.priority ||
    (startDate || null) !== project.start_date ||
    (deadline || null) !== project.deadline;

  return (
    <div className="grid gap-4 lg:max-w-2xl">
      <SectionCard title="Project settings">
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            update.mutate(
              {
                name: name.trim(),
                description: description.trim() || null,
                status: status as never,
                priority: priority as never,
                start_date: startDate || null,
                deadline: deadline || null,
              },
              { onSuccess: () => setSaved(true) },
            );
          }}
        >
          <Field label="Name" htmlFor="settings-name" required>
            <Input
              id="settings-name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setSaved(false);
              }}
              maxLength={120}
            />
          </Field>
          <Field label="Description" htmlFor="settings-description">
            <Textarea
              id="settings-description"
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
                setSaved(false);
              }}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Status" htmlFor="settings-status">
              <Select
                id="settings-status"
                value={status}
                onChange={(event) => setStatus(event.target.value as never)}
              >
                {PROJECT_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {PROJECT_STATUS_LABELS[value]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Priority" htmlFor="settings-priority">
              <Select
                id="settings-priority"
                value={priority}
                onChange={(event) => setPriority(event.target.value as never)}
              >
                {PRIORITIES.map((value) => (
                  <option key={value} value={value}>
                    {PRIORITY_LABELS[value]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Start date" htmlFor="settings-start">
              <Input
                id="settings-start"
                type="date"
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
              />
            </Field>
            <Field label="Deadline" htmlFor="settings-deadline">
              <Input
                id="settings-deadline"
                type="date"
                value={deadline}
                onChange={(event) => setDeadline(event.target.value)}
              />
            </Field>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={!dirty || update.isPending}
              className="btn btn-primary"
            >
              {update.isPending ? "Saving…" : "Save changes"}
            </button>
            {saved && !dirty && (
              <span className="text-sm text-emerald-600 dark:text-emerald-400">Saved</span>
            )}
          </div>
        </form>
      </SectionCard>

      <SectionCard title="Danger zone" description="Archive hides the project from boards.">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={archive.isPending}
            onClick={() => archive.mutate(project.status !== "archived")}
          >
            {project.status === "archived" ? (
              <>
                <ArchiveRestore className="h-4 w-4" aria-hidden="true" />
                Restore project
              </>
            ) : (
              <>
                <Archive className="h-4 w-4" aria-hidden="true" />
                Archive project
              </>
            )}
          </button>
          {canDeleteProject(role) && (
            <button type="button" className="btn btn-danger" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Delete project
            </button>
          )}
        </div>

        <ConfirmDialog
          open={confirmDelete}
          title={`Delete “${project.name}”?`}
          description="This permanently removes the project and all tasks, comments and attachments."
          confirmLabel="Delete project"
          busy={deleteProject.isPending}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => deleteProject.mutate(undefined, { onSuccess: onDeleted })}
        />
      </SectionCard>
    </div>
  );
}

function ActivityTab({ projectId }: { projectId: number }) {
  const activityQuery = useProjectActivity(projectId, { page_size: 30 });
  const items = activityQuery.data?.items ?? [];

  if (activityQuery.isLoading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="card h-12 animate-pulse" />
        ))}
      </div>
    );
  }

  if (items.length === 0) {
    return <EmptyState title="No activity yet" description="Actions will appear here." />;
  }

  return (
    <SectionCard title="Recent activity">
      <ul className="space-y-3">
        {items.map((log) => (
          <li key={log.id} className="flex items-start gap-3 text-sm">
            <Avatar name={log.actor?.username} avatarUrl={log.actor?.avatar_url} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-slate-700 dark:text-slate-300">{describeActivity(log)}</p>
              <p className="text-xs text-slate-400">{formatDateTime(log.created_at)}</p>
            </div>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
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
import { useTeams } from "@/hooks/useTeams";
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
  type Priority,
  type ProjectMember,
  type ProjectStatus,
  type ProjectUpdateInput,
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

const TAB_VALUES: Tab[] = ["tasks", "members", "settings", "activity"];

function parseTab(value: string | null): Tab | null {
  return TAB_VALUES.includes(value as Tab) ? (value as Tab) : null;
}

export function ProjectDetailView() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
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

  // Deep links (?tab=settings from the project card's gear icon): seed the tab
  // from the URL and follow later ?tab= changes; unknown values are ignored.
  // Adjusted during render (the "state from props" pattern, not an effect) so
  // the very first paint already shows the linked tab.
  const [seenTabParam, setSeenTabParam] = useState(tabParam);
  if (seenTabParam !== tabParam) {
    setSeenTabParam(tabParam);
    const parsed = parseTab(tabParam);
    if (parsed) setTab(parsed);
  }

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

  // The settings tab needs admin rights; a ?tab=settings deep link for a user
  // without them falls back to the tasks view.
  const activeTab: Tab =
    tab === "settings" && !canEditProject(role) ? "tasks" : tab;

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
        label="Project sections"
        value={activeTab}
        onChange={setTab}
        tabs={[
          { value: "tasks", label: "Tasks", count: project.task_count },
          { value: "members", label: "Members", count: project.members.length },
          ...(canEditProject(role) ? [{ value: "settings" as Tab, label: "Settings" }] : []),
          { value: "activity", label: "Activity" },
        ]}
      />

      {activeTab === "tasks" && (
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

      {activeTab === "members" && <MembersTab projectId={project.id} members={project.members} role={role} />}

      {activeTab === "settings" && canEditProject(role) && (
        <SettingsTab
          projectId={project.id}
          role={role}
          onDeleted={() => router.push("/projects")}
        />
      )}

      {activeTab === "activity" && <ActivityTab projectId={project.id} />}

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
  const teamsQuery = useTeams({ page_size: 100 });
  const [confirmDelete, setConfirmDelete] = useState(false);

  const project = projectQuery.data;
  const [name, setName] = useState(project?.name ?? "");
  const [description, setDescription] = useState(project?.description ?? "");
  const [status, setStatus] = useState<ProjectStatus>(project?.status ?? "active");
  const [priority, setPriority] = useState<Priority>(project?.priority ?? "medium");
  const [startDate, setStartDate] = useState(project?.start_date ?? "");
  const [deadline, setDeadline] = useState(project?.deadline ?? "");
  const [teamId, setTeamId] = useState<number | 0>(project?.team_id ?? 0);
  const [saved, setSaved] = useState(false);

  // Invariant: each form field mirrors the server copy until the user edits
  // it. When a realtime update lands (the project object changes), resync
  // ONLY the fields whose local value still equals the last server value we
  // saw — a field the user has dirty-ed keeps the user's value, so a stale
  // "Save" can never silently overwrite a teammate's change… and an untouched
  // field never keeps showing pre-update data either.
  const syncedRef = useRef({
    name: project?.name ?? "",
    description: project?.description ?? "",
    status: project?.status ?? ("active" as ProjectStatus),
    priority: project?.priority ?? ("medium" as Priority),
    start_date: project?.start_date ?? "",
    deadline: project?.deadline ?? "",
    team_id: project?.team_id ?? 0,
  });
  useEffect(() => {
    if (!project) return;
    const prev = syncedRef.current;
    const next = {
      name: project.name,
      description: project.description ?? "",
      status: project.status,
      priority: project.priority,
      start_date: project.start_date ?? "",
      deadline: project.deadline ?? "",
      team_id: project.team_id ?? 0,
    };
    syncedRef.current = next;
    setName((current) => (current === prev.name ? next.name : current));
    setDescription((current) => (current === prev.description ? next.description : current));
    setStatus((current) => (current === prev.status ? next.status : current));
    setPriority((current) => (current === prev.priority ? next.priority : current));
    setStartDate((current) => (current === prev.start_date ? next.start_date : current));
    setDeadline((current) => (current === prev.deadline ? next.deadline : current));
    setTeamId((current) => (current === prev.team_id ? next.team_id : current));
  }, [project]);

  if (!project) return null;

  const nextTeamId = teamId || null;
  const teamChanged = nextTeamId !== (project.team_id ?? null);
  const dirty =
    name !== project.name ||
    (description || null) !== project.description ||
    status !== project.status ||
    priority !== project.priority ||
    (startDate || null) !== project.start_date ||
    (deadline || null) !== project.deadline ||
    teamChanged;

  const teams = teamsQuery.data?.items ?? [];
  // The project may reference a team that is not in the caller's team list;
  // keep a placeholder option so the select never renders value-less.
  const orphanTeam =
    project.team_id !== null && !teams.some((team) => team.id === project.team_id);

  return (
    <div className="grid gap-4 lg:max-w-2xl">
      <SectionCard title="Project settings">
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            const payload: ProjectUpdateInput = {
              name: name.trim(),
              description: description.trim() || null,
              status,
              priority,
              start_date: startDate || null,
              deadline: deadline || null,
            };
            // The backend applies only explicitly sent fields (exclude_unset),
            // so team_id goes out only when it actually changed; null clears.
            if (teamChanged) payload.team_id = nextTeamId;
            update.mutate(payload, { onSuccess: () => setSaved(true) });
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
                onChange={(event) => setStatus(event.target.value as ProjectStatus)}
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
                onChange={(event) => setPriority(event.target.value as Priority)}
              >
                {PRIORITIES.map((value) => (
                  <option key={value} value={value}>
                    {PRIORITY_LABELS[value]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Team" htmlFor="settings-team">
              <Select
                id="settings-team"
                value={teamId}
                disabled={teamsQuery.isLoading}
                onChange={(event) => setTeamId(Number(event.target.value))}
              >
                <option value={0}>No team</option>
                {orphanTeam && project.team_id !== null && (
                  <option value={project.team_id}>Team {project.team_id}</option>
                )}
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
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

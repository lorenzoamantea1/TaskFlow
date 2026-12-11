"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Archive, ArchiveRestore, KanbanSquare, Plus, Trash2 } from "lucide-react";
import { PageHeader, SectionCard } from "@/components/shell/Blocks";
import { ActivitySentence } from "@/components/activity/ActivitySentence";
import { TaskCard } from "@/components/tasks/TaskCard";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { ConfirmDialog } from "@/components/ui/Modal";
import { EmptyState, ErrorState, InlineError, SkeletonCard } from "@/components/ui/States";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { Tabs } from "@/components/ui/Tabs";
import { Avatar } from "@/components/ui/Avatar";
import { MemberTable, type MemberTableRow } from "@/components/ui/MemberTable";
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
import {
  effectiveProjectRole,
  canDeleteProject,
  canEditProject,
  canEditTasks,
  canManageMembers,
} from "@/utils/rbac";
import { filterBoardTasks } from "@/utils/kanban";
import { resourceErrorMessage } from "@/utils/errors";
import { formatDateTime, formatDate, formatPercent } from "@/utils/dates";
import {
  PRIORITIES,
  PROJECT_STATUSES,
  type Priority,
  type ProjectMember,
  type ProjectStatus,
  type ProjectUpdateInput,
  type Role,
} from "@/types/api";
import { ProgressBar } from "@/components/ui/Progress";
import {
  PRIORITY_DOT,
  PRIORITY_LABELS,
  PROJECT_STATUS_DOT,
  PROJECT_STATUS_LABELS,
} from "@/utils/labels";
import { cn } from "@/utils/cn";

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

  // Deep links (?tab=settings from the project card's gear icon): seed the tab
  // from the URL and follow later ?tab= changes; unknown values are ignored.
  // The initializer seeds the first paint for client-side renders where the
  // param is already present; the render-time adjustment below catches
  // ?tab= changes after mount (the "state from props" pattern, not an effect).
  const [tab, setTab] = useState<Tab>(() => parseTab(tabParam) ?? "tasks");
  const [taskModal, setTaskModal] = useState(false);
  const [taskFilter, setTaskFilter] = useState("");

  const [seenTabParam, setSeenTabParam] = useState(tabParam);
  if (seenTabParam !== tabParam) {
    setSeenTabParam(tabParam);
    const parsed = parseTab(tabParam);
    if (parsed) setTab(parsed);
  }

  if (projectQuery.isLoading) {
    return (
      <div className="grid gap-4">
        <div className="skeleton h-24 w-full" />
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
          resourceErrorMessage(projectQuery.error, "project")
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
            <Link href="/projects" className="hover:text-accent-strong">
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

      {/* Meta strip (plan §4.5): hairline-separated cells, no card chrome. */}
      <div className="mb-6 flex flex-wrap items-center gap-x-5 gap-y-3 border-y border-line py-2">
        <MetaCell label="Completion">
          <span className="flex items-center gap-2">
            <ProgressBar
              value={project.progress}
              label="Project completion"
              tone={project.progress >= 1 ? "emerald" : "indigo"}
              size="sm"
              showLabel={false}
              className="w-24"
            />
            <span className="num text-caption text-ink-1">
              {formatPercent(project.progress)}
            </span>
            <span className="num text-caption text-ink-3">
              {project.completed_task_count}/{project.task_count} tasks
            </span>
          </span>
        </MetaCell>
        <MetaSeparator />
        <MetaCell label="Status">
          <QuietAnnotation
            dotClass={PROJECT_STATUS_DOT[project.status]}
            label={PROJECT_STATUS_LABELS[project.status]}
          />
        </MetaCell>
        <MetaSeparator />
        <MetaCell label="Priority">
          <QuietAnnotation
            dotClass={PRIORITY_DOT[project.priority]}
            label={PRIORITY_LABELS[project.priority]}
          />
        </MetaCell>
        {project.start_date && (
          <>
            <MetaSeparator />
            <MetaCell label="Start">
              <span className="num text-caption text-ink-1">
                {formatDate(project.start_date)}
              </span>
            </MetaCell>
          </>
        )}
        {project.deadline && (
          <>
            <MetaSeparator />
            <MetaCell label="Deadline">
              <span className="num text-caption text-ink-1">
                {formatDate(project.deadline)}
              </span>
            </MetaCell>
          </>
        )}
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
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <Input
              value={taskFilter}
              onChange={(event) => setTaskFilter(event.target.value)}
              placeholder="Filter tasks…"
              aria-label="Filter tasks"
              className="max-w-60"
            />
            <span className="num text-caption text-ink-3">
              {filteredTasks.length} shown
            </span>
          </div>
          {tasksQuery.isLoading && (
            <div className="grid gap-3 lg:grid-cols-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <SkeletonCard key={i} />
              ))}
            </div>
          )}
          {tasksQuery.isError && (
            <InlineError
              title="Tasks could not be loaded"
              message={
                tasksQuery.error instanceof Error ? tasksQuery.error.message : undefined
              }
              onRetry={() => void tasksQuery.refetch()}
              retrying={tasksQuery.isFetching}
            />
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
          <div className="grid gap-3 lg:grid-cols-2">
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

      {activeTab === "members" && (
        <MembersTab projectId={project.id} members={project.members} role={role} />
      )}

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

/* Meta strip primitives (plan §4.5). */

function MetaCell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-micro font-medium uppercase tracking-[0.04em] text-ink-3">
        {label}
      </p>
      <div className="mt-0.5">{children}</div>
    </div>
  );
}

function MetaSeparator() {
  return <span aria-hidden="true" className="hidden h-7 w-px bg-line lg:block" />;
}

function QuietAnnotation({ dotClass, label }: { dotClass: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-micro font-medium text-ink-2">
      <span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dotClass)} />
      {label}
    </span>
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
  // Per-row pending flags so one in-flight mutation never freezes the table
  // (IMPROVEMENT_PLAN §5.4).
  const [roleBusyId, setRoleBusyId] = useState<number | null>(null);
  const [removingId, setRemovingId] = useState<number | null>(null);
  const [pendingRemove, setPendingRemove] = useState<MemberTableRow | null>(null);

  return (
    <SectionCard title="Members">
      <MemberTable
        idPrefix="project"
        members={members}
        canManage={canManageMembers(role)}
        invitePending={members_.invite.isPending}
        onInvite={(email, inviteRole) =>
          members_.invite.mutateAsync({ email, role: inviteRole })
        }
        roleBusyId={roleBusyId}
        removeBusyId={removingId}
        onChangeRole={(userId, nextRole) => {
          setRoleBusyId(userId);
          members_.changeRole.mutate(
            { userId, role: nextRole },
            { onSettled: () => setRoleBusyId(null) },
          );
        }}
        onRequestRemove={(member) => setPendingRemove(member)}
      />

      <ConfirmDialog
        open={pendingRemove !== null}
        title={`Remove ${pendingRemove?.username ?? "member"}?`}
        description="They lose access to this project immediately. Their tasks stay."
        confirmLabel="Remove member"
        busy={removingId !== null}
        onCancel={() => setPendingRemove(null)}
        onConfirm={() => {
          if (!pendingRemove) return;
          const member = pendingRemove;
          setRemovingId(member.user_id);
          members_.removeMember.mutate(member.user_id, {
            onSettled: () => {
              setRemovingId(null);
              setPendingRemove(null);
            },
          });
        }}
      />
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
    <div className="grid gap-4 lg:max-w-[40rem]">
      <SectionCard title="Project settings">
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            const payload: ProjectUpdateInput = {
              name: name.trim(),
              description: description.trim() || null,
              priority,
              start_date: startDate || null,
              deadline: deadline || null,
            };
            // An archived project's status can only change through the
            // danger-zone restore button: the backend rejects any status
            // transition on archived projects (audit-4 B-P2-3), so sending
            // one here would 422 every settings save (audit-4 F-P2-2).
            if (project?.status !== "archived") payload.status = status;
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
              maxLength={160}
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
              // Server cap (audit-7 F4): Field(max_length=65536).
              maxLength={65536}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Status" htmlFor="settings-status">
              <Select
                id="settings-status"
                value={status}
                // An archived project's status only changes through the
                // danger-zone restore button; an editable select would let
                // the user pick a status the save silently drops (payload
                // omits status when archived — audit-6 F2).
                disabled={project?.status === "archived"}
                onChange={(event) => setStatus(event.target.value as ProjectStatus)}
              >
                {/* "archived" is not selectable (audit-3 F4): archiving
                    records previous_status and logs project.archived, so it
                    only happens through the danger-zone Archive button — the
                    backend rejects status="archived" on PUT with 422. An
                    already-archived project still needs the option present
                    (disabled) so the controlled select shows its true state
                    instead of blank (audit-4 F-P2-2). */}
                {PROJECT_STATUSES.filter((value) => value !== "archived").map(
                  (value) => (
                    <option key={value} value={value}>
                      {PROJECT_STATUS_LABELS[value]}
                    </option>
                  ),
                )}
                {project?.status === "archived" && (
                  <option value="archived" disabled>
                    {PROJECT_STATUS_LABELS.archived}
                  </option>
                )}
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
              <span className="text-ui font-medium text-success-text">Saved</span>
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
          <div key={i} className="skeleton h-12 w-full" />
        ))}
      </div>
    );
  }

  // §5.3: a failed activity query gets its own error state instead of
  // collapsing into the "no activity yet" empty state.
  if (activityQuery.isError) {
    return (
      <InlineError
        title="Activity could not be loaded"
        message={
          activityQuery.error instanceof Error
            ? activityQuery.error.message
            : undefined
        }
        onRetry={() => void activityQuery.refetch()}
        retrying={activityQuery.isFetching}
      />
    );
  }

  if (items.length === 0) {
    return <EmptyState title="No activity yet" description="Actions will appear here." />;
  }

  return (
    <SectionCard title="Recent activity">
      <ul>
        {items.map((log) => {
          return (
            <li
              key={log.id}
              className="flex min-h-11 items-center gap-3 border-b border-line py-2 last:border-b-0"
            >
              <Avatar name={log.actor?.username} avatarUrl={log.actor?.avatar_url} size="sm" />
              <p className="min-w-0 flex-1 truncate text-ui">
                <ActivitySentence log={log} />
              </p>
              <span className="num whitespace-nowrap text-micro text-ink-3">
                {formatDateTime(log.created_at)}
              </span>
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}
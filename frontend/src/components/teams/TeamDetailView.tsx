"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { ChevronRight, Trash2 } from "lucide-react";
import { PageHeader, SectionCard } from "@/components/shell/Blocks";
import { ConfirmDialog } from "@/components/ui/Modal";
import { ErrorState, InlineEmpty, InlineError, SkeletonRows } from "@/components/ui/States";
import { Field, Input, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { MemberTable, type MemberTableRow } from "@/components/ui/MemberTable";
import {
  useDeleteTeam,
  useTeam,
  useTeamMemberMutations,
  useUpdateTeam,
} from "@/hooks/useTeams";
import { useProjects } from "@/hooks/useProjects";
import { useAuthStore } from "@/stores/auth";
import { api, ApiError } from "@/services/api";
import { queryKeys } from "@/services/queryKeys";
import { toast } from "@/stores/toast";
import { effectiveTeamRole, canDeleteTeam, canEditTeam } from "@/utils/rbac";
import { pluralize } from "@/utils/labels";
import { resourceErrorMessage } from "@/utils/errors";
import type { Role, TeamUpdateInput } from "@/types/api";

export function TeamDetailView() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const teamId = Number(params.id);
  const user = useAuthStore((state) => state.user);

  const teamQuery = useTeam(Number.isFinite(teamId) ? teamId : null);
  const team = teamQuery.data;
  const role = effectiveTeamRole(team, user?.id);

  if (teamQuery.isLoading) {
    return (
      <div className="grid gap-4">
        <div className="skeleton h-16 w-full" />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="card p-5">
            <SkeletonRows rows={4} />
          </div>
          <div className="card p-4">
            <SkeletonRows rows={3} />
          </div>
        </div>
      </div>
    );
  }

  if (teamQuery.isError || !team) {
    return (
      <ErrorState
        title="Team unavailable"
        message={
          resourceErrorMessage(teamQuery.error, "team")
        }
        onRetry={() => void teamQuery.refetch()}
        retrying={teamQuery.isFetching}
      />
    );
  }

  return (
    <TeamWorkspace
      teamId={team.id}
      role={role}
      currentUserId={user?.id}
      onDelete={() => router.push("/teams")}
    />
  );
}

function TeamWorkspace({
  teamId,
  role,
  currentUserId,
  onDelete,
}: {
  teamId: number;
  role: Role | null;
  currentUserId: number | null | undefined;
  onDelete: () => void;
}) {
  const teamQuery = useTeam(teamId);
  const team = teamQuery.data;
  const membersApi = useTeamMemberMutations(teamId);
  const updateTeam = useUpdateTeam(teamId);
  const deleteTeam = useDeleteTeam();
  const projectsQuery = useProjects({ team_id: teamId, page_size: 50 });
  const queryClient = useQueryClient();

  const [name, setName] = useState(team?.name ?? "");
  const [description, setDescription] = useState(team?.description ?? "");
  // Per-row pending flags so one in-flight mutation never freezes the table
  // (IMPROVEMENT_PLAN §5.4).
  const [roleBusyId, setRoleBusyId] = useState<number | null>(null);
  const [removingId, setRemovingId] = useState<number | null>(null);
  const [pendingRemove, setPendingRemove] = useState<MemberTableRow | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pendingLeave, setPendingLeave] = useState(false);

  // Follow server-side renames/description edits until the user types in the
  // form — the same synced-form contract the project and task detail views
  // keep, which this view was missing (audit D4): a stale local copy would
  // otherwise overwrite a teammate's rename on the next save.
  const syncedRef = useRef({
    name: team?.name ?? "",
    description: team?.description ?? "",
  });
  useEffect(() => {
    if (!team) return;
    const prev = syncedRef.current;
    const next = { name: team.name, description: team.description ?? "" };
    syncedRef.current = next;
    setName((current) => (current === prev.name ? next.name : current));
    setDescription(
      (current) => (current === prev.description ? next.description : current),
    );
  }, [team]);

  // Self-leave (Batch 6 §6): DELETE /api/teams/{id}/members/{me} — the same
  // endpoint shape as removeMember, addressed at ourselves. The owner never
  // sees the action (MemberTable gates on role + currentUserId).
  const leaveTeam = useMutation({
    mutationFn: () => api.teams.removeMember(teamId, currentUserId as number),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.team(teamId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.teamsAll });
      toast.success("You left the team");
      onDelete();
    },
    onError: (error: ApiError) =>
      toast.error("Could not leave team", error.message),
  });

  if (!team) {
    // A refetch that now 404s (team deleted elsewhere) must not blank the
    // page (audit W4): surface the same ErrorState the parent uses.
    return (
      <ErrorState
        title="Team unavailable"
        message={resourceErrorMessage(teamQuery.error, "team")}
        onRetry={() => void teamQuery.refetch()}
        retrying={teamQuery.isFetching}
      />
    );
  }

  const nameDirty = name.trim() !== team.name;
  const nameValid = name.trim().length >= 2;
  const descDirty = description !== (team.description ?? "");
  const dirty = (nameDirty && nameValid) || descDirty;
  const projects = projectsQuery.data?.items ?? [];

  return (
    <>
      <PageHeader
        title={team.name}
        description={pluralize(team.members.length, "member")}
        breadcrumbs={
          <>
            <Link href="/teams" className="hover:text-accent-strong">
              Teams
            </Link>
            <span className="mx-1">/</span>
            <span>{team.name}</span>
          </>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <SectionCard title="Members">
          <MemberTable
            idPrefix="team"
            members={team.members}
            canManage={canEditTeam(role)}
            invitePending={membersApi.invite.isPending}
            onInvite={(email, inviteRole) =>
              membersApi.invite.mutateAsync({ email, role: inviteRole })
            }
            roleBusyId={roleBusyId}
            removeBusyId={removingId}
            onChangeRole={(userId, nextRole) => {
              setRoleBusyId(userId);
              membersApi.changeRole.mutate(
                { userId, role: nextRole },
                { onSettled: () => setRoleBusyId(null) },
              );
            }}
            onRequestRemove={(member) => setPendingRemove(member)}
            leave={{
              currentUserId,
              onRequestLeave: () => setPendingLeave(true),
              busy: leaveTeam.isPending,
            }}
          />

          <ConfirmDialog
            open={pendingRemove !== null}
            title={`Remove ${pendingRemove?.username ?? "member"}?`}
            description="They lose access to this team immediately. Projects keep working."
            confirmLabel="Remove member"
            busy={removingId !== null}
            onCancel={() => setPendingRemove(null)}
            onConfirm={() => {
              if (!pendingRemove) return;
              const member = pendingRemove;
              setRemovingId(member.user_id);
              membersApi.removeMember.mutate(member.user_id, {
                onSettled: () => {
                  setRemovingId(null);
                  setPendingRemove(null);
                },
              });
            }}
          />

          <ConfirmDialog
            open={pendingLeave}
            title="Leave this team?"
            description="You lose access immediately. Projects that use this team keep working."
            confirmLabel="Leave team"
            busy={leaveTeam.isPending}
            onCancel={() => setPendingLeave(false)}
            onConfirm={() =>
              leaveTeam.mutate(undefined, {
                onSettled: () => setPendingLeave(false),
              })
            }
          />
        </SectionCard>

        <div className="space-y-4">
          {canEditTeam(role) && (
            <SectionCard title="Team settings">
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  // Partial update: send only what changed. A null
                  // description clears the stored value server-side.
                  const payload: TeamUpdateInput = {};
                  if (nameDirty && nameValid) payload.name = name.trim();
                  if (descDirty) payload.description = description.trim() || null;
                  if (Object.keys(payload).length > 0) updateTeam.mutate(payload);
                }}
              >
                <div className="flex items-end gap-3">
                  <Field label="Team name" htmlFor="team-rename" className="min-w-40 flex-1">
                    <Input
                      id="team-rename"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      maxLength={120}
                    />
                  </Field>
                  <button
                    type="submit"
                    className="btn btn-secondary"
                    disabled={!dirty || updateTeam.isPending}
                  >
                    {updateTeam.isPending ? "Saving…" : "Save"}
                  </button>
                </div>
                <Field label="Description" htmlFor="team-description">
                  <Textarea
                    id="team-description"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    rows={3}
                    placeholder="What does this team own? Shown on team cards."
                    // Server cap (audit-7 F4): Field(max_length=65536).
                    maxLength={65536}
                  />
                </Field>
              </form>
              {/* The save button ignores short names; say why instead of
                  failing silently (Batch 6 §6). */}
              {name.trim().length < 2 && (
                <p className="mt-2 text-caption text-ink-3">
                  Team name must be at least 2 characters.
                </p>
              )}
            </SectionCard>
          )}

          <SectionCard title="Projects using this team">
            {projectsQuery.isLoading ? (
              <SkeletonRows rows={3} />
            ) : projectsQuery.isError ? (
              // §5.3: same class of fix as the dashboard/activity sections —
              // a failed query must not read as "no linked projects".
              <InlineError
                message={
                  projectsQuery.error instanceof Error
                    ? projectsQuery.error.message
                    : undefined
                }
                onRetry={() => void projectsQuery.refetch()}
                retrying={projectsQuery.isFetching}
              />
            ) : projects.length === 0 ? (
              <InlineEmpty
                title="No linked projects"
                description="Projects that pick this team in their settings show up here."
                className="py-4"
              />
            ) : (
              <ul>
                {projects.map((project) => (
                  <li key={project.id}>
                    <Link
                      href={`/projects/${project.id}`}
                      className="-mx-2 flex h-9 items-center justify-between gap-2 rounded-md px-2 text-ui font-medium text-ink-1 transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      <span className="truncate">{project.name}</span>
                      <Icon icon={ChevronRight} className="h-4 w-4 shrink-0 text-ink-3" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          {canDeleteTeam(role) && (
            // Hairline-bordered quiet card (plan §4.8): the red fill stays
            // reserved for the confirm dialog's final action.
            <section className="rounded-lg border border-line bg-surface p-4">
              <h2 className="text-body font-semibold text-ink-1">Danger zone</h2>
              <p className="mt-0.5 text-caption text-ink-3">
                Deleting a team removes everyone&apos;s membership. Projects and
                tasks are untouched — they just stop being linked to this team.
              </p>
              <button
                type="button"
                className="btn btn-danger mt-3"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Delete team
              </button>
              <ConfirmDialog
                open={confirmDelete}
                title={`Delete “${team.name}”?`}
                description="Everyone loses their membership in this team. Projects and tasks are untouched — they just stop being linked to it."
                confirmLabel="Delete team"
                busy={deleteTeam.isPending}
                onCancel={() => setConfirmDelete(false)}
                onConfirm={() => deleteTeam.mutate(team.id, { onSuccess: onDelete })}
              />
            </section>
          )}
        </div>
      </div>
    </>
  );
}
"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ChevronRight, Trash2 } from "lucide-react";
import { PageHeader, SectionCard } from "@/components/shell/Blocks";
import { ConfirmDialog } from "@/components/ui/Modal";
import { ErrorState, InlineEmpty, InlineError, SkeletonRows } from "@/components/ui/States";
import { Field, Input } from "@/components/ui/Field";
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
import { ApiError } from "@/services/api";
import { effectiveTeamRole, canDeleteTeam, canEditTeam } from "@/utils/rbac";
import type { Role } from "@/types/api";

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
          teamQuery.error instanceof ApiError
            ? teamQuery.error.status === 404 || teamQuery.error.status === 403
              ? "This team does not exist or you do not have access."
              : teamQuery.error.message
            : undefined
        }
        onRetry={() => void teamQuery.refetch()}
        retrying={teamQuery.isFetching}
      />
    );
  }

  return <TeamWorkspace teamId={team.id} role={role} onDelete={() => router.push("/teams")} />;
}

function TeamWorkspace({
  teamId,
  role,
  onDelete,
}: {
  teamId: number;
  role: Role | null;
  onDelete: () => void;
}) {
  const teamQuery = useTeam(teamId);
  const team = teamQuery.data;
  const membersApi = useTeamMemberMutations(teamId);
  const updateTeam = useUpdateTeam(teamId);
  const deleteTeam = useDeleteTeam();
  const projectsQuery = useProjects({ team_id: teamId, page_size: 50 });

  const [name, setName] = useState(team?.name ?? "");
  // Per-row pending flags so one in-flight mutation never freezes the table
  // (IMPROVEMENT_PLAN §5.4).
  const [roleBusyId, setRoleBusyId] = useState<number | null>(null);
  const [removingId, setRemovingId] = useState<number | null>(null);
  const [pendingRemove, setPendingRemove] = useState<MemberTableRow | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!team) return null;

  const dirty = name.trim() !== team.name && name.trim().length >= 2;
  const projects = projectsQuery.data?.items ?? [];

  return (
    <>
      <PageHeader
        title={team.name}
        description={`${team.members.length} member(s)`}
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
        </SectionCard>

        <div className="space-y-4">
          {canEditTeam(role) && (
            <SectionCard title="Team settings">
              <form
                className="flex items-end gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  updateTeam.mutate(name.trim());
                }}
              >
                <Field label="Team name" htmlFor="team-rename" className="min-w-40 flex-1">
                  <Input
                    id="team-rename"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    maxLength={80}
                  />
                </Field>
                <button
                  type="submit"
                  className="btn btn-secondary"
                  disabled={!dirty || updateTeam.isPending}
                >
                  {updateTeam.isPending ? "Saving…" : "Rename"}
                </button>
              </form>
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
                Deleting a team removes membership; linked projects keep working.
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
                description="Members are removed; projects that used this team keep working."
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
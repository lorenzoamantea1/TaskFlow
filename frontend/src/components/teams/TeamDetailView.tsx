"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { PageHeader, SectionCard } from "@/components/shell/Blocks";
import { ConfirmDialog } from "@/components/ui/Modal";
import { ErrorState } from "@/components/ui/States";
import { Field, Input, Select } from "@/components/ui/Field";
import { Avatar } from "@/components/ui/Avatar";
import { PillBadge } from "@/components/ui/Badge";
import { useDeleteTeam, useTeam, useTeamMemberMutations, useUpdateTeam } from "@/hooks/useTeams";
import { useProjects } from "@/hooks/useProjects";
import { useAuthStore } from "@/stores/auth";
import { ApiError } from "@/services/api";
import { effectiveTeamRole, canDeleteTeam, canEditTeam, isOwnerRow } from "@/utils/rbac";
import { ROLES, type Role } from "@/types/api";
import { ROLE_BADGE, ROLE_LABELS } from "@/utils/labels";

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
        <div className="card h-16 animate-pulse" />
        <div className="card h-64 animate-pulse" />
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
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("member");
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!team) return null;

  const dirty = name.trim() !== team.name && name.trim().length >= 2;

  return (
    <>
      <PageHeader
        title={team.name}
        description={`${team.members.length} member(s)`}
        breadcrumbs={
          <>
            <Link href="/teams" className="hover:text-indigo-600">
              Teams
            </Link>
            <span className="mx-1">/</span>
            <span>{team.name}</span>
          </>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <SectionCard title="Members">
          {canEditTeam(role) && (
            <form
              className="mb-4 flex flex-wrap items-end gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (!email.trim()) return;
                membersApi.invite.mutate(
                  { email: email.trim(), role: inviteRole },
                  { onSuccess: () => setEmail("") },
                );
              }}
            >
              <Field label="Invite by email" htmlFor="team-invite-email" className="min-w-48 flex-1">
                <Input
                  id="team-invite-email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="teammate@example.com"
                />
              </Field>
              <Field label="Role" htmlFor="team-invite-role">
                <Select
                  id="team-invite-role"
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
              <button type="submit" className="btn btn-primary" disabled={membersApi.invite.isPending}>
                {membersApi.invite.isPending ? "Inviting…" : "Invite"}
              </button>
            </form>
          )}

          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {team.members.map((member) => (
              <li key={member.user_id} className="flex flex-wrap items-center gap-3 py-3">
                <Avatar name={member.username} avatarUrl={member.avatar_url} size="sm" />
                <div className="min-w-32 flex-1">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {member.username}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{member.email}</p>
                </div>
                {isOwnerRow(member.role) ? (
                  <PillBadge className={ROLE_BADGE.owner}>{ROLE_LABELS.owner}</PillBadge>
                ) : canEditTeam(role) ? (
                  <Select
                    aria-label={`Role for ${member.username}`}
                    value={member.role}
                    className="w-auto"
                    disabled={membersApi.changeRole.isPending}
                    onChange={(event) =>
                      membersApi.changeRole.mutate({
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
                {!isOwnerRow(member.role) && canEditTeam(role) && (
                  <button
                    type="button"
                    className="btn btn-ghost text-red-600 dark:text-red-400"
                    disabled={membersApi.removeMember.isPending}
                    onClick={() => membersApi.removeMember.mutate(member.user_id)}
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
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
                  className="btn btn-primary"
                  disabled={!dirty || updateTeam.isPending}
                >
                  {updateTeam.isPending ? "Saving…" : "Rename"}
                </button>
              </form>
            </SectionCard>
          )}

          <SectionCard title="Projects using this team">
            <ul className="space-y-2">
              {(projectsQuery.data?.items ?? []).map((project) => (
                <li key={project.id}>
                  <Link
                    href={`/projects/${project.id}`}
                    className="block rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    {project.name}
                  </Link>
                </li>
              ))}
              {projectsQuery.data && projectsQuery.data.items.length === 0 && (
                <li className="text-sm text-slate-400">No projects are linked to this team yet.</li>
              )}
            </ul>
          </SectionCard>

          {canDeleteTeam(role) && (
            <SectionCard title="Danger zone">
              <button
                type="button"
                className="btn btn-danger"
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
            </SectionCard>
          )}
        </div>
      </div>
    </>
  );
}

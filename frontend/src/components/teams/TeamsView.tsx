"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarDays, KanbanSquare, Plus, Trash2, Users } from "lucide-react";
import { PageHeader } from "@/components/shell/Blocks";
import { AvatarGroup } from "@/components/ui/Avatar";
import { PillBadge } from "@/components/ui/Badge";
import { EmptyState, ErrorState, SkeletonCard } from "@/components/ui/States";
import { Field, Input, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Menu } from "@/components/ui/Menu";
import { Modal, ConfirmDialog } from "@/components/ui/Modal";
import { useCreateTeam, useDeleteTeam, useTeams } from "@/hooks/useTeams";
import { useProjects } from "@/hooks/useProjects";
import { useAuthStore } from "@/stores/auth";
import { canDeleteTeam, effectiveTeamRole } from "@/utils/rbac";
import { ROLE_BADGE, ROLE_LABELS } from "@/utils/labels";
import { formatDate } from "@/utils/dates";
import { cn } from "@/utils/cn";
import type { Role, Team } from "@/types/api";

export function TeamsView() {
  const user = useAuthStore((state) => state.user);
  const teamsQuery = useTeams({ page_size: 100 });
  // Projects power the per-card "N projects" meta; teams exist to group
  // projects, so the count is the most meaningful signal on the card.
  const projectsQuery = useProjects({ page_size: 100 });
  const projectCounts = useMemo(() => {
    if (!projectsQuery.data) return null;
    const counts = new Map<number, number>();
    for (const project of projectsQuery.data.items) {
      if (project.team_id === null) continue;
      counts.set(project.team_id, (counts.get(project.team_id) ?? 0) + 1);
    }
    return counts;
  }, [projectsQuery.data]);
  const createTeam = useCreateTeam();
  const deleteTeam = useDeleteTeam();
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Team | null>(null);

  const submit = () => {
    if (name.trim().length < 2) {
      setError("Team name must be at least 2 characters.");
      return;
    }
    createTeam.mutate(
      { name: name.trim(), description: description.trim() || null },
      {
        onSuccess: () => {
          setCreateOpen(false);
          setName("");
          setDescription("");
          setError(null);
        },
      },
    );
  };

  return (
    <>
      <PageHeader
        title="Teams"
        description="Groups of people you share projects with."
        actions={
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="btn btn-primary"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New team
          </button>
        }
      />

      {teamsQuery.isLoading && (
        <div className="grid gap-4 sm:grid-cols-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      )}

      {teamsQuery.isError && (
        <ErrorState
          title="Teams could not be loaded"
          onRetry={() => void teamsQuery.refetch()}
          retrying={teamsQuery.isFetching}
        />
      )}

      {teamsQuery.data && teamsQuery.data.items.length === 0 && (
        <EmptyState
          icon={<Users className="h-6 w-6" aria-hidden="true" />}
          title="No teams yet"
          description="Create a team to invite people and share whole project groups."
          action={
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="btn btn-primary"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New team
            </button>
          }
        />
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {(teamsQuery.data?.items ?? []).map((team) => {
          const yourRole = effectiveTeamRole(team, user?.id);
          const canDelete = canDeleteTeam(yourRole);
          return (
            <TeamCard
              key={team.id}
              team={team}
              yourRole={yourRole}
              projectCount={projectCounts?.get(team.id) ?? null}
              canDelete={canDelete}
              onDelete={() => setPendingDelete(team)}
            />
          );
        })}
      </div>

      <Modal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setError(null);
        }}
        title="New team"
        size="sm"
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setCreateOpen(false);
                setError(null);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={submit}
              disabled={createTeam.isPending}
            >
              {createTeam.isPending ? "Creating…" : "Create team"}
            </button>
          </>
        }
      >
        <Field label="Team name" htmlFor="team-name" required error={error ?? undefined}>
          <Input
            id="team-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Platform team"
            maxLength={120}
            invalid={Boolean(error)}
          />
        </Field>
        <Field label="Description" htmlFor="team-description" className="mt-3">
          <Textarea
            id="team-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            placeholder="What does this team own? (optional)"
            // Server cap (audit-7 F4): Field(max_length=65536).
            maxLength={65536}
          />
        </Field>
      </Modal>

      <ConfirmDialog
        open={pendingDelete !== null}
        title={`Delete “${pendingDelete?.name ?? ""}”?`}
        description="Everyone loses their membership in this team. Projects and tasks are untouched — they just stop being linked to it."
        confirmLabel="Delete team"
        busy={deleteTeam.isPending}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (!pendingDelete) return;
          deleteTeam.mutate(pendingDelete.id, { onSuccess: () => setPendingDelete(null) });
        }}
      />
    </>
  );
}

/**
 * Team list card: same anatomy as the project card — name + quiet chip in
 * the header, avatar stack, and a meta footer (members · projects · created).
 * The chip is your role in the team; the project count comes from the shared
 * projects query (hidden until it loads, so it never flashes a fake 0). The
 * whole card is a link; the kebab (owner-gated Delete) sits above it and is
 * revealed with pure CSS (group-hover), like ProjectCard.
 */
function TeamCard({
  team,
  yourRole,
  projectCount,
  canDelete,
  onDelete,
}: {
  team: Team;
  yourRole: Role | null;
  projectCount: number | null;
  canDelete: boolean;
  onDelete: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const memberCount = team.members.length;

  return (
    <article className="card card-hover group relative flex flex-col gap-3 p-5">
      <Link
        href={`/teams/${team.id}`}
        aria-hidden="true"
        tabIndex={-1}
        className="absolute inset-0 rounded-lg"
      />
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 truncate text-body font-semibold text-ink-1">
          <Link href={`/teams/${team.id}`} className="hover:text-accent-strong">
            {team.name}
          </Link>
        </h2>
        <div className="flex shrink-0 items-center gap-2">
          {yourRole && (
            <PillBadge className={ROLE_BADGE[yourRole]}>{ROLE_LABELS[yourRole]}</PillBadge>
          )}
          {canDelete && (
            <div
              className={cn(
                // z-10 lifts the kebab above the stretched card link; hover
                // reveal is pure CSS (group-hover) — same pattern as
                // ProjectCard (Batch 6 §7).
                "relative z-10 opacity-0 transition-opacity",
                "group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100",
                menuOpen && "opacity-100",
              )}
            >
              <Menu
                label={`Actions for ${team.name}`}
                width="w-40"
                onOpenChange={setMenuOpen}
                items={[
                  {
                    key: "delete",
                    label: "Delete team",
                    icon: <Icon icon={Trash2} className="h-4 w-4" />,
                    danger: true,
                    onSelect: onDelete,
                  },
                ]}
              />
            </div>
          )}
        </div>
      </div>

      {team.description && (
        <p className="line-clamp-2 text-caption text-ink-3">{team.description}</p>
      )}

      <AvatarGroup
        size="xs"
        people={team.members.map((m) => ({
          name: m.username,
          avatarUrl: m.avatar_url,
        }))}
      />

      <div className="flex min-w-0 items-center gap-3 text-micro text-ink-3">
        <span className="inline-flex items-center gap-1">
          <Icon icon={Users} className="h-3.5 w-3.5" />
          {memberCount} member{memberCount === 1 ? "" : "s"}
        </span>
        {projectCount !== null && (
          <span className="inline-flex items-center gap-1">
            <Icon icon={KanbanSquare} className="h-3.5 w-3.5" />
            {projectCount} project{projectCount === 1 ? "" : "s"}
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <Icon icon={CalendarDays} className="h-3.5 w-3.5" />
          Created {formatDate(team.created_at)}
        </span>
      </div>
    </article>
  );
}
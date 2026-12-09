"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, Trash2, Users } from "lucide-react";
import { PageHeader } from "@/components/shell/Blocks";
import { AvatarGroup } from "@/components/ui/Avatar";
import { EmptyState, ErrorState, SkeletonCard } from "@/components/ui/States";
import { Field, Input } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Menu } from "@/components/ui/Menu";
import { Modal, ConfirmDialog } from "@/components/ui/Modal";
import { useCreateTeam, useDeleteTeam, useTeams } from "@/hooks/useTeams";
import { useAuthStore } from "@/stores/auth";
import { canDeleteTeam, effectiveTeamRole } from "@/utils/rbac";
import type { Team } from "@/types/api";

export function TeamsView() {
  const user = useAuthStore((state) => state.user);
  const teamsQuery = useTeams({ page_size: 100 });
  const createTeam = useCreateTeam();
  const deleteTeam = useDeleteTeam();
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Team | null>(null);

  const submit = () => {
    if (name.trim().length < 2) {
      setError("Team name must be at least 2 characters.");
      return;
    }
    createTeam.mutate(
      { name: name.trim() },
      {
        onSuccess: () => {
          setCreateOpen(false);
          setName("");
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
          const canDelete = canDeleteTeam(effectiveTeamRole(team, user?.id));
          return (
            <TeamCard
              key={team.id}
              team={team}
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
            maxLength={80}
            invalid={Boolean(error)}
          />
        </Field>
      </Modal>

      <ConfirmDialog
        open={pendingDelete !== null}
        title={`Delete “${pendingDelete?.name ?? ""}”?`}
        description="Members are removed; projects that used this team keep working."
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
 * Team list card (plan §4.8): same anatomy as the project card minus the
 * progress bar — name, mono member count, 20px avatar stack, kebab. The whole
 * card is a link; the kebab (owner-gated Delete) sits above it.
 */
function TeamCard({
  team,
  canDelete,
  onDelete,
}: {
  team: Team;
  canDelete: boolean;
  onDelete: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [hovered, setHovered] = useState(false);

  return (
    <article
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="card card-hover group relative p-5"
    >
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
          <span className="num text-caption text-ink-3">
            {team.members.length} member{team.members.length === 1 ? "" : "s"}
          </span>
          {canDelete && (
            <div
              className={
                "relative z-10 transition-opacity group-focus-within:opacity-100 " +
                (hovered || menuOpen
                  ? "opacity-100"
                  : "opacity-0 pointer-coarse:opacity-100")
              }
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
      <div className="mt-4">
        <AvatarGroup
          size="xs"
          people={team.members.map((m) => ({
            name: m.username,
            avatarUrl: m.avatar_url,
          }))}
        />
      </div>
    </article>
  );
}
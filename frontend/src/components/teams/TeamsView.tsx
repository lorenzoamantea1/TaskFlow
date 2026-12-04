"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, Users } from "lucide-react";
import { PageHeader } from "@/components/shell/Blocks";
import { AvatarGroup } from "@/components/ui/Avatar";
import { EmptyState, ErrorState, SkeletonCard } from "@/components/ui/States";
import { Field, Input } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { useCreateTeam, useTeams } from "@/hooks/useTeams";

export function TeamsView() {
  const teamsQuery = useTeams({ page_size: 100 });
  const createTeam = useCreateTeam();
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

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
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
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

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {(teamsQuery.data?.items ?? []).map((team) => (
          <Link key={team.id} href={`/teams/${team.id}`} className="card card-hover block p-5">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {team.name}
              </h2>
              <span className="text-xs text-slate-400">{team.members.length} members</span>
            </div>
            <div className="mt-4">
              <AvatarGroup
                people={team.members.map((m) => ({
                  name: m.username,
                  avatarUrl: m.avatar_url,
                }))}
              />
            </div>
          </Link>
        ))}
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
    </>
  );
}

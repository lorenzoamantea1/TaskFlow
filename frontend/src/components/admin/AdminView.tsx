"use client";

import { useDeferredValue, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader, SectionCard, StatCard } from "@/components/shell/Blocks";
import { Avatar } from "@/components/ui/Avatar";
import { PillBadge } from "@/components/ui/Badge";
import { Input } from "@/components/ui/Field";
import { ConfirmDialog } from "@/components/ui/Modal";
import { Menu } from "@/components/ui/Menu";
import { ErrorState, Skeleton, SkeletonRows, SkeletonStats } from "@/components/ui/States";
import { useAdminMutations, useAdminOverview, useAdminUsers } from "@/hooks/useAdmin";
import { useAuthStore } from "@/stores/auth";
import { formatDate } from "@/utils/dates";
import { cn } from "@/utils/cn";
import type { AdminUser } from "@/types/api";

const PAGE_SIZE = 10;

const VERIFIED_BADGE = "bg-status-completed-tint text-status-completed-text ring-status-completed-dot/25";
const UNVERIFIED_BADGE = "bg-status-todo-tint text-status-todo-text ring-status-todo-dot/25";
const LOCKED_BADGE = "bg-danger-tint text-danger-text ring-danger/25";
const CLOSED_BADGE = "bg-danger-tint text-danger-text ring-danger/25";
const ADMIN_BADGE = "bg-accent-soft text-accent-strong ring-accent/25";

/**
 * The one rich moment on this screen: one bar per day of the signup series.
 * Empty days stay visible (faint) so a quiet week reads as a quiet week
 * instead of a gap in the data.
 */
function SignupSparkline({ signups }: { signups: { date: string; count: number }[] }) {
  const max = Math.max(1, ...signups.map((entry) => entry.count));
  const width = 560;
  const height = 72;
  const gap = 4;
  const bar = (width - gap * (signups.length - 1)) / signups.length;
  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-16 w-full text-accent-strong"
        role="img"
        aria-label={`New accounts per day for the last ${signups.length} days`}
        preserveAspectRatio="none"
      >
        {signups.map((entry, index) => {
          const barHeight = Math.max(2, Math.round((entry.count / max) * (height - 8)));
          return (
            <rect
              key={entry.date}
              x={index * (bar + gap)}
              y={height - barHeight}
              width={bar}
              height={barHeight}
              rx={2}
              fill="currentColor"
              opacity={entry.count === 0 ? 0.22 : 0.9}
            />
          );
        })}
      </svg>
      <p className="mt-2 flex justify-between text-caption text-ink-3">
        <span>{signups[0]?.date}</span>
        <span>{signups[signups.length - 1]?.date}</span>
      </p>
    </div>
  );
}

/**
 * Platform administration: counters, the signup series, the attention block
 * and the user directory with its two row controls (admin flag, lock
 * release). Non-admins never see this: the sidebar hides the entry and the
 * route bounces them to the dashboard.
 */
export function AdminView() {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const isAdmin = !!user?.is_admin;

  useEffect(() => {
    if (user && !isAdmin) router.replace("/dashboard");
  }, [user, isAdmin, router]);

  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  // Reset pagination when the search term changes — in render, not an effect,
  // per the React "state from props" pattern (same idiom as ProjectsView).
  const [seenQuery, setSeenQuery] = useState(deferredQuery);
  const [page, setPage] = useState(1);
  if (seenQuery !== deferredQuery) {
    setSeenQuery(deferredQuery);
    setPage(1);
  }

  const overviewQuery = useAdminOverview();
  const usersQuery = useAdminUsers({
    q: deferredQuery || undefined,
    page,
    page_size: PAGE_SIZE,
  });
  const { setAdmin, unlock, close, reopen, remove, forceReset, resend } = useAdminMutations();
  const [pendingDelete, setPendingDelete] = useState<AdminUser | null>(null);

  if (!user || !isAdmin) return null;

  if (overviewQuery.isLoading || usersQuery.isLoading) {
    return (
      <>
        <PageHeader title="Admin" />
        <SkeletonStats />
        <div className="mt-4 grid gap-4 xl:grid-cols-3">
          <Skeleton className="h-40 xl:col-span-2" />
          <Skeleton className="h-40" />
        </div>
        <div className="mt-4">
          <SkeletonRows rows={5} />
        </div>
      </>
    );
  }

  if (overviewQuery.isError || !overviewQuery.data || usersQuery.isError || !usersQuery.data) {
    return (
      <>
        <PageHeader title="Admin" />
        <ErrorState
          message="The administration surface could not load."
          onRetry={() => {
            void overviewQuery.refetch();
            void usersQuery.refetch();
          }}
          retrying={overviewQuery.isFetching || usersQuery.isFetching}
        />
      </>
    );
  }

  const overview = overviewQuery.data;
  const users = usersQuery.data;
  const totalPages = Math.max(1, Math.ceil(users.total / PAGE_SIZE));
  const signupTotal = overview.signups.reduce((sum, entry) => sum + entry.count, 0);
  const first = users.total === 0 ? 0 : (users.page - 1) * PAGE_SIZE + 1;
  const last = Math.min(users.page * PAGE_SIZE, users.total);

  return (
    <>
      <PageHeader
        title="Admin"
        description="Platform accounts, login locks and the administration controls."
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Users" value={overview.counts.users} hint="accounts on the platform" />
        <StatCard label="Projects" value={overview.counts.projects} hint="all projects" />
        <StatCard label="Tasks" value={overview.counts.tasks} hint="across every project" />
        <StatCard label="Teams" value={overview.counts.teams} hint="all teams" />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <SectionCard
          title="New accounts"
          description={`One bar per day for the last ${overview.signups.length} days.`}
          className="xl:col-span-2"
        >
          <SignupSparkline signups={overview.signups} />
          <p className="mt-3 text-caption text-ink-2">
            {signupTotal} account{signupTotal === 1 ? "" : "s"} joined in this window.
          </p>
        </SectionCard>
        <SectionCard title="Needs attention">
          <ul className="space-y-4">
            <li>
              <div className="flex items-start justify-between gap-3">
                <p className="text-ui font-medium text-ink-1">Locked accounts</p>
                <span
                  className={cn(
                    "font-mono text-base tabular-nums",
                    overview.locked_accounts > 0 ? "text-danger-text" : "text-ink-2",
                  )}
                >
                  {overview.locked_accounts}
                </span>
              </div>
              <p className="mt-1 text-caption text-ink-3">
                Five failed logins hold the key for 15 minutes. Release early from the
                directory.
              </p>
            </li>
            <li>
              <div className="flex items-start justify-between gap-3">
                <p className="text-ui font-medium text-ink-1">Unverified accounts</p>
                <span className="font-mono text-base tabular-nums text-ink-2">
                  {overview.unverified_accounts}
                </span>
              </div>
              <p className="mt-1 text-caption text-ink-3">
                Never opened the verification mail. They can sign in, but never did.
              </p>
            </li>
          </ul>
        </SectionCard>
      </div>

      <SectionCard
        title="Directory"
        className="mt-4"
        description="Who has an account, who holds the admin flag and who is locked out."
        actions={
          <Input
            id="admin-user-search"
            type="search"
            value={query}
            placeholder="Search name or email"
            className="h-9 w-56"
            aria-label="Search users by name or email"
            onChange={(event) => setQuery(event.target.value)}
          />
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className="px-2 py-2 text-caption font-medium text-ink-3">
                  User
                </th>
                <th scope="col" className="px-2 py-2 text-caption font-medium text-ink-3">
                  Status
                </th>
                <th scope="col" className="px-2 py-2 text-caption font-medium text-ink-3">
                  Joined
                </th>
                <th
                  scope="col"
                  className="px-2 py-2 text-right text-caption font-medium text-ink-3"
                >
                  Administration
                </th>
              </tr>
            </thead>
            <tbody>
              {users.items.map((row) => {
                const locked = row.locked_until !== null;
                const adminBusy = setAdmin.isPending && setAdmin.variables?.id === row.id;
                const unlockBusy = unlock.isPending && unlock.variables === row.id;
                return (
                  <tr key={row.id} className="border-b border-line last:border-0">
                    <td className="px-2 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <Avatar name={row.username} avatarUrl={row.avatar_url} size="sm" />
                        <div>
                          <p className="text-ui font-medium text-ink-1">
                            {row.username}
                            {row.id === user.id && (
                              <span className="ml-1.5 text-caption font-normal text-ink-3">you</span>
                            )}
                          </p>
                          <p className="text-caption text-ink-3">{row.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        {row.is_admin && <PillBadge className={ADMIN_BADGE}>Admin</PillBadge>}
                        <PillBadge className={row.is_verified ? VERIFIED_BADGE : UNVERIFIED_BADGE}>
                          {row.is_verified ? "Verified" : "Unverified"}
                        </PillBadge>
                        {locked && <PillBadge className={LOCKED_BADGE}>Locked</PillBadge>}
                        {row.closed_at !== null && (
                          <PillBadge className={CLOSED_BADGE}>Closed</PillBadge>
                        )}
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-caption text-ink-2">
                      {formatDate(row.created_at)}
                    </td>
                    <td className="px-2 py-2.5">
                      <div className="flex justify-end gap-2">
                        {locked && (
                          <button
                            type="button"
                            className="btn btn-ghost h-8 px-2.5"
                            disabled={unlockBusy}
                            onClick={() => unlock.mutate(row.id)}
                          >
                            Unlock
                          </button>
                        )}
                        {!row.is_admin ? (
                          <button
                            type="button"
                            className="btn btn-ghost h-8 px-2.5"
                            disabled={adminBusy}
                            onClick={() => setAdmin.mutate({ id: row.id, is_admin: true })}
                          >
                            Make admin
                          </button>
                        ) : row.id !== user.id ? (
                          <button
                            type="button"
                            className="btn btn-ghost h-8 px-2.5"
                            disabled={adminBusy}
                            onClick={() => setAdmin.mutate({ id: row.id, is_admin: false })}
                          >
                            Demote
                          </button>
                        ) : null}
                        <Menu
                          label={`Actions for ${row.username}`}
                          width="w-52"
                          items={[
                            {
                              key: "close",
                              label: row.closed_at !== null ? "Reopen account" : "Close account",
                              // Closing or deleting yourself locks the door from
                              // the inside; the backend guards it too (422).
                              disabled: row.id === user.id,
                              onSelect: () =>
                                row.closed_at !== null
                                  ? reopen.mutate(row.id)
                                  : close.mutate(row.id),
                            },
                            {
                              key: "reset",
                              label: "Force password reset",
                              disabled: row.id === user.id,
                              onSelect: () => forceReset.mutate(row.id),
                            },
                            {
                              key: "resend",
                              label: "Resend verification email",
                              onSelect: () => resend.mutate(row.id),
                            },
                            {
                              key: "delete",
                              label: "Delete account…",
                              danger: true,
                              disabled: row.id === user.id,
                              onSelect: () => setPendingDelete(row),
                            },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
              {users.items.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-2 py-6 text-center text-caption text-ink-3">
                    No accounts match {deferredQuery ? `“${deferredQuery}”` : "this filter"}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <ConfirmDialog
          open={pendingDelete !== null}
          title={`Delete ${pendingDelete?.username ?? "account"}?`}
          description="The account and everything they own — projects, tasks, comments — are removed for good. This cannot be undone."
          confirmLabel="Delete account"
          busy={remove.isPending}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            if (!pendingDelete) return;
            const target = pendingDelete;
            setPendingDelete(null);
            remove.mutate(target.id);
          }}
        />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-caption text-ink-3">
            Showing {first}–{last} of {users.total} accounts
            {deferredQuery ? ` matching “${deferredQuery}”` : ""} · page {users.page} of{" "}
            {totalPages}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-ghost h-8 px-2.5"
              disabled={users.page <= 1}
              onClick={() => setPage(users.page - 1)}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn btn-ghost h-8 px-2.5"
              disabled={users.page >= totalPages}
              onClick={() => setPage(users.page + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </SectionCard>
    </>
  );
}
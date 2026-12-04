"use client";

import { useState } from "react";
import Link from "next/link";
import { KeyRound, Mail } from "lucide-react";
import { PageHeader, SectionCard } from "@/components/shell/Blocks";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { useAuthStore } from "@/stores/auth";
import { useProjects } from "@/hooks/useProjects";
import { useTeams } from "@/hooks/useTeams";
import { api, ApiError } from "@/services/api";
import { toast } from "@/stores/toast";
import { formatDateTime } from "@/utils/dates";

export function ProfileView() {
  const user = useAuthStore((state) => state.user);
  const projectsQuery = useProjects({ page_size: 100 });
  const teamsQuery = useTeams({ page_size: 100 });
  const [sending, setSending] = useState(false);

  if (!user) {
    return <PageHeader title="Profile" description="Signed out — sign in again to view your profile." />;
  }

  const sendPasswordReset = async () => {
    setSending(true);
    try {
      const result = await api.auth.forgotPassword(user.email);
      if (result.debug_token) {
        toast.success("Reset link sent", "In debug mode the token is shown in the console.");
        // Dev convenience: the token would be emailed; log it for local testing.
        console.info("[TaskFlow] password reset token:", result.debug_token);
      } else {
        toast.success("Reset link sent", `Check ${user.email} for the reset link.`);
      }
    } catch (error) {
      toast.error("Could not send reset link", error instanceof ApiError ? error.message : undefined);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <PageHeader title="Profile" description="Your account across TaskFlow." />

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard title="Account">
          <div className="flex items-center gap-4">
            <Avatar name={user.username} avatarUrl={user.avatar_url} />
            <div>
              <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {user.username}
              </p>
              <p className="text-sm text-slate-500 dark:text-slate-400">{user.email}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Badge tone={user.is_verified ? "emerald" : "amber"}>
                  <Mail className="h-3 w-3" aria-hidden="true" />
                  {user.is_verified ? "Email verified" : "Email not verified"}
                </Badge>
              </div>
              <p className="mt-2 text-xs text-slate-400">
                Member since {formatDateTime(user.created_at)}
              </p>
            </div>
          </div>

          <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Password</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              We don’t change passwords in-app — send yourself a secure reset link instead.
            </p>
            <button
              type="button"
              className="btn btn-secondary mt-3"
              disabled={sending}
              onClick={() => void sendPasswordReset()}
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              {sending ? "Sending…" : "Send password reset link"}
            </button>
          </div>
        </SectionCard>

        <div className="space-y-4">
          <SectionCard title={`Projects (${projectsQuery.data?.total ?? 0})`}>
            <ul className="space-y-2">
              {(projectsQuery.data?.items ?? []).slice(0, 8).map((project) => (
                <li key={project.id}>
                  <Link
                    href={`/projects/${project.id}`}
                    className="block rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    {project.name}
                  </Link>
                </li>
              ))}
            </ul>
          </SectionCard>

          <SectionCard title={`Teams (${teamsQuery.data?.total ?? 0})`}>
            <ul className="space-y-2">
              {(teamsQuery.data?.items ?? []).slice(0, 8).map((team) => (
                <li key={team.id}>
                  <Link
                    href={`/teams/${team.id}`}
                    className="block rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    {team.name}
                  </Link>
                </li>
              ))}
            </ul>
          </SectionCard>
        </div>
      </div>
    </>
  );
}

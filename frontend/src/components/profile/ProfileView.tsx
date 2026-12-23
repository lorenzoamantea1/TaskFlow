"use client";

import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { ChevronRight, KeyRound, Mail, Send } from "lucide-react";
import { PageHeader, SectionCard } from "@/components/shell/Blocks";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Field, Input } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { InlineEmpty, InlineError, SkeletonRows } from "@/components/ui/States";
import { useAuthStore } from "@/stores/auth";
import { useProjects } from "@/hooks/useProjects";
import { useTeams } from "@/hooks/useTeams";
import { api, ApiError } from "@/services/api";
import { toast } from "@/stores/toast";
import { formatDate } from "@/utils/dates";
import { validateUsername } from "@/utils/validation";
import type { ProfileUpdateInput, User } from "@/types/api";

export function ProfileView() {
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const setTokens = useAuthStore((state) => state.setTokens);
  const projectsQuery = useProjects({ page_size: 100 });
  const teamsQuery = useTeams({ page_size: 100 });

  // Editable profile form (Batch 6 §5). Drafts reset whenever the session
  // user object changes (state-from-props pattern, same as SearchView) so a
  // successful save — or a bootstrap refresh — lands the inputs on the
  // server truth.
  const [usernameDraft, setUsernameDraft] = useState(user?.username ?? "");
  const [avatarDraft, setAvatarDraft] = useState(user?.avatar_url ?? "");
  const [seenUser, setSeenUser] = useState<User | null>(user);
  if (seenUser !== user) {
    setSeenUser(user);
    setUsernameDraft(user?.username ?? "");
    setAvatarDraft(user?.avatar_url ?? "");
  }

  // Change-password form. Drafts never persist — a reload wiping them is
  // the correct behaviour for secret material.
  const [currentDraft, setCurrentDraft] = useState("");
  const [newDraft, setNewDraft] = useState("");
  const [confirmDraft, setConfirmDraft] = useState("");

  const updateProfile = useMutation({
    mutationFn: api.auth.updateProfile,
    onSuccess: (updated) => {
      // Keep the session user in sync so the topbar/sidebar avatar and the
      // identity band reflect the change immediately (the auth store exposes
      // setUser for exactly this).
      setUser(updated);
      toast.success("Profile updated");
    },
    onError: (error: ApiError) =>
      toast.error(
        error.status === 409 ? "That username is already taken" : "Could not save profile",
        error.message,
      ),
  });

  const changePassword = useMutation({
    mutationFn: api.auth.changePassword,
    onSuccess: (tokens) => {
      // The server bumped the session epoch; seed the fresh pair so this
      // browser stays signed in while every other session dies.
      setTokens(tokens);
      setCurrentDraft("");
      setNewDraft("");
      setConfirmDraft("");
      toast.success("Password changed — other sessions signed out");
    },
    onError: (error: ApiError) =>
      toast.error("Could not change password", error.message),
  });

  const passwordsMatch = newDraft === confirmDraft;
  const canChangePassword =
    currentDraft !== "" &&
    newDraft !== "" &&
    confirmDraft !== "" &&
    passwordsMatch &&
    !changePassword.isPending;

  const submitPassword = (event: FormEvent) => {
    event.preventDefault();
    if (!canChangePassword) return;
    changePassword.mutate({
      current_password: currentDraft,
      new_password: newDraft,
    });
  };

  // useMutation keeps the pending state in the cache layer like every other
  // action in the app, instead of hand-rolled sending/resending flags
  // (audit W3).
  const sendPasswordReset = useMutation({
    mutationFn: (email: string) => api.auth.forgotPassword(email),
    onSuccess: (result, email) => {
      if (result.debug_token) {
        toast.success("Reset link sent", "In debug mode the token is shown in the console.");
        // Dev convenience: the token would be emailed; log it for local testing.
        console.info("[TaskFlow] password reset token:", result.debug_token);
      } else {
        toast.success("Reset link sent", `Check ${email} for the reset link.`);
      }
    },
    onError: (error: ApiError) =>
      toast.error("Could not send reset link", error.message),
  });

  // The endpoint is always-200 (no account enumeration), so a success toast
  // simply confirms the request left the building.
  const resendVerification = useMutation({
    mutationFn: () => api.auth.resendVerification(),
    onSuccess: () => {
      toast.success("Verification email sent", `Check ${user?.email} for the verification link.`);
    },
    onError: (error: ApiError) =>
      toast.error("Could not send verification email", error.message),
  });

  if (!user) {
    return <PageHeader title="Profile" description="Signed out — sign in again to view your profile." />;
  }

  const usernameError =
    usernameDraft !== user.username ? validateUsername(usernameDraft) : undefined;
  const avatarValue = avatarDraft.trim();
  const dirty =
    usernameDraft.trim() !== user.username || avatarValue !== (user.avatar_url ?? "");
  const canSave = dirty && !usernameError && !updateProfile.isPending;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    const input: ProfileUpdateInput = {};
    const username = usernameDraft.trim();
    if (username !== user.username) input.username = username;
    if (avatarValue !== (user.avatar_url ?? "")) {
      input.avatar_url = avatarValue || null;
    }
    // The API rejects an empty patch (422) — the button is disabled for this
    // case, but keep the guard explicit.
    if (Object.keys(input).length === 0) return;
    updateProfile.mutate(input);
  };

  return (
    <>
      <PageHeader title="Profile" description="Your account across TaskFlow." />

      {/* Identity band (plan §4.11): one surface sheet, not a form card. */}
      <section className="card mb-4 flex items-start gap-4 p-5">
        <Avatar name={user.username} avatarUrl={user.avatar_url} size="lg" />
        <div className="min-w-0">
          <h2 className="truncate text-xl font-medium text-ink-1">
            {user.username}
          </h2>
          <p className="truncate text-ui text-ink-3">{user.email}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone={user.is_verified ? "emerald" : "amber"}>
              <Icon icon={Mail} className="h-3 w-3" />
              {user.is_verified ? "Email verified" : "Email not verified"}
            </Badge>
            {!user.is_verified && (
              <>
                <span className="text-caption text-ink-3">
                  Verify via the link we email you after signup.
                </span>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={resendVerification.isPending}
                  onClick={() => resendVerification.mutate()}
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  {resendVerification.isPending ? "Sending…" : "Resend verification email"}
                </button>
              </>
            )}
          </div>
          <p className="num mt-2 text-micro text-ink-3">
            {/* Date only: hour/minute of joining is noise at this granularity. */}
            Member since {formatDate(user.created_at)}
          </p>
        </div>
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <SectionCard title="Profile details">
            <form onSubmit={submit} className="space-y-4">
              <div className="flex items-center gap-4">
                <Avatar
                  name={usernameDraft.trim() || user.username}
                  avatarUrl={avatarValue || null}
                  size="lg"
                />
                <div className="min-w-0 text-caption text-ink-3">
                  <p className="text-ui font-medium text-ink-1">
                    {usernameDraft.trim() || user.username}
                  </p>
                  <p className="mt-0.5">
                    {avatarValue ? "Avatar preview" : "No avatar set — initials are shown."}
                  </p>
                </div>
              </div>

              <Field
                label="Username"
                htmlFor="profile-username"
                required
                error={usernameError}
              >
                <Input
                  id="profile-username"
                  name="username"
                  autoComplete="username"
                  value={usernameDraft}
                  onChange={(event) => setUsernameDraft(event.target.value)}
                  maxLength={60}
                  invalid={Boolean(usernameError)}
                />
              </Field>

              <Field
                label="Avatar URL"
                htmlFor="profile-avatar"
                hint="Paste a link to an image (https://…). Leave empty for no avatar."
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id="profile-avatar"
                    type="url"
                    value={avatarDraft}
                    onChange={(event) => setAvatarDraft(event.target.value)}
                    placeholder="https://example.com/me.png"
                    className="min-w-48 flex-1"
                    // Server cap: avatar_url Field(max_length=500) — match it
                    // so an over-long paste fails at input, not with a 422
                    // (audit-6 F5, same family as the username/title caps).
                    maxLength={500}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={avatarValue === "" && (user.avatar_url ?? "") === ""}
                    onClick={() => setAvatarDraft("")}
                  >
                    Remove avatar
                  </button>
                </div>
              </Field>

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={!canSave}
                >
                  {updateProfile.isPending ? "Saving…" : "Save changes"}
                </button>
              </div>
            </form>
          </SectionCard>

          <SectionCard title="Password">
            <form onSubmit={submitPassword} className="space-y-4">
              <Field label="Current password" htmlFor="profile-current-password">
                <Input
                  id="profile-current-password"
                  type="password"
                  autoComplete="current-password"
                  value={currentDraft}
                  onChange={(event) => setCurrentDraft(event.target.value)}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="New password"
                  htmlFor="profile-new-password"
                  hint="At least 8 characters"
                >
                  <Input
                    id="profile-new-password"
                    type="password"
                    autoComplete="new-password"
                    value={newDraft}
                    onChange={(event) => setNewDraft(event.target.value)}
                  />
                </Field>
                <Field
                  label="Confirm new password"
                  htmlFor="profile-confirm-password"
                  error={
                    confirmDraft !== "" && !passwordsMatch
                      ? "The two passwords do not match"
                      : undefined
                  }
                >
                  <Input
                    id="profile-confirm-password"
                    type="password"
                    autoComplete="new-password"
                    value={confirmDraft}
                    onChange={(event) => setConfirmDraft(event.target.value)}
                  />
                </Field>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={!canChangePassword}
                >
                  {changePassword.isPending ? "Changing…" : "Change password"}
                </button>
              </div>
            </form>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <div>
                <p className="text-ui font-medium text-ink-1">Reset via email</p>
                <p className="mt-0.5 text-caption text-ink-3">
                  Forgotten the current password? Send yourself a secure reset link instead.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={sendPasswordReset.isPending}
                onClick={() => sendPasswordReset.mutate(user.email)}
              >
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                {sendPasswordReset.isPending ? "Sending…" : "Send password reset link"}
              </button>
            </div>
          </SectionCard>
        </div>

        <div className="space-y-4">
          <SectionCard title={`Projects (${projectsQuery.data?.total ?? 0})`}>
            {projectsQuery.isLoading ? (
              <SkeletonRows rows={3} />
            ) : projectsQuery.isError ? (
              <InlineError
                title="Projects could not be loaded"
                onRetry={() => void projectsQuery.refetch()}
                retrying={projectsQuery.isFetching}
                className="py-4"
              />
            ) : (projectsQuery.data?.items ?? []).length === 0 ? (
              <InlineEmpty title="No projects yet" className="py-4" />
            ) : (
              <ul>
                {(projectsQuery.data?.items ?? []).slice(0, 8).map((project) => (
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

          <SectionCard title={`Teams (${teamsQuery.data?.total ?? 0})`}>
            {teamsQuery.isLoading ? (
              <SkeletonRows rows={3} />
            ) : teamsQuery.isError ? (
              <InlineError
                title="Teams could not be loaded"
                onRetry={() => void teamsQuery.refetch()}
                retrying={teamsQuery.isFetching}
                className="py-4"
              />
            ) : (teamsQuery.data?.items ?? []).length === 0 ? (
              <InlineEmpty title="No teams yet" className="py-4" />
            ) : (
              <ul>
                {(teamsQuery.data?.items ?? []).slice(0, 8).map((team) => (
                  <li key={team.id}>
                    <Link
                      href={`/teams/${team.id}`}
                      className="-mx-2 flex h-9 items-center justify-between gap-2 rounded-md px-2 text-ui font-medium text-ink-1 transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      <span className="truncate">{team.name}</span>
                      <Icon icon={ChevronRight} className="h-4 w-4 shrink-0 text-ink-3" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      </div>
    </>
  );
}
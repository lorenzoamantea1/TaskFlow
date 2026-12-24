"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Field, Input } from "@/components/ui/Field";
import { useRequireAuth } from "@/hooks/useAuthGuard";
import { api, ApiError } from "@/services/api";
import { useAuthStore } from "@/stores/auth";
import { validatePassword, validatePasswordMatch } from "@/utils/validation";

/**
 * Change-password form for the /change-password screen: proves the current
 * password, then sets a new one. Same anatomy as ResetPasswordForm (stacked
 * fields with inline validation, full-width primary action, success banner),
 * but the session survives: the server bumps the token epoch, so the fresh
 * pair returned by the call is seeded into the auth store — this browser
 * stays signed in while every other session dies.
 */
export function ChangePasswordForm() {
  useRequireAuth();
  const setTokens = useAuthStore((state) => state.setTokens);

  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{
    current?: string;
    password?: string;
    confirm?: string;
  }>({});
  const [requestError, setRequestError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors = {
      current: current ? undefined : "Enter your current password.",
      password: validatePassword(password),
      confirm: validatePasswordMatch(password, confirm),
    };
    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;
    setBusy(true);
    setRequestError(null);
    try {
      const tokens = await api.auth.changePassword({
        current_password: current,
        new_password: password,
      });
      setTokens(tokens);
      setDone(true);
    } catch (failure) {
      // A wrong current password belongs on the field that caused it;
      // anything else (expired session, server fault) stays a form-level
      // alert.
      if (failure instanceof ApiError && failure.status === 403) {
        setErrors((value) => ({ ...value, current: (failure as Error).message }));
      } else {
        setRequestError((failure as Error).message);
      }
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="space-y-4">
        <p
          role="status"
          className="rounded-md bg-success-tint p-3 text-ui text-success-text"
        >
          Your password has been updated. Every other session has been signed
          out.
        </p>
        <Link href="/profile" className="btn btn-primary h-10 w-full">
          Back to profile
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <Field
        label="Current password"
        htmlFor="change-password-current"
        error={errors.current}
        required
      >
        <Input
          id="change-password-current"
          name="current_password"
          className="h-10"
          type="password"
          autoComplete="current-password"
          value={current}
          invalid={Boolean(errors.current)}
          onChange={(event) => setCurrent(event.target.value)}
        />
      </Field>

      <Field
        label="New password"
        htmlFor="change-password-new"
        error={errors.password}
        hint="At least 8 characters."
        required
      >
        <Input
          id="change-password-new"
          name="new_password"
          className="h-10"
          type="password"
          autoComplete="new-password"
          value={password}
          invalid={Boolean(errors.password)}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>

      <Field
        label="Confirm new password"
        htmlFor="change-password-confirm"
        error={errors.confirm}
        required
      >
        <Input
          id="change-password-confirm"
          name="confirm"
          className="h-10"
          type="password"
          autoComplete="new-password"
          value={confirm}
          invalid={Boolean(errors.confirm)}
          onChange={(event) => setConfirm(event.target.value)}
        />
      </Field>

      {requestError && (
        <p role="alert" className="field-error">
          {requestError}
        </p>
      )}

      <button type="submit" className="btn btn-primary h-10 w-full" disabled={busy}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        Change password
      </button>

      <p className="text-center text-ui">
        <Link
          href="/forgot-password"
          className="font-medium text-accent-strong hover:underline"
        >
          Forgot your current password?
        </Link>
      </p>
    </form>
  );
}
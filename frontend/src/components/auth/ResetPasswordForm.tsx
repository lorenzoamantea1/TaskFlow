"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Field, Input } from "@/components/ui/Field";
import { api } from "@/services/api";
import { validatePassword, validatePasswordMatch } from "@/utils/validation";

export function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [requestError, setRequestError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors = {
      password: validatePassword(password),
      confirm: validatePasswordMatch(password, confirm),
    };
    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;
    if (!token) {
      setRequestError("This reset link is missing its token. Request a new one.");
      return;
    }
    setBusy(true);
    setRequestError(null);
    try {
      await api.auth.resetPassword({ token, password });
      setDone(true);
    } catch (failure) {
      setRequestError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="space-y-4">
        <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-900">
          Your password has been updated. You can sign in with the new one.
        </p>
        <Link href="/login" className="btn btn-primary w-full">
          Go to sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      {!token && (
        <p
          role="alert"
          className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:ring-amber-900"
        >
          This page needs the <code>?token=</code> from your reset email.
        </p>
      )}

      <Field
        label="New password"
        htmlFor="reset-password"
        error={errors.password}
        hint="At least 8 characters."
        required
      >
        <Input
          id="reset-password"
          name="password"
          type="password"
          autoComplete="new-password"
          value={password}
          invalid={Boolean(errors.password)}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>

      <Field
        label="Confirm new password"
        htmlFor="reset-confirm"
        error={errors.confirm}
        required
      >
        <Input
          id="reset-confirm"
          name="confirm"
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

      <button type="submit" className="btn btn-primary w-full" disabled={busy || !token}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        Update password
      </button>

      <p className="text-center text-sm">
        <Link
          href="/forgot-password"
          className="text-indigo-600 hover:underline dark:text-indigo-400"
        >
          Request a new link
        </Link>
      </p>
    </form>
  );
}

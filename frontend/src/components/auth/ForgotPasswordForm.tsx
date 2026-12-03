"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Loader2, Mail } from "lucide-react";
import { Field, Input } from "@/components/ui/Field";
import { api } from "@/services/api";
import { validateEmail } from "@/utils/validation";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [requestError, setRequestError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [debugToken, setDebugToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const validation = validateEmail(email);
    setError(validation);
    if (validation) return;
    setBusy(true);
    setRequestError(null);
    try {
      const response = await api.auth.forgotPassword(email);
      setDebugToken(response.debug_token ?? null);
      setSent(true);
    } catch (requestFailure) {
      setRequestError((requestFailure as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <div className="space-y-4">
        <p className="flex items-start gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-900">
          <Mail className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          If an account exists for <strong>{email}</strong>, a reset link is on its
          way. The link expires after 24 hours.
        </p>
        {debugToken && (
          <div className="rounded-lg border border-dashed border-slate-300 p-3 text-xs dark:border-slate-700">
            <p className="font-medium text-slate-600 dark:text-slate-300">
              Debug mode token (dev only)
            </p>
            <code className="mt-1 block break-all text-slate-500">{debugToken}</code>
            <Link
              href={`/reset-password?token=${encodeURIComponent(debugToken)}`}
              className="mt-2 inline-block text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Open reset page with this token
            </Link>
          </div>
        )}
        <Link href="/login" className="btn btn-secondary w-full">
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <Field
        label="Email"
        htmlFor="forgot-email"
        error={error}
        hint="We will email a link to reset your password."
        required
      >
        <Input
          id="forgot-email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          invalid={Boolean(error)}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Field>

      {requestError && (
        <p role="alert" className="field-error">
          {requestError}
        </p>
      )}

      <button type="submit" className="btn btn-primary w-full" disabled={busy}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        Send reset link
      </button>

      <p className="text-center text-sm text-slate-500 dark:text-slate-400">
        Remembered it?{" "}
        <Link href="/login" className="text-indigo-600 hover:underline dark:text-indigo-400">
          Sign in
        </Link>
      </p>
    </form>
  );
}

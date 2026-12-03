"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, MailCheck } from "lucide-react";
import { Field, Input } from "@/components/ui/Field";
import { useAuthStore } from "@/stores/auth";
import { useRedirectIfAuthenticated } from "@/hooks/useAuthGuard";
import {
  validateEmail,
  validatePassword,
  validatePasswordMatch,
  validateUsername,
} from "@/utils/validation";

interface FieldErrors {
  username?: string;
  email?: string;
  password?: string;
  confirm?: string;
}

export function RegisterForm() {
  const router = useRouter();
  const register = useAuthStore((state) => state.register);
  const busy = useAuthStore((state) => state.busy);
  const serverError = useAuthStore((state) => state.error);
  useRedirectIfAuthenticated();

  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});

  const validate = (): FieldErrors => ({
    username: validateUsername(username),
    email: validateEmail(email),
    password: validatePassword(password),
    confirm: validatePasswordMatch(password, confirm),
  });

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors = validate();
    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;
    try {
      await register({ email, username, password });
      router.replace("/dashboard");
    } catch {
      /* surfaced through the store error */
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <Field label="Username" htmlFor="register-username" error={errors.username} required>
        <Input
          id="register-username"
          name="username"
          autoComplete="username"
          placeholder="alice"
          value={username}
          invalid={Boolean(errors.username)}
          onChange={(event) => setUsername(event.target.value)}
        />
      </Field>

      <Field label="Email" htmlFor="register-email" error={errors.email} required>
        <Input
          id="register-email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          invalid={Boolean(errors.email)}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Field>

      <Field
        label="Password"
        htmlFor="register-password"
        error={errors.password}
        hint="At least 8 characters."
        required
      >
        <Input
          id="register-password"
          name="password"
          type="password"
          autoComplete="new-password"
          placeholder="••••••••"
          value={password}
          invalid={Boolean(errors.password)}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>

      <Field
        label="Confirm password"
        htmlFor="register-confirm"
        error={errors.confirm}
        required
      >
        <Input
          id="register-confirm"
          name="confirm"
          type="password"
          autoComplete="new-password"
          placeholder="••••••••"
          value={confirm}
          invalid={Boolean(errors.confirm)}
          onChange={(event) => setConfirm(event.target.value)}
        />
      </Field>

      {serverError && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200 dark:bg-red-950 dark:text-red-300 dark:ring-red-900"
        >
          {serverError}
        </p>
      )}

      <p className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
        <MailCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        We send a verification link after signup — you can keep working while your
        email is unverified.
      </p>

      <button type="submit" className="btn btn-primary w-full" disabled={busy}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        Create account
      </button>

      <p className="text-center text-sm text-slate-500 dark:text-slate-400">
        Already registered?{" "}
        <Link href="/login" className="text-indigo-600 hover:underline dark:text-indigo-400">
          Sign in
        </Link>
      </p>
    </form>
  );
}

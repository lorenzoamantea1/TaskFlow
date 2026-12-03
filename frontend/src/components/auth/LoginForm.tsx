"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Field, Input } from "@/components/ui/Field";
import { useAuthStore } from "@/stores/auth";
import { useRedirectIfAuthenticated } from "@/hooks/useAuthGuard";
import { validateEmail, validatePassword } from "@/utils/validation";

export function LoginForm() {
  const router = useRouter();
  const login = useAuthStore((state) => state.login);
  const busy = useAuthStore((state) => state.busy);
  const serverError = useAuthStore((state) => state.error);
  useRedirectIfAuthenticated();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const emailError = validateEmail(email);
    const passwordError = validatePassword(password);
    const nextErrors = { email: emailError, password: passwordError };
    setErrors(nextErrors);
    if (emailError || passwordError) return;
    try {
      await login(email, password);
      router.replace("/dashboard");
    } catch {
      /* surfaced through the store error */
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <Field label="Email" htmlFor="login-email" error={errors.email} required>
        <Input
          id="login-email"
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
        htmlFor="login-password"
        error={errors.password}
        required
      >
        <Input
          id="login-password"
          name="password"
          type="password"
          autoComplete="current-password"
          placeholder="••••••••"
          value={password}
          invalid={Boolean(errors.password)}
          onChange={(event) => setPassword(event.target.value)}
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

      <button type="submit" className="btn btn-primary w-full" disabled={busy}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        Sign in
      </button>

      <div className="flex items-center justify-between text-sm">
        <Link href="/forgot-password" className="text-indigo-600 hover:underline dark:text-indigo-400">
          Forgot password?
        </Link>
        <Link href="/register" className="text-indigo-600 hover:underline dark:text-indigo-400">
          Create account
        </Link>
      </div>
    </form>
  );
}

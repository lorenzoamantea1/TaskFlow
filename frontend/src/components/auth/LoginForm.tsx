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
          className="h-10"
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
          className="h-10"
          placeholder="••••••••"
          value={password}
          invalid={Boolean(errors.password)}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>

      {serverError && (
        <p
          role="alert"
          className="rounded-md bg-danger-tint px-3 py-2 text-ui text-danger-text"
        >
          {serverError}
        </p>
      )}

      <button type="submit" className="btn btn-primary h-10 w-full" disabled={busy}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        Sign in
      </button>

      <div className="flex items-center justify-between">
        <Link href="/forgot-password" className="text-ui font-medium text-accent-strong hover:underline">
          Forgot password?
        </Link>
        <Link href="/register" className="text-ui font-medium text-accent-strong hover:underline">
          Create account
        </Link>
      </div>
    </form>
  );
}

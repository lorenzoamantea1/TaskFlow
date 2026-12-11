export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const MIN_PASSWORD_LENGTH = 8;

export function validateEmail(value: string): string | undefined {
  if (!value.trim()) return "Email is required.";
  if (!EMAIL_PATTERN.test(value.trim()))
    return "Enter a valid email address (e.g. you@example.com).";
  return undefined;
}

export function validatePassword(value: string): string | undefined {
  if (!value) return "Password is required.";
  if (value.length < MIN_PASSWORD_LENGTH)
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  return undefined;
}

export function validatePasswordMatch(
  password: string,
  confirmation: string,
): string | undefined {
  if (!confirmation) return "Please confirm your password.";
  if (password !== confirmation) return "Passwords do not match.";
  return undefined;
}

export function validateUsername(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return "Username is required.";
  if (trimmed.length < 3) return "Username must be at least 3 characters.";
  // API contract: username is 3–60 (backend Username annotation); the client
  // must not reject what the server accepts (audit-4 F-P3-7).
  if (trimmed.length > 60) return "Username must be 60 characters or fewer.";
  if (!/^[a-zA-Z0-9_.-]+$/.test(trimmed))
    return "Username may only contain letters, numbers, dots, dashes and underscores.";
  return undefined;
}

export type FieldErrors<T extends string> = Partial<Record<T, string>>;

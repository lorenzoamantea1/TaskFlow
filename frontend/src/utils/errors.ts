import { ApiError } from "@/services/api";

/**
 * True when the API rejected a request because the resource is missing (404)
 * or hidden from this account (403). The UI treats both identically — and
 * the backend deliberately does not distinguish them for private resources —
 * so confirming existence via the status code is avoided (audit D5).
 */
export function isMissingOrForbidden(error: unknown): boolean {
  return (
    error instanceof ApiError && (error.status === 404 || error.status === 403)
  );
}

/**
 * Shared ErrorState message for detail views: the access-neutral line for
 * missing/forbidden resources, the API's own message for anything else, and
 * `undefined` when the error is not an ApiError (network/parse failures keep
 * the ErrorState default copy).
 */
export function resourceErrorMessage(
  error: unknown,
  noun: string,
): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  return isMissingOrForbidden(error)
    ? `This ${noun} does not exist or you do not have access.`
    : error.message;
}
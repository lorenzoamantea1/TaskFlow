/**
 * Tiny bridge so the auth store can wipe the react-query cache on sign-out
 * without importing Providers (which owns the QueryClient instance).
 * Registered by <Providers/> on mount; a no-op until then (SSR, tests).
 */
let clearCache: (() => void) | null = null;

export function registerQueryCacheClear(fn: (() => void) | null): void {
  clearCache = fn;
}

/** Drop every cached query (cross-user bleed guard, IMPROVEMENT_PLAN 1.3). */
export function clearQueryCache(): void {
  clearCache?.();
}
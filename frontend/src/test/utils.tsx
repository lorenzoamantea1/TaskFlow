import { render, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";

/**
 * The one test QueryClient config: no retries (a failed fetch should fail
 * the test immediately), mutations included. Suites that need a different
 * shape still construct their own client directly.
 */
export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

/** Provider wrapper for render/renderHook around a caller-supplied client
 *  (hook suites share one client across renders to assert cross-hook cache
 *  effects; component suites usually go through renderWithQueryClient). */
export function wrapperFor(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

/** render() inside a fresh test QueryClient; the client comes back so the
 *  suite can seed or invalidate it (audit T5). */
export function renderWithQueryClient(ui: ReactElement) {
  const queryClient = createTestQueryClient();
  const result = render(ui, { wrapper: wrapperFor(queryClient) });
  return { ...result, queryClient };
}

/** renderHook() inside a fresh test QueryClient. */
export function renderHookWithQueryClient<T>(hook: () => T) {
  const queryClient = createTestQueryClient();
  const result = renderHook(hook, { wrapper: wrapperFor(queryClient) });
  return { ...result, queryClient };
}
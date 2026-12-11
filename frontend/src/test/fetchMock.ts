/** Deterministic fetch mock for vitest — no network ever. */

export interface MockResponseOptions {
  status?: number;
  json?: unknown;
  body?: string;
  headers?: Record<string, string>;
}

interface Route {
  method: string;
  pattern: RegExp;
  options: MockResponseOptions;
}

const routes: Route[] = [];

export const fetchCalls: {
  method: string;
  url: string;
  body?: BodyInit | null;
  headers: Record<string, string>;
}[] = [];

export function mockFetch(
  method: string,
  urlPattern: RegExp,
  options: MockResponseOptions = {},
): void {
  routes.push({ method: method.toUpperCase(), pattern: urlPattern, options });
}

export function installFetchMock(): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = (init?.method ?? "GET").toUpperCase();
    fetchCalls.push({
      method,
      url,
      body: init?.body ?? null,
      headers: (init?.headers ?? {}) as Record<string, string>,
    });
    const route = routes.findLast(
      (candidate) => candidate.method === method && candidate.pattern.test(url),
    );
    if (!route) throw new Error(`Unmocked fetch: ${method} ${url}`);
    const { status = 200, json, body = "", headers = {} } = route.options;
    const payload = json !== undefined ? JSON.stringify(json) : body;
    return new Response(payload, {
      status,
      headers: { "content-type": "application/json", ...headers },
    });
  }) as typeof fetch;
}

export function resetFetchMock(): void {
  routes.length = 0;
  fetchCalls.length = 0;
}

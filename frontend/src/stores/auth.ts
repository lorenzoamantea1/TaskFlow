/**
 * Auth store (zustand + persist). Tokens and the current user survive reloads;
 * `bootstrap()` re-validates the session with `GET /api/auth/me`.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { StateStorage } from "zustand/middleware";
import { api, ApiError, configureApiAuth, invalidateRefresh } from "@/services/api";
import { clearQueryCache } from "@/services/queryCache";
import type { AuthSession, TokenPair, User } from "@/types/api";

export type AuthStatus = "unknown" | "authenticated" | "anonymous";

interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  status: AuthStatus;
  /** False until the first client render, so SSR/CSR markup stays identical. */
  ready: boolean;
  busy: boolean;
  error: string | null;

  setSession: (session: AuthSession) => void;
  setTokens: (tokens: TokenPair) => void;
  setUser: (user: User) => void;
  markReady: () => void;
  clear: () => void;
  setError: (message: string | null) => void;
  login: (email: string, password: string) => Promise<User>;
  register: (input: {
    email: string;
    username: string;
    password: string;
  }) => Promise<User>;
  logout: () => Promise<void>;
  bootstrap: () => Promise<void>;
  handleUnauthorized: () => void;
}

const memoryStorage: StateStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

// Pentest #386: the refresh token lives in an httpOnly cookie and is only
// JS-readable inside login/refresh responses; localStorage holds the user
// and the 30-minute access token, and the CSP from #364 closes the exfil
// chain. Epoch revocation caps a stolen session.
const storage = createJSONStorage(() =>
  typeof window === "undefined" ? memoryStorage : window.localStorage,
);

export const AUTH_STORAGE_KEY = "taskflow:auth";

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      accessToken: null,
      refreshToken: null,
      status: "unknown",
      ready: false,
      busy: false,
      error: null,

      setSession: (session) =>
        set({
          user: session.user,
          accessToken: session.access_token,
          refreshToken: session.refresh_token,
          status: "authenticated",
          error: null,
          busy: false,
        }),

      setTokens: (tokens) =>
        set({
          accessToken: tokens.access_token,
          refreshToken: tokens.refresh_token,
          status: "authenticated",
        }),

      setUser: (user) => set({ user, status: "authenticated" }),

      markReady: () => set({ ready: true }),

      clear: () => {
        // Kill any in-flight token refresh before dropping the session
        // (IMPROVEMENT_PLAN 1.7), then wipe the query cache so the next user
        // never sees the previous user's data on first paint (1.3).
        invalidateRefresh();
        clearQueryCache();
        set({
          user: null,
          accessToken: null,
          refreshToken: null,
          status: "anonymous",
          error: null,
        });
      },

      setError: (error) => set({ error }),

      login: async (email, password) => {
        set({ busy: true, error: null });
        try {
          const session = await api.auth.login({ email: email.trim(), password });
          get().setSession(session);
          return session.user;
        } catch (error) {
          set({ error: (error as Error).message, busy: false });
          throw error;
        }
      },

      register: async (input) => {
        set({ busy: true, error: null });
        try {
          const session = await api.auth.register({
            email: input.email.trim(),
            username: input.username.trim(),
            password: input.password,
          });
          get().setSession(session);
          return session.user;
        } catch (error) {
          set({ error: (error as Error).message, busy: false });
          throw error;
        }
      },

      logout: async () => {
        const refreshToken = get().refreshToken;
        set({ busy: true });
        try {
          if (refreshToken) await api.auth.logout(refreshToken);
        } catch {
          /* local sign-out must succeed even if the API is unreachable */
        }
        get().clear();
        set({ busy: false });
      },

      bootstrap: async () => {
        if (!get().accessToken) {
          set({ status: "anonymous" });
          return;
        }
        try {
          const user = await api.auth.me();
          set({ user, status: "authenticated" });
        } catch (error) {
          // Only authoritative auth rejections end the session. Network
          // failures (ApiError status 0) and 5xx keep the persisted session:
          // WS reconnect + refetchOnReconnect recover on their own
          // (IMPROVEMENT_PLAN 1.4).
          const status = error instanceof ApiError ? error.status : 0;
          if (status === 401 || status === 403) {
            get().clear();
          } else {
            set({ status: "authenticated" });
          }
        }
      },

      handleUnauthorized: () => {
        if (get().accessToken === null && get().user === null) return;
        get().clear();
      },
    }),
    {
      name: AUTH_STORAGE_KEY,
      storage,
      version: 1,
      // Pentest #386: the refresh token lives in the httpOnly cookie and is
      // never persisted here; only the user and the 30-minute access token
      // survive reloads in localStorage.
      partialize: (state) => ({
        user: state.user,
        accessToken: state.accessToken,
      }),
    },
  ),
);

configureApiAuth({
  getAccessToken: () => useAuthStore.getState().accessToken,
  getRefreshToken: () => useAuthStore.getState().refreshToken,
  rotateTokens: (tokens) => useAuthStore.getState().setTokens(tokens),
  onUnauthorized: () => useAuthStore.getState().handleUnauthorized(),
});

// E2E seam: the session-401 specs tamper with the persisted session while
// the page is live. A bare localStorage write races the store's own persist
// flush, which rewrites the old tokens a task later; through the store,
// setState is atomic (memory + storage).
if (typeof window !== "undefined") {
  (window as unknown as Record<string, unknown>).__taskflowAuth = useAuthStore;
}

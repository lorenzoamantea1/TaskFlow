/**
 * Auth store (zustand + persist). Tokens and the current user survive reloads;
 * `bootstrap()` re-validates the session with `GET /api/auth/me`.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { StateStorage } from "zustand/middleware";
import { api, configureApiAuth } from "@/services/api";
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

      clear: () =>
        set({
          user: null,
          accessToken: null,
          refreshToken: null,
          status: "anonymous",
          error: null,
        }),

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
        } catch {
          get().clear();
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
      partialize: (state) => ({
        user: state.user,
        accessToken: state.accessToken,
        refreshToken: state.refreshToken,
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

export const useCurrentUser = () => useAuthStore((state) => state.user);
export const useIsAuthenticated = () =>
  useAuthStore((state) => state.status === "authenticated" && state.user !== null);

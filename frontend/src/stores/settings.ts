import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { StateStorage } from "zustand/middleware";

export type ThemePreference = "light" | "dark" | "system";
export type ProjectsView = "grid" | "list";

interface SettingsState {
  theme: ThemePreference;
  projectsView: ProjectsView;
  setTheme: (theme: ThemePreference) => void;
  setProjectsView: (view: ProjectsView) => void;
  reset: () => void;
}

const memoryStorage: StateStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

export const SETTINGS_STORAGE_KEY = "taskflow:settings";

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      theme: "system",
      projectsView: "grid",
      setTheme: (theme) => set({ theme }),
      setProjectsView: (projectsView) => set({ projectsView }),
      reset: () => set({ theme: "system", projectsView: "grid" }),
    }),
    {
      name: SETTINGS_STORAGE_KEY,
      storage: createJSONStorage(() =>
        typeof window === "undefined" ? memoryStorage : window.localStorage,
      ),
      // v2 (Batch 6): dropped the client-side notification display filters —
      // the notifications page filters by type server-side now.
      version: 2,
      migrate: (persisted) => {
        const state = (persisted ?? {}) as Partial<SettingsState> &
          Record<string, unknown>;
        delete state.notificationFilters;
        return state as SettingsState;
      },
    },
  ),
);

// The theme init script itself lives in public/theme-init.js (external and
// parser-blocking, so script-src needs no inline copy for it).
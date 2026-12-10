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

/** Script injected before hydration so the theme never flashes. */
export const THEME_INIT_SCRIPT = `(function(){try{var raw=localStorage.getItem(${JSON.stringify(
  SETTINGS_STORAGE_KEY,
)});var theme=raw?JSON.parse(raw).state.theme:"system";var dark=theme==="dark"||(theme==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",dark);}catch(e){}})();`;
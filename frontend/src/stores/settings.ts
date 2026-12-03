import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { StateStorage } from "zustand/middleware";
import { NOTIFICATION_TYPES, type NotificationType } from "@/types/api";

export type ThemePreference = "light" | "dark" | "system";
export type ProjectsView = "grid" | "list";

const allEnabled = (): Record<NotificationType, boolean> =>
  NOTIFICATION_TYPES.reduce(
    (acc, type) => ({ ...acc, [type]: true }),
    {} as Record<NotificationType, boolean>,
  );

interface SettingsState {
  theme: ThemePreference;
  /** Client-side display filter for notifications (preferences are local). */
  notificationFilters: Record<NotificationType, boolean>;
  projectsView: ProjectsView;
  setTheme: (theme: ThemePreference) => void;
  toggleNotificationFilter: (type: NotificationType) => void;
  setAllNotificationFilters: (enabled: boolean) => void;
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
    (set, get) => ({
      theme: "system",
      notificationFilters: allEnabled(),
      projectsView: "grid",
      setTheme: (theme) => set({ theme }),
      toggleNotificationFilter: (type) =>
        set({
          notificationFilters: {
            ...get().notificationFilters,
            [type]: !get().notificationFilters[type],
          },
        }),
      setAllNotificationFilters: (enabled) => {
        const next = {} as Record<NotificationType, boolean>;
        for (const type of NOTIFICATION_TYPES) next[type] = enabled;
        set({ notificationFilters: next });
      },
      setProjectsView: (projectsView) => set({ projectsView }),
      reset: () =>
        set({
          theme: "system",
          notificationFilters: allEnabled(),
          projectsView: "grid",
        }),
    }),
    {
      name: SETTINGS_STORAGE_KEY,
      storage: createJSONStorage(() =>
        typeof window === "undefined" ? memoryStorage : window.localStorage,
      ),
      version: 1,
    },
  ),
);

/** Script injected before hydration so the theme never flashes. */
export const THEME_INIT_SCRIPT = `(function(){try{var raw=localStorage.getItem(${JSON.stringify(
  SETTINGS_STORAGE_KEY,
)});var theme=raw?JSON.parse(raw).state.theme:"system";var dark=theme==="dark"||(theme==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",dark);}catch(e){}})();`;

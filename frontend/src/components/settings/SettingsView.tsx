"use client";

import { LogOut, Monitor, Moon, RotateCcw, Sun } from "lucide-react";
import { useRouter } from "next/navigation";
import { PageHeader, SectionCard } from "@/components/shell/Blocks";
import { useSettingsStore, type ThemePreference } from "@/stores/settings";
import { useAuthStore } from "@/stores/auth";
import { toast } from "@/stores/toast";
import { NOTIFICATION_TYPES } from "@/types/api";
import { NOTIFICATION_TYPE_LABELS } from "@/utils/labels";
import { cn } from "@/utils/cn";

const THEME_OPTIONS: {
  value: ThemePreference;
  label: string;
  icon: typeof Monitor;
}[] = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
];

export function SettingsView() {
  const router = useRouter();
  const theme = useSettingsStore((state) => state.theme);
  const setTheme = useSettingsStore((state) => state.setTheme);
  const notificationFilters = useSettingsStore((state) => state.notificationFilters);
  const toggleNotificationFilter = useSettingsStore((state) => state.toggleNotificationFilter);
  const setAllNotificationFilters = useSettingsStore((state) => state.setAllNotificationFilters);
  const resetSettings = useSettingsStore((state) => state.reset);
  const logout = useAuthStore((state) => state.logout);

  return (
    <>
      <PageHeader title="Settings" description="Preferences stored locally in this browser." />

      <div className="grid max-w-3xl gap-4">
        <SectionCard
          title="Appearance"
          description="System follows your operating mode; a pre-hydration script avoids flashing."
        >
          <div
            role="group"
            aria-label="Theme"
            className="inline-flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900"
          >
            {THEME_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={theme === option.value}
                onClick={() => setTheme(option.value)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition",
                  theme === option.value
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800",
                )}
              >
                <option.icon className="h-4 w-4" aria-hidden="true" />
                {option.label}
              </button>
            ))}
          </div>
        </SectionCard>

        <SectionCard
          title="Notification display filters"
          description="Hide noisy categories from the notifications list (the server still records them)."
          actions={
            <div className="flex gap-2">
              <button
                type="button"
                className="btn btn-ghost text-xs"
                onClick={() => setAllNotificationFilters(true)}
              >
                Show all
              </button>
              <button
                type="button"
                className="btn btn-ghost text-xs"
                onClick={() => setAllNotificationFilters(false)}
              >
                Hide all
              </button>
            </div>
          }
        >
          <div className="grid gap-2 sm:grid-cols-2">
            {NOTIFICATION_TYPES.map((type) => (
              <label
                key={type}
                className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300"
              >
                <input
                  type="checkbox"
                  checked={notificationFilters[type]}
                  onChange={() => toggleNotificationFilter(type)}
                />
                {NOTIFICATION_TYPE_LABELS[type]}
              </label>
            ))}
          </div>
        </SectionCard>

        <SectionCard title="Account">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                resetSettings();
                toast.success(
                  "Preferences reset",
                  "Theme and notification filters are back to defaults.",
                );
              }}
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Reset preferences
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() =>
                void logout().then(() => {
                  router.push("/login");
                })
              }
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sign out
            </button>
          </div>
        </SectionCard>
      </div>
    </>
  );
}

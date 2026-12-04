"use client";

import { LogOut, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { PageHeader, SectionCard } from "@/components/shell/Blocks";
import { Field, Select } from "@/components/ui/Field";
import { useSettingsStore, type ThemePreference } from "@/stores/settings";
import { useAuthStore } from "@/stores/auth";
import { NOTIFICATION_TYPES } from "@/types/api";
import { NOTIFICATION_TYPE_LABELS } from "@/utils/labels";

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
          <Field label="Theme" htmlFor="settings-theme" className="max-w-xs">
            <Select
              id="settings-theme"
              value={theme}
              onChange={(event) => setTheme(event.target.value as ThemePreference)}
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </Select>
          </Field>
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

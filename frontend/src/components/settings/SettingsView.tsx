"use client";

import { Check, LogOut, Monitor, Moon, RotateCcw, Sun } from "lucide-react";
import { useRouter } from "next/navigation";
import { PageHeader, SectionCard } from "@/components/shell/Blocks";
import { Icon } from "@/components/ui/Icon";
import { Segmented } from "@/components/ui/Segmented";
import { useSettingsStore, type ThemePreference } from "@/stores/settings";
import { useAuthStore } from "@/stores/auth";
import { toast } from "@/stores/toast";
import { NOTIFICATION_TYPES } from "@/types/api";
import { NOTIFICATION_TYPE_LABELS } from "@/utils/labels";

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

      <div className="max-w-[45rem] space-y-4">
        <SectionCard
          title="Appearance"
          description="System follows your operating mode; a pre-hydration script avoids flashing."
        >
          <Segmented
            label="Theme"
            value={theme}
            onChange={setTheme}
            options={THEME_OPTIONS.map((option) => ({
              value: option.value,
              label: option.label,
              icon: <Icon icon={option.icon} className="h-4 w-4" />,
            }))}
          />
        </SectionCard>

        <SectionCard
          title="Notification display filters"
          description="Hide noisy categories from the notifications list (the server still records them)."
          actions={
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setAllNotificationFilters(true)}
                className="btn-link rounded-sm text-caption font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Show all
              </button>
              <button
                type="button"
                onClick={() => setAllNotificationFilters(false)}
                className="btn-link rounded-sm text-caption font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Hide all
              </button>
            </div>
          }
        >
          <div className="grid gap-1 sm:grid-cols-2">
            {NOTIFICATION_TYPES.map((type) => (
              <label
                key={type}
                className="flex h-9 cursor-pointer items-center gap-2.5 text-ui text-ink-1"
              >
                <span className="relative grid h-4 w-4 shrink-0 place-items-center">
                  <input
                    type="checkbox"
                    checked={notificationFilters[type]}
                    onChange={() => toggleNotificationFilter(type)}
                    className="peer h-4 w-4 appearance-none rounded-sm border border-line-strong bg-surface transition-colors checked:border-accent checked:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  />
                  <Icon
                    icon={Check}
                    className="pointer-events-none absolute h-3 w-3 text-on-accent opacity-0 peer-checked:opacity-100"
                  />
                </span>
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
            {/* Signing out is not a "burn it down" action: secondary carrying
                danger text; the red fill stays in confirm dialogs (§4.12). */}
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
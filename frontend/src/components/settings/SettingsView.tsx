"use client";

import { LogOut, Monitor, Moon, RotateCcw, Sun } from "lucide-react";
import { useRouter } from "next/navigation";
import { PageHeader, SectionCard } from "@/components/shell/Blocks";
import { Icon } from "@/components/ui/Icon";
import { Segmented } from "@/components/ui/Segmented";
import { useSettingsStore, type ThemePreference } from "@/stores/settings";
import { useAuthStore } from "@/stores/auth";
import { toast } from "@/stores/toast";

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

        <SectionCard title="Account">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                resetSettings();
                toast.success("Preferences reset", "Theme and view are back to defaults.");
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
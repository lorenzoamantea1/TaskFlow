import type { Metadata } from "next";
import { SettingsView } from "@/components/settings/SettingsView";

export const metadata: Metadata = {
  title: "Settings",
  description: "Theme and display preferences for your TaskFlow workspace.",
};

export default function SettingsPage() {
  return <SettingsView />;
}

import type { Metadata } from "next";
import { ActivityView } from "@/components/activity/ActivityView";

export const metadata: Metadata = {
  title: "Activity",
  description: "Everything happening across your projects and teams, newest first.",
};

export const instant = false;

export default function ActivityPage() {
  return <ActivityView />;
}
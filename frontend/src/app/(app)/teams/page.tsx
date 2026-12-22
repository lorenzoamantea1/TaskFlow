import type { Metadata } from "next";
import { TeamsView } from "@/components/teams/TeamsView";

export const metadata: Metadata = {
  title: "Teams",
  description: "Teams you belong to, their members and the projects they power.",
};

export const instant = false;

export default function TeamsPage() {
  return <TeamsView />;
}

import type { Metadata } from "next";
import { TeamDetailView } from "@/components/teams/TeamDetailView";

// Static segment title: the team name is fetched client-side by the view.
export const metadata: Metadata = {
  title: "Team",
  description: "Members, settings and linked projects for one team.",
};

export const instant = false;

export default function TeamPage() {
  return <TeamDetailView />;
}

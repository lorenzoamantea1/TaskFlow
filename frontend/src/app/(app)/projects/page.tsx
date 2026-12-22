import type { Metadata } from "next";
import { ProjectsView } from "@/components/projects/ProjectsView";

// The root layout's title template appends "· TaskFlow" (§5.7 metadata pass).
export const metadata: Metadata = {
  title: "Projects",
  description: "Every project you own or belong to, with progress and status at a glance.",
};

export const instant = false;

export default function ProjectsPage() {
  return <ProjectsView />;
}

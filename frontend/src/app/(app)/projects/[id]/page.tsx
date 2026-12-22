import type { Metadata } from "next";
import { Suspense } from "react";
import { ProjectDetailView } from "@/components/projects/ProjectDetailView";

// Static segment title: the project name is fetched client-side (the view
// renders it in the page header), so no server-side generateMetadata lookup.
export const metadata: Metadata = {
  title: "Project",
  description: "Tasks, members, settings and activity for one project.",
};

export const instant = false;

export default function ProjectPage() {
  // ProjectDetailView reads ?tab= via useSearchParams; the Suspense boundary
  // keeps the rest of the route prerenderable (Next 16 convention).
  return (
    <Suspense fallback={<div className="skeleton h-96" />}>
      <ProjectDetailView />
    </Suspense>
  );
}
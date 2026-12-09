import { Suspense } from "react";
import { ProjectDetailView } from "@/components/projects/ProjectDetailView";

export default function ProjectPage() {
  // ProjectDetailView reads ?tab= via useSearchParams; the Suspense boundary
  // keeps the rest of the route prerenderable (Next 16 convention).
  return (
    <Suspense fallback={<div className="skeleton h-96" />}>
      <ProjectDetailView />
    </Suspense>
  );
}
import { Suspense } from "react";
import { SearchView } from "@/components/search/SearchView";

// Plain title: the root layout's template appends "· TaskFlow" (the old
// literal produced "Search · TaskFlow · TaskFlow").
export const metadata = {
  title: "Search",
  description: "Find tasks and projects across your workspace.",
};

export const instant = false;

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="skeleton h-96" />}>
      <SearchView />
    </Suspense>
  );
}

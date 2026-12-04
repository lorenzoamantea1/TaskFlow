import { Suspense } from "react";
import { SearchView } from "@/components/search/SearchView";

export const metadata = { title: "Search · TaskFlow" };

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="skeleton h-96" />}>
      <SearchView />
    </Suspense>
  );
}

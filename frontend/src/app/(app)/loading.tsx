import { Skeleton } from "@/components/ui/States";

/**
 * Instant navigation fallback for every segment under `(app)`
 * (IMPROVEMENT_PLAN §5.7): one file here covers dashboard, projects,
 * search, teams, notifications, analytics, profile and the nested
 * [id] routes, because no intermediate segment defines its own layout.
 *
 * Lightweight by design — pure skeletons, no data fetching; the real
 * per-query loading states live inside the views (Next 16 loading.md:
 * loading.tsx wraps page + nested content in Suspense, not the layout).
 */
export default function AppLoading() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-24 w-full" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    </div>
  );
}
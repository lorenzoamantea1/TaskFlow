import type { Metadata } from "next";
import { Suspense } from "react";
import { DashboardView } from "@/components/dashboard/DashboardView";
import { SkeletonStats, SkeletonRows } from "@/components/ui/States";

export const metadata: Metadata = {
  title: "Dashboard",
  description: "Your workload at a glance — projects, deadlines and what moved this week.",
};

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <SkeletonRows rows={1} />
          <SkeletonStats />
        </div>
      }
    >
      <DashboardView />
    </Suspense>
  );
}

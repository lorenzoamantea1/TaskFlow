import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminView } from "@/components/admin/AdminView";
import { SkeletonRows, SkeletonStats } from "@/components/ui/States";

export const metadata: Metadata = {
  title: "Admin",
  description: "Platform accounts, login locks and the administration controls.",
};

export const instant = false;

export default function AdminPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <SkeletonStats />
          <SkeletonRows rows={5} />
        </div>
      }
    >
      <AdminView />
    </Suspense>
  );
}
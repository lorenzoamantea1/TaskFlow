import type { Metadata } from "next";
import { AnalyticsView } from "@/components/analytics/AnalyticsView";

export const metadata: Metadata = {
  title: "Analytics",
  description: "Throughput, priority mix, per-project completion and team workload.",
};

export default function AnalyticsPage() {
  return <AnalyticsView />;
}

import { Suspense } from "react";
import type { Metadata } from "next";
import { BoardView } from "@/components/board/BoardView";

export const metadata: Metadata = {
  title: "Board",
  description: "Drag-and-drop kanban board for a project.",
};

export const instant = false;

// BoardView reads useSearchParams (Batch 6 §8 — filter persistence). Next.js
// requires a Suspense boundary above useSearchParams in a prerendered route,
// so the shell stays prerendered while the filter-aware board streams in.
export default function BoardPage() {
  return (
    <Suspense
      fallback={
        <div className="flex gap-3" aria-label="Loading board">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="skeleton h-64 w-[85vw] shrink-0 rounded-md lg:w-72" />
          ))}
        </div>
      }
    >
      <BoardView />
    </Suspense>
  );
}
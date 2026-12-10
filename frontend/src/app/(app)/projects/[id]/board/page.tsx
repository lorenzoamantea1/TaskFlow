import type { Metadata } from "next";
import { BoardView } from "@/components/board/BoardView";

export const metadata: Metadata = {
  title: "Board",
  description: "Drag-and-drop kanban board for a project.",
};

export default function BoardPage() {
  return <BoardView />;
}

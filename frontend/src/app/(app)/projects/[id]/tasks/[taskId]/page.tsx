import type { Metadata } from "next";
import { TaskDetailView } from "@/components/tasks/TaskDetailView";

// Static segment title: the task title is fetched client-side by the view.
export const metadata: Metadata = {
  title: "Task",
  description: "Task details, comments and attachments.",
};

export const instant = false;

export default function TaskPage() {
  return <TaskDetailView />;
}

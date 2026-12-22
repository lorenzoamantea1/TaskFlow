import type { Metadata } from "next";
import { NotificationsView } from "@/components/notifications/NotificationsView";

export const metadata: Metadata = {
  title: "Notifications",
  description: "Assignments, comments, deadlines and invitations, newest first.",
};

export const instant = false;

export default function NotificationsPage() {
  return <NotificationsView />;
}

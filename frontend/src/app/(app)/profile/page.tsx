import type { Metadata } from "next";
import { ProfileView } from "@/components/profile/ProfileView";

export const metadata: Metadata = {
  title: "Profile",
  description: "Your account details and avatar.",
};

export const instant = false;

export default function ProfilePage() {
  return <ProfileView />;
}

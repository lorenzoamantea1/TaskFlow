import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  FolderKanban,
  LayoutDashboard,
  Search,
  Settings,
  ShieldCheck,
  UserCircle,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  group: "workspace" | "you" | "admin";
  /** Rendered only for platform admins (users.is_admin). */
  adminOnly?: boolean;
}

/**
 * Single source of truth for app navigation: the Sidebar groups these rows,
 * the command palette mirrors them. One list stops the two surfaces from
 * drifting — they already had once (the palette lost /activity and /mcp).
 */
export const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, group: "workspace" },
  { href: "/projects", label: "Projects", icon: FolderKanban, group: "workspace" },
  { href: "/teams", label: "Teams", icon: Users, group: "workspace" },
  { href: "/analytics", label: "Analytics", icon: BarChart3, group: "workspace" },
  { href: "/activity", label: "Activity", icon: Activity, group: "workspace" },
  { href: "/notifications", label: "Notifications", icon: Bell, group: "you" },
  { href: "/profile", label: "Profile", icon: UserCircle, group: "you" },
  { href: "/settings", label: "Settings", icon: Settings, group: "you" },
  { href: "/mcp", label: "MCP", icon: Bot, group: "you" },
  { href: "/admin", label: "Admin", icon: ShieldCheck, group: "admin", adminOnly: true },
];

/** Palette-only additions: search has no sidebar slot of its own. */
export const PALETTE_NAV: NavItem[] = [
  ...NAV,
  { href: "/search", label: "Search", icon: Search, group: "you" },
];
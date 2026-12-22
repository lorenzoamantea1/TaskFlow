import type { Metadata } from "next";
import { McpView } from "@/components/mcp/McpView";

export const metadata: Metadata = {
  title: "MCP server",
  description:
    "Set up the TaskFlow MCP server so AI agents can read and change your projects, tasks and boards.",
};

export const instant = false;

export default function McpPage() {
  return <McpView />;
}
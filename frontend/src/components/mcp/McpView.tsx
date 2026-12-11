"use client";

import { Fragment, useState } from "react";
import { ChevronDown } from "lucide-react";
import { PageHeader, SectionCard } from "@/components/shell/Blocks";
import { CodeBlock } from "@/components/mcp/CodeBlock";
import { API_URL } from "@/services/api";

/** The 22 tools the MCP server exposes, grouped the way docs/MCP.md does.
 *  Kept as data so the table below and the count in the intro never drift
 *  from each other. */
const TOOL_GROUPS: { title: string; tools: { name: string; params?: string; desc: string }[] }[] = [
  {
    title: "Orientation",
    tools: [
      {
        name: "taskflow_whoami",
        desc: "The signed-in account plus team/project/task counts — the recommended first call.",
      },
      {
        name: "get_overview",
        desc: "Analytics snapshot: throughput and workload counters across everything the account can see.",
      },
      {
        name: "list_activity",
        desc: "Recent audit-log entries, optionally filtered by project or task.",
      },
    ],
  },
  {
    title: "Projects",
    tools: [
      { name: "list_projects", params: "query · status · page", desc: "Search and filter projects, paginated." },
      { name: "get_project", params: "project_id", desc: "One project, members included." },
      {
        name: "create_project",
        params: "name · description · priority · dates · team_id",
        desc: "Create a project, optionally attaching it to a team.",
      },
      {
        name: "update_project",
        params: "any field · unlink_team",
        desc: "Partial update; unlink_team detaches the project from its team.",
      },
      { name: "archive_project", params: "project_id · archived", desc: "Archive or unarchive a project." },
    ],
  },
  {
    title: "Tasks & Kanban",
    tools: [
      {
        name: "list_tasks",
        params: "project · status · priority · assignee · tag · overdue · sort",
        desc: "The full task query surface, same filters as the web app.",
      },
      { name: "get_task", params: "task_id", desc: "One task with its subtasks." },
      {
        name: "create_task",
        params: "project_id · title · status · priority · due_date · assignee · tags",
        desc: "Create a task on the board.",
      },
      { name: "update_task", params: "any field", desc: "Partial update; sending nothing is rejected." },
      {
        name: "move_task",
        params: "task_id · status · before_task_id · after_task_id",
        desc: "Move a card between columns — or place it next to another card; the server computes the float position.",
      },
      { name: "delete_task", params: "task_id", desc: "Delete a task permanently." },
      { name: "duplicate_task", params: "task_id", desc: "Copy a task within the same project." },
    ],
  },
  {
    title: "Comments & subtasks",
    tools: [
      { name: "list_comments", params: "task_id", desc: "Comments on a task, oldest first." },
      { name: "add_comment", params: "task_id · content", desc: "Post a comment; @username mentions notify people." },
      { name: "list_subtasks", params: "task_id", desc: "Checklist items of a task." },
      { name: "add_subtask", params: "task_id · title", desc: "Add a checklist item." },
      { name: "update_subtask", params: "subtask_id · title · done", desc: "Rename or check off a checklist item." },
    ],
  },
  {
    title: "Teams",
    tools: [
      { name: "list_teams", desc: "The teams the account belongs to." },
      {
        name: "create_team",
        params: "name · description · members",
        desc: "Create a team; members are existing users added by email.",
      },
    ],
  },
];

const TOTAL_TOOLS = TOOL_GROUPS.reduce((sum, group) => sum + group.tools.length, 0);

const MCP_REPO = "https://github.com/lorenzoamantea1/taskflow-mcp";
const MCP_BIN = "/path/to/taskflow-mcp/.venv/bin/taskflow-mcp";

const INSTALL_SCRIPT = `git clone ${MCP_REPO}
cd taskflow-mcp
uv venv .venv
VIRTUAL_ENV=.venv uv pip install -e .

export TASKFLOW_URL=${API_URL}
export TASKFLOW_EMAIL=you@example.com
export TASKFLOW_PASSWORD='your-password'

.venv/bin/taskflow-mcp   # serves MCP over stdio — a client spawns it`;

const DESKTOP_CONFIG = JSON.stringify(
  {
    mcpServers: {
      taskflow: {
        command: MCP_BIN,
        env: {
          TASKFLOW_URL: API_URL,
          TASKFLOW_EMAIL: "you@example.com",
          TASKFLOW_PASSWORD: "your-password",
        },
      },
    },
  },
  null,
  2,
);

const CLAUDE_CODE_CLI = `claude mcp add taskflow \\
  -e TASKFLOW_URL=${API_URL} \\
  -e TASKFLOW_EMAIL=you@example.com \\
  -e TASKFLOW_PASSWORD='your-password' \\
  -- ${MCP_BIN}`;

/** DeepSeek Harness connects through a configuration-only bundle that
 *  inserts the shipped @deepseek-ai/dsh-mcp-client plugin. */
const DSH_BUNDLE_PATCH = `- insert:
    - id: taskflow-mcp
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: taskflow
        transport: stdio
        command: ${MCP_BIN}
        env:
          TASKFLOW_URL: ${API_URL}
          TASKFLOW_EMAIL: you@example.com
          TASKFLOW_PASSWORD: your-password
        failOnStartupError: true`;

const PI_CONFIG = JSON.stringify(
  {
    mcpServers: {
      taskflow: {
        command: MCP_BIN,
        env: {
          TASKFLOW_URL: API_URL,
          TASKFLOW_EMAIL: "you@example.com",
          TASKFLOW_PASSWORD: "your-password",
        },
      },
    },
  },
  null,
  2,
);

const HERMES_CONFIG = `mcp_servers:
  taskflow:
    command: "${MCP_BIN}"
    env:
      TASKFLOW_URL: "${API_URL}"
      TASKFLOW_EMAIL: "you@example.com"
      # \$\{TASKFLOW_PASSWORD\} placeholders are resolved from the environment
      # (including ~/.hermes/.env) at connect time, keeping secrets out of
      # config.yaml — use them here if you prefer.
      TASKFLOW_PASSWORD: "your-password"`;

/** The harnesses this page documents a connection for, each in that
 *  client's native config shape. Same stdio server underneath. */
const CLIENTS: {
  id: string;
  name: string;
  tagline: string;
  logo: string;
  label: string;
  blurb: string;
  code: string;
}[] = [
  {
    id: "claude-desktop",
    name: "Claude Desktop",
    tagline: "claude_desktop_config.json · restart the app to apply",
    logo: "/mcp-logos/claude.svg",
    label: "claude_desktop_config.json",
    blurb: "Settings → Developer → Edit Config: paste under mcpServers and restart the app.",
    code: DESKTOP_CONFIG,
  },
  {
    id: "claude-code",
    name: "Claude Code",
    tagline: "claude mcp add · user-level registration",
    logo: "/mcp-logos/claude.svg",
    label: "shell",
    blurb: "Registers the server for your user; verify with claude mcp list.",
    code: CLAUDE_CODE_CLI,
  },
  {
    id: "deepseek-harness",
    name: "DeepSeek Harness",
    tagline: "bundle for @deepseek-ai/dsh-mcp-client · tools mcp__taskflow__*",
    logo: "/mcp-logos/deepseek.svg",
    label: "cordis.patch.yml",
    blurb:
      'A configuration-only bundle around the shipped @deepseek-ai/dsh-mcp-client: a directory with a package.json manifest ("dsh": { "bundle": { "patch": "./cordis.patch.yml" } }) and this patch; install it from Plugins → Add plugin. The tools then appear as mcp__taskflow__* in every session.',
    code: DSH_BUNDLE_PATCH,
  },
  {
    id: "pi",
    name: "Pi",
    tagline: "~/.pi/agent/mcp.json · pi mcp add · /mcp in session",
    logo: "/mcp-logos/pi.svg",
    label: "~/.pi/agent/mcp.json",
    blurb:
      "User-level config; a project-level .pi/mcp.json can override it in trusted projects. Or register without touching files: pi mcp add taskflow --env KEY=VALUE -- <bin>. Inspect and reconnect with /mcp inside a session.",
    code: PI_CONFIG,
  },
  {
    id: "hermes",
    name: "Hermes",
    tagline: "~/.hermes/config.yaml · hermes mcp add · /reload mcp",
    logo: "/mcp-logos/hermes.png",
    label: "~/.hermes/config.yaml",
    blurb:
      "Or register interactively: hermes mcp add taskflow --command <bin> --env KEY=VALUE. Reload a running session with /reload mcp; tools.include / tools.exclude filters which tools the agent sees.",
    code: HERMES_CONFIG,
  },
];

/** One harness as a disclosure row: logo + name + tagline collapsed, the
 *  native config (and its copy button) revealed on demand. */
function ClientCard({ client }: { client: (typeof CLIENTS)[number] }) {
  const [open, setOpen] = useState(false);
  const panelId = `mcp-client-${client.id}`;
  return (
    <div className="overflow-hidden rounded-lg border border-line">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-surface">
          {/* Tiny local brand marks (public/mcp-logos): next/image's
              optimizer adds nothing for 1-2 KB SVGs/PNGs this size. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={client.logo} alt="" className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-ui font-semibold text-ink-1">{client.name}</span>
          <span className="block truncate text-caption text-ink-3">{client.tagline}</span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`h-4 w-4 shrink-0 text-ink-3 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div id={panelId} className="space-y-2 border-t border-line bg-surface-2/40 px-3 py-3">
          <p className="text-ui text-ink-2">{client.blurb}</p>
          <CodeBlock code={client.code} label={client.label} />
        </div>
      )}
    </div>
  );
}

const ENV_VARS: { name: string; mode: string; desc: string }[] = [
  {
    name: "TASKFLOW_URL",
    mode: "optional",
    desc: `Base URL of the TaskFlow API (default http://localhost:8000). This instance: ${API_URL}`,
  },
  {
    name: "TASKFLOW_EMAIL + TASKFLOW_PASSWORD",
    mode: "preferred",
    desc: "The server logs in lazily on the first tool call and re-authenticates automatically when the 30-minute access token expires.",
  },
  {
    name: "TASKFLOW_TOKEN",
    mode: "alternative",
    desc: "Bring your own access token instead of credentials.",
  },
  {
    name: "TASKFLOW_REFRESH_TOKEN",
    mode: "optional",
    desc: "With TASKFLOW_TOKEN, enables rotating the session on expiry instead of failing.",
  },
];

/**
 * /mcp — setup guide for the TaskFlow MCP server (taskflow-mcp repo): what
 * it is, how to install it, how to point Claude Desktop / Claude Code /
 * DeepSeek Harness / Pi / Hermes (or any MCP client) at *this* instance,
 * and the full tool reference. Static content — nothing here fetches; the
 * instance URL comes from the same API_URL the app itself uses.
 */
export function McpView() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="MCP server"
        description={`Let AI agents read and change this TaskFlow instance through the Model Context Protocol — ${TOTAL_TOOLS} tools over the same REST API the web app uses.`}
      />

      <SectionCard
        title="How it works"
        description="A small stdio server in its own repository (taskflow-mcp). It never touches the database directly — every tool call is an authenticated REST request, so RBAC, validation, rate limits and the audit log all apply exactly as in the UI."
      >
        <div className="flex flex-wrap items-center gap-2 text-ui text-ink-2">
          <span>This instance&apos;s API:</span>
          <code className="rounded border border-line bg-surface-2 px-2 py-0.5 font-mono text-caption text-ink-1">
            {API_URL}
          </code>
          <span className="text-caption text-ink-3">
            — the value to put in TASKFLOW_URL.
          </span>
        </div>
      </SectionCard>

      <SectionCard title="1 · Install & run" description="From a checkout of the TaskFlow repository:">
        <CodeBlock code={INSTALL_SCRIPT} label="shell" />
      </SectionCard>

      <SectionCard
        title="2 · Connect your client"
        description="One stdio server, five harnesses — open a row for that client's native config, pre-filled with this instance's URL."
      >
        <div className="space-y-2">
          {CLIENTS.map((client) => (
            <ClientCard key={client.id} client={client} />
          ))}
        </div>
      </SectionCard>

      <SectionCard title="3 · Environment variables">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className="px-2 py-2 text-micro font-medium uppercase tracking-[0.04em] text-ink-3">
                  Variable
                </th>
                <th scope="col" className="px-2 py-2 text-micro font-medium uppercase tracking-[0.04em] text-ink-3">
                  Mode
                </th>
                <th scope="col" className="px-2 py-2 text-micro font-medium uppercase tracking-[0.04em] text-ink-3">
                  What it does
                </th>
              </tr>
            </thead>
            <tbody>
              {ENV_VARS.map((variable) => (
                <tr key={variable.name} className="border-b border-line last:border-0">
                  <td className="px-2 py-2.5 align-top font-mono text-caption text-ink-1">
                    {variable.name}
                  </td>
                  <td className="px-2 py-2.5 align-top text-caption text-ink-3">{variable.mode}</td>
                  <td className="px-2 py-2.5 align-top text-ui text-ink-2">{variable.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-caption text-ink-3">
          Email/password wins when both modes are set. Credentials live only in
          the client process environment — the server never writes them to disk.
        </p>
      </SectionCard>

      <SectionCard
        title={`4 · Tool reference (${TOTAL_TOOLS} tools)`}
        description="Every tool returns the same JSON shapes as the REST API; errors come back as tool errors carrying the HTTP status and the API's own message."
      >
        {/* One borderless table for all groups so the name, parameter and
            description columns line up across the whole reference. */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <tbody>
              {TOOL_GROUPS.map((group) => (
                <Fragment key={group.title}>
                  <tr>
                    <th
                      colSpan={3}
                      scope="rowgroup"
                      className="pb-1.5 pt-8 text-left text-caption font-semibold uppercase tracking-[0.04em] text-ink-3"
                    >
                      {group.title}
                    </th>
                  </tr>
                  {group.tools.map((tool) => (
                    <tr key={tool.name}>
                      <th scope="row" className="py-1 pr-3 font-normal align-top">
                        <code className="whitespace-nowrap rounded bg-surface-2 px-1.5 py-0.5 font-mono text-caption text-ink-1">
                          {tool.name}
                        </code>
                      </th>
                      <td className="py-1 pr-4 align-top">
                        {tool.params && (
                          <span className="block max-w-64 font-mono text-micro text-ink-3">
                            ({tool.params})
                          </span>
                        )}
                      </td>
                      <td className="py-1 align-top text-ui text-ink-2">{tool.desc}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <SectionCard title="Security notes">
        <ul className="list-disc space-y-1.5 pl-5 text-ui text-ink-2">
          <li>
            The agent acts with exactly the permissions of the account it logs
            in as — give it a viewer-only account to keep it read-only.
          </li>
          <li>
            At most one login per session; re-authentication happens only on a
            401, well inside the auth rate limit.
          </li>
          <li>
            Connecting never changes data: tools run only when the agent calls
            them, and every write goes through the same audit log as the UI.
          </li>
        </ul>
        <p className="mt-3 text-caption text-ink-3">
          Full documentation lives in <code className="font-mono">docs/MCP.md</code> in
          this repository and in the <code className="font-mono">taskflow-mcp</code> repository.
        </p>
      </SectionCard>
    </div>
  );
}
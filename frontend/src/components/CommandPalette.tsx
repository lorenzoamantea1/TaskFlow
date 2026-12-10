"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  Bell,
  CheckCheck,
  FolderKanban,
  LayoutDashboard,
  Search,
  Settings,
  UserCircle,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/ui/Icon";
import { useMarkAllNotificationsRead } from "@/hooks/useNotifications";
import { queryKeys } from "@/services/queryKeys";
import { cn } from "@/utils/cn";
import type { Paginated, Project } from "@/types/api";

/**
 * Global command palette (Batch 6 §7): Cmd/Ctrl+K opens, fuzzy search over
 * app navigation + the user's projects (from the cached projects query) +
 * quick actions. Up/Down move, Enter runs, Escape closes and restores focus
 * to whatever was focused before. Mounted once in the app shell.
 *
 * Structure: the outer component owns the open/closed state and the global
 * shortcut; the dialog itself mounts ONLY while open, so its search state is
 * naturally fresh on every open (no state resets inside effects) and the
 * mount/unmount effects only touch the DOM (focus capture/restore).
 */

interface CommandItem {
  id: string;
  label: string;
  hint?: string;
  group: string;
  icon: LucideIcon;
  run: () => void;
}

/** Navigation mirrors the Sidebar (Sidebar.tsx NAV) plus the /search route. */
const NAV_ITEMS: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/teams", label: "Teams", icon: Users },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/search", label: "Search", icon: Search },
  { href: "/profile", label: "Profile", icon: UserCircle },
  { href: "/settings", label: "Settings", icon: Settings },
];

const RESULT_LIMIT = 30;

/**
 * Cheap fuzzy ranking: substring hits beat subsequence hits; within a class,
 * earlier/ tighter matches win. Returns -1 when the query is not a
 * subsequence of the label.
 */
function matchScore(label: string, query: string): number {
  const haystack = label.toLowerCase();
  const direct = haystack.indexOf(query);
  if (direct >= 0) return direct;
  let score = 0;
  let cursor = 0;
  for (const char of query) {
    const found = haystack.indexOf(char, cursor);
    if (found === -1) return -1;
    score += found - cursor + 1;
    cursor = found + 1;
  }
  return 1000 + score;
}

export function CommandPalette() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const markAllRead = useMarkAllNotificationsRead();
  const [open, setOpen] = useState(false);

  // Cmd/Ctrl+K toggles the palette from anywhere in the app.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((current) => !current);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const items = useMemo<CommandItem[]>(() => {
    const navigate = (href: string) => () => {
      setOpen(false);
      router.push(href);
    };
    const nav: CommandItem[] = NAV_ITEMS.map((item) => ({
      id: `nav:${item.href}`,
      label: item.label,
      hint: item.href,
      group: "Navigate",
      icon: item.icon,
      run: navigate(item.href),
    }));

    // Projects come from the CACHED projects query only — the palette never
    // fires its own fetch (Batch 6 §7).
    const projects = new Map<number, Project>();
    for (const [, data] of queryClient.getQueriesData<Paginated<Project>>({
      queryKey: queryKeys.projectsAll,
    })) {
      for (const project of data?.items ?? []) projects.set(project.id, project);
    }
    const projectItems: CommandItem[] = [...projects.values()]
      .filter((project) => project.status === "active")
      .map((project) => ({
        id: `project:${project.id}`,
        label: project.name,
        hint: "Project",
        group: "Projects",
        icon: FolderKanban,
        run: navigate(`/projects/${project.id}`),
      }));

    const actions: CommandItem[] = [
      {
        id: "action:mark-all-read",
        label: "Mark all notifications read",
        group: "Actions",
        icon: CheckCheck,
        run: () => {
          setOpen(false);
          markAllRead.mutate();
        },
      },
    ];

    return [...nav, ...projectItems, ...actions];
  }, [queryClient, router, markAllRead]);

  if (!open) return null;
  return <PaletteDialog items={items} onClose={() => setOpen(false)} />;
}

/**
 * The open dialog: search input + listbox. Mounts only while open, so `query`
 * and `activeIndex` start fresh per open and the focus-capture effect needs
 * no state resets. Focus lands in the input on mount and returns to the
 * previously focused element on unmount.
 */
function PaletteDialog({
  items,
  onClose,
}: {
  items: CommandItem[];
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  // DOM-only mount effect: remember the previous focus target and land in the
  // input; restore focus when the dialog unmounts.
  useEffect(() => {
    restoreFocusRef.current = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    return () => {
      restoreFocusRef.current?.focus?.();
    };
  }, []);

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return items.slice(0, RESULT_LIMIT);
    return items
      .map((item) => ({ item, score: matchScore(item.label, needle) }))
      .filter((entry) => entry.score >= 0)
      .sort((a, b) => a.score - b.score)
      .slice(0, RESULT_LIMIT)
      .map((entry) => entry.item);
  }, [items, query]);

  // Keep the active option in view as the arrow keys walk the list.
  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(
      `[data-command-index="${activeIndex}"]`,
    );
    // jsdom has no scrollIntoView — optional call keeps the effect harmless.
    node?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex]);

  const runItem = (item: CommandItem | undefined) => {
    if (!item) return;
    item.run();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) =>
        results.length === 0 ? 0 : (current + 1) % results.length,
      );
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) =>
        results.length === 0 ? 0 : (current - 1 + results.length) % results.length,
      );
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      runItem(results[activeIndex]);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "Tab") {
      // Focus trap: the input is the only tabbable element in the panel, so
      // Tab simply wraps back onto it instead of escaping the dialog.
      event.preventDefault();
      inputRef.current?.focus();
    }
  };

  return (
    <div className="fixed inset-0 z-[60]">
      <div
        aria-hidden="true"
        className="animate-overlay-fade absolute inset-0 bg-scrim"
        onMouseDown={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="animate-menu-in absolute left-1/2 top-[18vh] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 overflow-hidden rounded-xl border border-line bg-surface shadow-e3"
      >
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Icon icon={Search} className="h-4 w-4 shrink-0 text-ink-3" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="Search pages, projects, actions…"
            aria-label="Command palette search"
            aria-controls="command-palette-listbox"
            aria-activedescendant={
              results.length > 0 ? `command-palette-option-${activeIndex}` : undefined
            }
            className="h-11 w-full bg-transparent text-ui text-ink-1 outline-none placeholder:text-ink-3"
          />
          <kbd
            aria-hidden="true"
            className="shrink-0 rounded-sm border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] font-medium text-ink-3"
          >
            esc
          </kbd>
        </div>

        <div
          id="command-palette-listbox"
          ref={listRef}
          role="listbox"
          aria-label="Commands"
          className="max-h-[50vh] overflow-y-auto p-1.5"
        >
          {results.length === 0 && (
            <p className="px-3 py-6 text-center text-ui text-ink-3">No matches.</p>
          )}
          {results.map((item, index) => (
            <button
              key={item.id}
              type="button"
              role="option"
              id={`command-palette-option-${index}`}
              data-command-index={index}
              aria-selected={index === activeIndex}
              tabIndex={-1}
              onMouseEnter={() => setActiveIndex(index)}
              onMouseDown={(event) => {
                event.preventDefault();
                runItem(item);
              }}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-ui transition-colors",
                index === activeIndex
                  ? "bg-surface-2 text-ink-1"
                  : "text-ink-2 hover:bg-surface-2/60 hover:text-ink-1",
              )}
            >
              <Icon
                icon={item.icon}
                className={cn(
                  "h-4 w-4 shrink-0",
                  index === activeIndex ? "text-accent" : "text-ink-3",
                )}
              />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              <span className="shrink-0 text-micro uppercase tracking-[0.04em] text-ink-3">
                {item.hint ?? item.group}
              </span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 border-t border-line px-3 py-1.5 text-micro text-ink-3">
          <span>↑↓ navigate</span>
          <span>↵ open</span>
          <span>esc close</span>
        </div>
      </div>
    </div>
  );
}
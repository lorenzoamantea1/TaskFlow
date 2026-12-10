"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, Menu, Moon, Search, Settings as SettingsIcon, Sun, UserCircle } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { NotificationsPopover } from "@/components/shell/NotificationsPopover";
import { useUnreadNotificationCount } from "@/hooks/useNotifications";
import { useAuthStore } from "@/stores/auth";
import { useSettingsStore, type ThemePreference } from "@/stores/settings";
import { cn } from "@/utils/cn";

/*
 * Topbar (plan §3.2): 56px, surface at 92% + blur, single hairline. The
 * search is a command entry on a sunken fill; the right cluster is quiet —
 * a dot chip for liveness, ghost icon buttons, and one avatar menu.
 */
export function Topbar({
  onOpenMenu,
  wsConnected,
  wsReconnecting,
}: {
  onOpenMenu: () => void;
  wsConnected: boolean;
  wsReconnecting: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const theme = useSettingsStore((state) => state.theme);
  const setTheme = useSettingsStore((state) => state.setTheme);
  const unreadQuery = useUnreadNotificationCount();
  const unread = unreadQuery.data ?? 0;

  const [query, setQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const mobileSearchRef = useRef<HTMLInputElement>(null);

  // "/" jumps to search from anywhere in the app — unless the user is already
  // typing somewhere or a dialog owns the keyboard.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target.isContentEditable
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      event.preventDefault();
      if (window.matchMedia("(max-width: 639px)").matches) {
        setMobileSearchOpen(true);
        requestAnimationFrame(() => mobileSearchRef.current?.focus());
      } else {
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Batch 6 §9: navigating away dismisses the mobile search overlay — without
  // this it keeps covering the new page until closed by hand (mirrors the
  // Sidebar drawer's pathname effect). The close function is reached through
  // a ref so the pathname effect performs no direct setState (same idiom as
  // Sidebar's onCloseRef).
  const closeMobileSearchRef = useRef<() => void>(() => {});
  useEffect(() => {
    closeMobileSearchRef.current = () => setMobileSearchOpen(false);
  });
  useEffect(() => {
    closeMobileSearchRef.current();
  }, [pathname]);

  // Track the OS scheme so the "system" preference can be resolved to the
  // theme that is actually on screen.
  const [systemDark, setSystemDark] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuTriggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  // Roving focus inside the account menu (plan §5.7 / IMPROVEMENT_PLAN §5.5d).
  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key)) return;
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    );
    if (items.length === 0) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLElement);
    let next = current;
    if (event.key === "ArrowDown") next = (current + 1) % items.length;
    if (event.key === "ArrowUp") next = (current - 1 + items.length) % items.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = items.length - 1;
    items[next]?.focus();
  };

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = query.trim();
    setMobileSearchOpen(false);
    router.push(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : "/search");
  };

  // Icon and label describe the EFFECTIVE theme (system → resolved via
  // matchMedia); otherwise, with the OS in dark mode, the toggle would show a
  // moon and offer "dark" — a no-op click.
  const effectiveDark = theme === "dark" || (theme === "system" && systemDark);
  const nextTheme: ThemePreference = effectiveDark ? "light" : "dark";

  const searchField = (
    <input
      ref={searchRef}
      type="search"
      value={query}
      onChange={(event) => setQuery(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Escape") event.currentTarget.blur();
      }}
      placeholder="Search all tasks…"
      aria-label="Search tasks"
      aria-keyshortcuts="/"
      className="h-9 w-full rounded-md border border-transparent bg-surface-2 pl-9 pr-9 text-ui text-ink-1 outline-none transition-colors placeholder:text-ink-3 focus:border-accent focus:bg-surface focus:ring-2 focus:ring-accent/25"
    />
  );

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface/90 px-4 backdrop-blur sm:px-6">
      <button
        type="button"
        onClick={onOpenMenu}
        aria-label="Open navigation"
        className="btn btn-ghost h-10 w-10 p-0 lg:hidden"
      >
        <Icon icon={Menu} className="h-4 w-4" />
      </button>

      <form onSubmit={submitSearch} className="relative hidden w-full max-w-[420px] sm:block" role="search">
        <Icon
          icon={Search}
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
        />
        {searchField}
        {!query && (
          <kbd
            aria-hidden="true"
            className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded-sm border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] font-medium text-ink-3 sm:block"
          >
            /
          </kbd>
        )}
      </form>

      <button
        type="button"
        onClick={() => setMobileSearchOpen(true)}
        aria-label="Search tasks"
        className="btn btn-ghost h-10 w-10 p-0 sm:hidden"
      >
        <Icon icon={Search} className="h-4 w-4" />
      </button>

      <div className="ml-auto flex items-center gap-2">
        <span
          title={
            wsConnected
              ? "Live updates connected"
              : wsReconnecting
                ? "Reconnecting…"
                : "Live updates offline"
          }
          className="hidden h-[22px] items-center gap-1.5 rounded-full px-2 text-micro text-ink-3 sm:inline-flex"
        >
          <span
            aria-hidden="true"
            className={cn(
              "h-1.5 w-1.5 rounded-full",
              wsConnected ? "bg-success-text" : "bg-ink-3",
            )}
          />
          {wsConnected ? "Live" : "Offline"}
        </span>

        <button
          type="button"
          onClick={() => setTheme(nextTheme)}
          aria-label={`Switch to ${nextTheme} theme`}
          className="btn btn-ghost h-10 w-10 p-0 sm:h-8 sm:w-8"
        >
          <Icon icon={effectiveDark ? Sun : Moon} className="h-4 w-4" />
        </button>

        <NotificationsPopover unread={unread} />

        <div className="relative" ref={menuRef} onKeyDown={onMenuKeyDown}>
          <button
            ref={menuTriggerRef}
            type="button"
            onClick={() => setMenuOpen((current) => !current)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className="btn btn-ghost h-10 w-10 rounded-full p-0 sm:h-8 sm:w-8"
          >
            <Avatar
              name={user?.username}
              avatarUrl={user?.avatar_url}
              size="sm"
              className="h-7 w-7 text-[11px]"
            />
          </button>
          {menuOpen && (
            <div
              role="menu"
              className="animate-menu-in absolute right-0 top-full z-30 mt-1.5 w-56 origin-top-right overflow-hidden rounded-lg border border-line bg-surface p-2 shadow-e2"
            >
              <div className="px-2 pb-2 pt-1">
                <p className="truncate text-ui font-medium text-ink-1">{user?.username}</p>
                <p className="truncate text-micro text-ink-3">{user?.email}</p>
              </div>
              <Link
                href="/profile"
                role="menuitem"
                onClick={() => setMenuOpen(false)}
                className="flex h-8 items-center gap-2 rounded-md px-2 text-ui text-ink-2 hover:bg-surface-2 hover:text-ink-1 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
              >
                <Icon icon={UserCircle} className="h-4 w-4" />
                Profile
              </Link>
              <Link
                href="/settings"
                role="menuitem"
                onClick={() => setMenuOpen(false)}
                className="flex h-8 items-center gap-2 rounded-md px-2 text-ui text-ink-2 hover:bg-surface-2 hover:text-ink-1 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
              >
                <Icon icon={SettingsIcon} className="h-4 w-4" />
                Settings
              </Link>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  void logout().then(() => router.replace("/login"));
                }}
                className="mt-1 flex h-8 w-full items-center gap-2 border-t border-line pt-1 text-ui text-danger-text hover:bg-danger-tint focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
              >
                <Icon icon={LogOut} className="h-4 w-4" />
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>

      {mobileSearchOpen && (
        <div className="animate-overlay-fade fixed inset-x-0 top-14 z-30 border-b border-line bg-surface p-3 sm:hidden">
          <form onSubmit={submitSearch} className="relative" role="search">
            <Icon
              icon={Search}
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
            />
            <input
              ref={mobileSearchRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setMobileSearchOpen(false);
              }}
              placeholder="Search all tasks…"
              aria-label="Search tasks"
              className="h-9 w-full rounded-md border border-line-strong bg-surface-2 pl-9 pr-3 text-ui text-ink-1 outline-none placeholder:text-ink-3 focus:border-accent focus:bg-surface focus:ring-2 focus:ring-accent/25"
            />
          </form>
        </div>
      )}
    </header>
  );
}
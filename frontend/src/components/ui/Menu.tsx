"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { MoreHorizontal } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { cn } from "@/utils/cn";

export interface MenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  /** Danger items are grouped after a hairline (plan §5.7). */
  danger?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
  /** Render as a link instead of a button. */
  href?: string;
}

/**
 * Kebab / dropdown menu (plan §5.7): surface sheet, e2 elevation, 8px padding,
 * 32px items, danger separated by a hairline. Roving ArrowUp/Down/Home/End
 * focus, Escape closes and restores focus to the trigger, outside pointer
 * closes (same contract as the Topbar account menu).
 */
export function Menu({
  items,
  label = "Actions",
  className,
  width = "w-48",
  onOpenChange,
}: {
  items: MenuItem[];
  label?: string;
  className?: string;
  width?: string;
  /** Lets hover-reveal wrappers (cards) keep the trigger visible while open. */
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    // ARIA menu pattern: on open, land on the first enabled menuitem.
    containerRef.current
      ?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')
      ?.focus();
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // Roving focus inside the menu (plan §9.5 / IMPROVEMENT_PLAN §5.5d).
  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key)) return;
    const menuItems = Array.from(
      containerRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [],
    );
    if (menuItems.length === 0) return;
    event.preventDefault();
    const current = menuItems.indexOf(document.activeElement as HTMLElement);
    let next = current;
    if (event.key === "ArrowDown") next = (current + 1) % menuItems.length;
    if (event.key === "ArrowUp") next = (current - 1 + menuItems.length) % menuItems.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = menuItems.length - 1;
    menuItems[next]?.focus();
  };

  const select = (item: MenuItem) => {
    setOpen(false);
    item.onSelect?.();
  };

  const renderItem = (item: MenuItem) => {
    const classes = cn(
      "flex h-8 w-full items-center gap-2 rounded-md px-2 text-ui font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50",
      item.danger ? "text-danger-text hover:bg-danger-tint" : "text-ink-2 hover:bg-surface-2 hover:text-ink-1",
    );
    if (item.href) {
      return (
        <Link
          key={item.key}
          role="menuitem"
          href={item.href}
          tabIndex={-1}
          onClick={() => setOpen(false)}
          className={classes}
        >
          {item.icon}
          {item.label}
        </Link>
      );
    }
    return (
      <button
        key={item.key}
        type="button"
        role="menuitem"
        tabIndex={-1}
        disabled={item.disabled}
        onClick={() => select(item)}
        className={classes}
      >
        {item.icon}
        {item.label}
      </button>
    );
  };

  // Hairline before the first danger item (plan §5.7).
  const firstDanger = items.findIndex((item) => item.danger);
  const body = items.map((item, index) => {
    if (item.danger && index === firstDanger) {
      return (
        <div key={`${item.key}-group`} className="contents">
          <div role="separator" className="my-1 h-px bg-line" />
          {renderItem(item)}
        </div>
      );
    }
    return renderItem(item);
  });

  return (
    <div ref={containerRef} className={cn("relative", className)} onKeyDown={onMenuKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((current) => !current)}
        className="btn btn-ghost h-8 w-8 p-0"
      >
        <Icon icon={MoreHorizontal} className="h-4 w-4" />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={label}
          className={cn(
            "animate-menu-in absolute right-0 top-full z-30 mt-1.5 origin-top-right overflow-hidden rounded-lg border border-line bg-surface p-2 shadow-e2",
            width,
          )}
        >
          {body}
        </div>
      )}
    </div>
  );
}
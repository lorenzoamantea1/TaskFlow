import { CalendarDays } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { cn } from "@/utils/cn";

/**
 * Static, token-styled kanban artifact for the landing hero and the auth
 * brand panel (plan §4.1/§4.2): three columns, four cards, one overdue chip.
 * Pure JSX — no screenshots to maintain, on-brand in both themes. Decorative,
 * so the whole thing is hidden from assistive technology.
 */

interface MockCard {
  title: string;
  tag?: string;
  overdue?: boolean;
  people: string[];
}

const COLUMNS: { title: string; dot: string; cards: MockCard[] }[] = [
  {
    title: "Todo",
    dot: "bg-status-todo-dot",
    cards: [
      { title: "Draft the Q1 launch plan", tag: "planning", people: ["AL", "MK"] },
      { title: "Audit onboarding emails", people: ["JD"] },
    ],
  },
  {
    title: "In progress",
    dot: "bg-status-in-progress-dot",
    cards: [
      { title: "Revise pricing page copy", tag: "copy", people: ["MK", "AL", "JD"] },
      { title: "Fix mobile nav overflow", overdue: true, people: ["JD"] },
    ],
  },
  {
    title: "Done",
    dot: "bg-status-completed-dot",
    cards: [{ title: "Ship dark mode", people: ["AL", "MK"] }],
  },
];

export function MockBoard({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "grid grid-cols-3 gap-3 rounded-lg border border-line-strong bg-surface p-3 shadow-e2",
        className,
      )}
    >
      {COLUMNS.map((column) => (
        <div key={column.title} className="flex min-w-0 flex-col gap-2">
          <div className="flex items-center gap-1.5 px-1">
            <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", column.dot)} />
            <span className="truncate text-micro font-medium text-ink-1">
              {column.title}
            </span>
            <span className="ml-auto rounded-full bg-surface-2 px-1.5 font-mono text-micro font-medium tabular-nums text-ink-3">
              {column.cards.length}
            </span>
          </div>
          {column.cards.map((card) => (
            <div
              key={card.title}
              className="rounded-md border border-line bg-surface p-2 shadow-e1"
            >
              <p className="truncate text-[11px] font-medium leading-4 text-ink-1">
                {card.title}
              </p>
              <div className="mt-1.5 flex items-center gap-1.5">
                {card.tag && (
                  <span className="rounded-sm border border-line bg-surface px-1 font-mono text-[9px] text-ink-2">
                    #{card.tag}
                  </span>
                )}
                {card.overdue && (
                  <span className="inline-flex items-center gap-1 rounded-sm bg-danger-tint px-1 py-px text-[9px] font-medium text-danger-text">
                    <Icon icon={CalendarDays} className="h-2.5 w-2.5" />
                    2d late
                  </span>
                )}
                <span className="ml-auto flex -space-x-1">
                  {card.people.map((person, index) => (
                    <span
                      key={index}
                      className="grid h-4 w-4 place-items-center rounded-full bg-accent-soft text-[8px] font-semibold text-accent-strong ring-1 ring-surface"
                    >
                      {person}
                    </span>
                  ))}
                </span>
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
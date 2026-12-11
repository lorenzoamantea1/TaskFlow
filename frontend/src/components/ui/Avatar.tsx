import Image from "next/image";
import { UserRound } from "lucide-react";
import { initials } from "@/utils/labels";
import { cn } from "@/utils/cn";

/*
 * Avatars (plan §5.5). Initials keep a deterministic muted hue derived from
 * the username so people stay distinguishable in 20px stacks; the six
 * tints are the semantic annotation tints (ink-1 text on all of them, both
 * themes), which keeps the palette to one source.
 */
const SIZES = {
  xs: "h-5 w-5 text-[9px]",
  sm: "h-6 w-6 text-[10px]",
  md: "h-8 w-8 text-xs",
  lg: "h-12 w-12 text-sm",
} as const;

const SWATCHES = [
  "bg-accent-soft",
  "bg-status-completed-tint",
  "bg-status-in-review-tint",
  "bg-danger-tint",
  "bg-status-backlog-tint",
  "bg-surface-3",
] as const;

function swatchFor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return SWATCHES[hash % SWATCHES.length];
}

export function Avatar({
  name,
  avatarUrl,
  size = "md",
  className,
}: {
  name: string | null | undefined;
  avatarUrl?: string | null;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  // A null/empty name means "no person here" (e.g. an unassigned task):
  // render a quiet dashed placeholder instead of fabricating initials for
  // the literal string "Unassigned".
  const unassigned = name == null || name.trim() === "";
  const label = unassigned ? "Unassigned" : name;
  const remote =
    !unassigned &&
    typeof avatarUrl === "string" &&
    /^https?:\/\//i.test(avatarUrl)
      ? avatarUrl
      : null;

  if (unassigned && !remote) {
    return (
      <span
        title={label}
        aria-label={label}
        className={cn(
          "inline-flex shrink-0 select-none items-center justify-center rounded-full border border-dashed border-line-strong text-ink-3",
          SIZES[size],
          className,
        )}
      >
        <UserRound className="h-3 w-3" aria-hidden="true" />
      </span>
    );
  }

  return (
    <span
      title={label}
      aria-label={label}
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-medium text-ink-1 ring-1 ring-line",
        remote ? "bg-surface-2" : swatchFor(label),
        SIZES[size],
        className,
      )}
    >
      {remote ? (
        <Image
          src={remote}
          alt={label}
          width={48}
          height={48}
          unoptimized
          className="h-full w-full object-cover"
        />
      ) : (
        initials(label)
      )}
    </span>
  );
}

export function AvatarGroup({
  people,
  max = 5,
  size = "md",
}: {
  people: { name: string | null | undefined; avatarUrl?: string | null }[];
  max?: number;
  /** Stack size: `xs` (20px) for card meta lines, `md` (32px) default. */
  size?: keyof typeof SIZES;
}) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  const stackSize = SIZES[size];
  return (
    <span className="flex items-center -space-x-0.5">
      {shown.map((person, index) => (
        <Avatar
          key={`${person.name ?? "anon"}-${index}`}
          name={person.name}
          avatarUrl={person.avatarUrl}
          size={size}
          className="ring-2 ring-surface"
        />
      ))}
      {extra > 0 && (
        <span
          className={cn(
            "inline-flex items-center justify-center rounded-full bg-surface-2 font-mono font-medium tabular-nums text-ink-2 ring-2 ring-surface",
            stackSize,
          )}
        >
          {/* audit-8 a11y P3-9: "+3" alone announces as "plus 3". */}
          <span aria-hidden="true">+{extra}</span>
          <span className="sr-only">and {extra} more</span>
        </span>
      )}
    </span>
  );
}
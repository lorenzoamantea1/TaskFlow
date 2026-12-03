import Image from "next/image";
import { initials } from "@/utils/labels";
import { cn } from "@/utils/cn";

const SIZES = {
  sm: "h-6 w-6 text-[10px]",
  md: "h-8 w-8 text-xs",
  lg: "h-10 w-10 text-sm",
} as const;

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
  const label = name ?? "Unknown";
  const remote =
    typeof avatarUrl === "string" && /^https?:\/\//i.test(avatarUrl)
      ? avatarUrl
      : null;

  return (
    <span
      title={label}
      aria-label={label}
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full bg-indigo-100 font-semibold text-indigo-700 ring-1 ring-indigo-200 dark:bg-indigo-950 dark:text-indigo-300 dark:ring-indigo-900",
        SIZES[size],
        className,
      )}
    >
      {remote ? (
        <Image
          src={remote}
          alt={label}
          width={40}
          height={40}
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
}: {
  people: { name: string | null | undefined; avatarUrl?: string | null }[];
  max?: number;
}) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <span className="flex items-center -space-x-2">
      {shown.map((person, index) => (
        <Avatar
          key={`${person.name ?? "anon"}-${index}`}
          name={person.name}
          avatarUrl={person.avatarUrl}
          className="ring-2 ring-white dark:ring-slate-900"
        />
      ))}
      {extra > 0 && (
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-xs font-medium text-slate-600 ring-2 ring-white dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-900">
          +{extra}
        </span>
      )}
    </span>
  );
}

import Link from "next/link";
import { KanbanSquare } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { APP_NAME, cn } from "@/utils/cn";

/**
 * The app's brand mark, single source for every nav surface (sidebar,
 * auth pages, landing topbar). User-tuned post-plan: a 20px KanbanSquare
 * at stroke 2 (heavier than the app-wide 1.75, lighter than the first
 * 24px/2.5 pass), no backing box. Change it here, not per surface.
 */
export function BrandMark({
  href = "/",
  className,
}: {
  href?: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-2 text-ui font-semibold text-ink-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        className,
      )}
    >
      <Icon icon={KanbanSquare} className="h-5 w-5 text-ink-1" strokeWidth={2} />
      {APP_NAME}
    </Link>
  );
}
import type { ReactNode } from "react";
import { SectionCard } from "@/components/shell/Blocks";
import { cn } from "@/utils/cn";

/**
 * Chart section frame (plan §7): the SectionCard recipe (title, description,
 * actions) plus a chart body region. Consumes the Phase 1/2 primitives —
 * this only adds the semantic name and the body hook the chart pages share.
 *
 * Accessibility (plan §7): the chart itself carries `role="img"` +
 * `aria-label` (chart components take a `summary` prop); the frame stays
 * plain layout so the two never double-announce.
 */
export function ChartFrame({
  title,
  description,
  actions,
  className,
  bodyClassName,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  return (
    <SectionCard
      title={title}
      description={description}
      actions={actions}
      className={className}
    >
      <div className={cn("w-full", bodyClassName)}>{children}</div>
    </SectionCard>
  );
}
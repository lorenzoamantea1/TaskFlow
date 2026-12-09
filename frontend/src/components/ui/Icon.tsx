import type { LucideIcon } from "lucide-react";
import type { SVGProps } from "react";

/**
 * Shared lucide wrapper (plan §2.5): one stroke weight for the whole app.
 * Lucide's default stroke of 2 reads heavy at the 16px UI grid, so every
 * icon goes through this at 1.75 unless it explicitly overrides.
 * Icons are decorative by contract — pair them with text or aria-label.
 */
export function Icon({
  icon: LucideIconComponent,
  strokeWidth = 1.75,
  ...props
}: { icon: LucideIcon } & SVGProps<SVGSVGElement>) {
  return (
    <LucideIconComponent aria-hidden="true" strokeWidth={strokeWidth} {...props} />
  );
}
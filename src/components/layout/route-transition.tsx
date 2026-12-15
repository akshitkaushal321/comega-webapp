"use client";

import { usePathname } from "next/navigation";
import "./route-transition.css";

/**
 * Keyed by pathname so each navigation fades the incoming page in smoothly.
 * Opacity-only animation (no transform/filter) so fixed app chrome inside
 * pages is never affected. Disabled under reduced motion.
 */
export function RouteTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div key={pathname} className="cm-route-transition">
      {children}
    </div>
  );
}

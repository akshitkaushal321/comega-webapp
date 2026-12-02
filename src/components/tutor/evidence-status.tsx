"use client";

import { AlertTriangle, CheckCircle2 } from "lucide-react";
import type { SISMEvidenceStatus } from "@/lib/sism/evidence-status";

const STATUS_META: Record<
  Exclude<SISMEvidenceStatus, "unchecked">,
  { icon: typeof CheckCircle2; label: string }
> = {
  verified: { icon: CheckCircle2, label: "Evidence checked" },
  partial: { icon: AlertTriangle, label: "Partially verified" },
  insufficient: { icon: AlertTriangle, label: "Insufficient evidence" },
};

/**
 * Compact post-answer verification status, rendered directly beneath the
 * generated answer. Driven exclusively by the validator's grounding verdict —
 * never merely because sources were retrieved.
 */
export function EvidenceStatus({ status }: { status: SISMEvidenceStatus }) {
  if (status === "unchecked") return null;

  const { icon: Icon, label } = STATUS_META[status];

  return (
    <div className="mt-2 flex items-center gap-1.5 text-[11px] text-[#9CA3AF] animate-fade-in" role="status">
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

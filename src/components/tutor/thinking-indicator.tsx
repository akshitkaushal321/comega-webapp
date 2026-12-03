"use client";

import type { SISMResearchStage } from "@/types/sism";
import { StatusIndicator } from "./status-indicator";

interface ThinkingIndicatorProps {
  /** Retained for caller compatibility; StatusIndicator rotates through status phrases. */
  stage?: SISMResearchStage | null;
  phrases?: readonly string[];
}

/** Wrapper rendering the animated StatusIndicator before the first streamed token. */
export function ThinkingIndicator({ phrases }: ThinkingIndicatorProps) {
  return <StatusIndicator phrases={phrases} />;
}

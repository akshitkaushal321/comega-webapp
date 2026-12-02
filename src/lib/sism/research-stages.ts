import type { SISMResearchStage } from "../../types/sism.ts";

/**
 * Ordered research activity stages surfaced through the tutor SSE stream.
 * The orchestrator emits them as `stage` events in the order their operations
 * complete (or enter), and the UI renders the latest stage until the next one
 * arrives — never a completed stage before its operation finished.
 */
export const RESEARCH_STAGES: readonly SISMResearchStage[] = [
  "understanding",
  "retrieval",
  "evaluating",
  "preparing",
  "verifying",
];

export const RESEARCH_STAGE_LABELS: Record<SISMResearchStage, string> = {
  understanding: "Understanding question",
  retrieval: "Retrieving information",
  evaluating: "Evaluating sources",
  preparing: "Preparing response",
  verifying: "Verifying evidence",
};

export function isResearchStage(value: unknown): value is SISMResearchStage {
  return (
    typeof value === "string" &&
    (RESEARCH_STAGES as readonly string[]).includes(value)
  );
}

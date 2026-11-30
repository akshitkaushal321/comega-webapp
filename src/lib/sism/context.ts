/**
 * SISM · System 1 — Context Awareness System
 *
 * Builds a request-scoped working set from the meaning-aware history selector
 * and the subject payload supplied by the client. Never persists anything.
 */

import type { ContextAwarenessSystem, SISMDegradationReason } from "../../types/sism";
import { selectRelevantHistoryWithReason } from "../ai/conversation-context.ts";

function compressSubjectExcerpt(
  files: Array<{ content?: string }>,
  budgetChars: number,
  entities: string[]
): string {
  const kept: string[] = [];
  let used = 0;
  for (const file of files) {
    const content = file.content?.trim();
    if (!content) continue;
    for (const paragraph of content.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean)) {
      const relevant = entities.some((entity) => paragraph.toLowerCase().includes(entity.toLowerCase()));
      if (!relevant && used > budgetChars * 0.5) continue;
      if (used + paragraph.length > budgetChars && kept.length) break;
      kept.push(paragraph);
      used += paragraph.length + 2;
      if (used >= budgetChars) break;
    }
    if (used >= budgetChars) break;
  }
  return kept.join("\n\n");
}

export function createContextAwarenessSystem(): ContextAwarenessSystem {
  return {
    build({ request, analysis, budgetChars }) {
      const entities = analysis.keyphrases.slice(0, 8);
      // Pass NLP's own signals into selection instead of re-deriving them here.
      const selection = selectRelevantHistoryWithReason(
        request.history,
        analysis.resolvedQuestion,
        budgetChars,
        analysis.isFollowUp,
        {
          analysis: {
            resolvedQuestion: analysis.resolvedQuestion,
            entities,
            intent: analysis.intent,
            isFollowUp: analysis.isFollowUp,
            followUpKind: analysis.followUpKind,
            ambiguous: analysis.ambiguity,
          },
          compress: true,
        }
      );

      const subjectExcerpt = compressSubjectExcerpt(
        request.subjectContext?.files ?? [],
        Math.max(0, budgetChars - selection.messages.reduce((sum, entry) => sum + entry.content.length, 0)),
        entities
      );

      const studentSnapshot = request.studentData?.trim() || "";
      const messages = selection.messages;
      const charBudgetUsed =
        messages.reduce((sum, entry) => sum + entry.content.length, 0) +
        subjectExcerpt.length +
        studentSnapshot.length;

      const degraded: SISMDegradationReason[] = [];
      if (selection.reason === "relevant_history_truncated") degraded.push("history_truncated");
      if (selection.ambiguous) degraded.push("ambiguous_reference");

      const topics = selection.topics || [];
      const contextSummary = [
        topics.length ? `Active topics: ${topics.slice(0, 5).join(", ")}` : "",
        selection.ambiguous ? "The reference may be ambiguous — clarify if it cannot be resolved." : "",
      ]
        .filter(Boolean)
        .join(" ");

      return {
        messages,
        subjectExcerpt,
        studentSnapshot,
        references: entities,
        charBudgetUsed,
        topics,
        ambiguous: selection.ambiguous,
        compressed: selection.compressed,
        contextSummary,
        traceReason: selection.reason,
        degraded: degraded.length ? degraded[0] : undefined,
      };
    },
  };
}

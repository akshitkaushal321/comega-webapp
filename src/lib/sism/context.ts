/**
 * SISM · System 1 — Context Awareness System
 *
 * Builds a request-scoped working set from the meaning-aware history selector
 * and the subject payload supplied by the client. Never persists anything.
 */

import type { ContextAwarenessSystem, SISMDegradationReason } from "../../types/sism";
import { selectRelevantHistoryWithReason } from "../ai/conversation-context.ts";

interface ScoredParagraph {
  text: string;
  order: number;
  score: number;
}

const STRUCTURAL_SIGNAL = /^#{1,4}\s|\b(definition|theorem|formula|equation|law|principle|example|summary)\b|[:=]/i;

function scoreParagraph(paragraph: string, terms: string[]): number {
  const lower = paragraph.toLowerCase();
  let score = 0;
  for (const term of terms) {
    if (term.length < 2) continue;
    if (lower.includes(term)) score += 3;
  }
  if (score > 0 && STRUCTURAL_SIGNAL.test(paragraph)) {
    score += 2;
  }
  return score;
}

function compressSubjectExcerpt(
  files: Array<{ content?: string }>,
  budgetChars: number,
  entities: string[],
  resolvedQuestion = ""
): string {
  if (budgetChars <= 0) return "";

  const terms = [
    ...new Set([
      ...entities.map((e) => e.toLowerCase()),
      ...(resolvedQuestion.toLowerCase().match(/[a-z0-9\p{Script=Devanagari}]{3,}/gu) ?? []),
    ]),
  ].slice(0, 14);

  const candidates: ScoredParagraph[] = [];
  let order = 0;
  for (const file of files) {
    const content = file.content?.trim();
    if (!content) continue;
    for (const paragraph of content.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean)) {
      candidates.push({
        text: paragraph,
        order: order++,
        score: scoreParagraph(paragraph, terms),
      });
    }
  }

  if (!candidates.length) return "";

  // Pick highest-relevance paragraphs first within budget, then restore
  // original document order so definitions and examples stay coherent.
  const ranked = [...candidates].sort((a, b) => b.score - a.score || a.order - b.order);
  const selected: ScoredParagraph[] = [];
  let used = 0;

  for (const item of ranked) {
    const addition = item.text.length + (selected.length ? 2 : 0);
    if (used + addition > budgetChars) {
      if (selected.length === 0) {
        selected.push({ ...item, text: item.text.slice(0, budgetChars) });
      }
      continue;
    }
    selected.push(item);
    used += addition;
    if (used >= budgetChars) break;
  }

  selected.sort((a, b) => a.order - b.order);
  return selected.map((item) => item.text).join("\n\n");
}

export function createContextAwarenessSystem(): ContextAwarenessSystem {
  return {
    build({ request, analysis, budgetChars, excerptBudgetChars }) {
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
        excerptBudgetChars ??
          Math.max(0, budgetChars - selection.messages.reduce((sum, entry) => sum + entry.content.length, 0)),
        entities,
        analysis.resolvedQuestion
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

import type { CpieDecision, InterpretedIntelligence, ServiceContext } from "@/types/backend";

export interface DecisionMaker { decide(context: ServiceContext, intelligence: InterpretedIntelligence): Promise<CpieDecision[]>; }

/** Deterministic baseline decision policy. Services remain responsible for executing decisions. */
export class DefaultDecisionMaker implements DecisionMaker {
  async decide(context: ServiceContext, intelligence: InterpretedIntelligence): Promise<CpieDecision[]> {
    if (intelligence.userId !== context.userId) return [];
    const decisions: CpieDecision[] = [];
    const add = (kind: CpieDecision["kind"], targetSection: CpieDecision["targetSection"], title: string, rationale: string, signalKey: string, topic?: string) => {
      decisions.push({ id: `${context.requestId}:${decisions.length}`, userId: context.userId, targetSection, kind, title, rationale, sourceSignalKeys: [signalKey], ...(topic ? { topic } : {}), createdAt: new Date().toISOString() });
    };
    for (const signal of intelligence.signals) {
      if (signal.key === "assessment_needs_review") add("review_topic", "ai_tutor", "Review recent assessment topics", "A recent assessment score indicates these concepts may need another pass.", signal.key);
      else if (signal.key === "assessment_weak_topic" && typeof signal.value === "string") add("review_topic", "ai_tutor", `Review ${signal.value}`, "This topic was answered incorrectly in a completed assessment.", signal.key, signal.value);
      else if (signal.key === "assessment_strong_topic" && typeof signal.value === "string") add("generate_assessment", "skill_assessment", `Take advanced challenge on ${signal.value}`, "Solid performance on this topic! Test your mastery with deeper practice.", signal.key, signal.value);
      else if (signal.key === "topic_studied" && typeof signal.value === "string") add("generate_assessment", "skill_assessment", `Check your understanding of ${signal.value}`, "Practice can reinforce a recently studied topic.", signal.key, signal.value);
    }
    // Repeated signals for the same topic/kind must not spawn duplicate
    // decisions (e.g. the same weak topic across several assessments).
    const seen = new Set<string>();
    return decisions.filter((decision) => {
      const key = `${decision.kind}|${decision.targetSection}|${(decision.topic ?? decision.title).toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
}

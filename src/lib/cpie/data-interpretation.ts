import type { ComegaEvent, InterpretedIntelligence, JsonValue, ServiceContext } from "@/types/backend";

export interface IntelligenceEventRepository { listRecent(context: ServiceContext, limit: number): Promise<ComegaEvent[]>; }
export interface IntelligenceInterpreter { interpret(context: ServiceContext, events: ComegaEvent[]): Promise<InterpretedIntelligence>; }

/** Deterministic baseline: extracts studied topics and assessment results without an LLM call. */
export class DeterministicDataInterpreter implements IntelligenceInterpreter {
  async interpret(context: ServiceContext, events: ComegaEvent[]): Promise<InterpretedIntelligence> {
    const scoped = events.filter((event) => event.userId === context.userId);
    const topics = new Map<string, string[]>();
    for (const event of scoped) {
      const topic = event.metadata?.topic;
      if (event.type === "topic_studied" && typeof topic === "string" && topic.trim()) {
        const ids = topics.get(topic.trim().toLocaleLowerCase()) ?? [];
        ids.push(event.id);
        topics.set(topic.trim().toLocaleLowerCase(), ids);
      }
    }
    const signals: InterpretedIntelligence["signals"] = [...topics].map(([topic, sourceEventIds]) => ({ key: "topic_studied", value: topic, confidence: 1, sourceEventIds }));
    for (const event of scoped) {
      const score = event.metadata?.score;
      if (event.type === "assessment_completed" && typeof score === "number" && Number.isFinite(score) && score >= 0 && score <= 100) {
        signals.push({ key: score < 60 ? "assessment_needs_review" : "assessment_score", value: score as JsonValue, confidence: 1, sourceEventIds: [event.id] });
        const weakTopics = event.metadata?.weakTopics;
        const topicAccuracy = event.metadata?.topicAccuracy;
        if (typeof topicAccuracy === "object" && topicAccuracy !== null && !Array.isArray(topicAccuracy)) {
          for (const [topicName, accVal] of Object.entries(topicAccuracy)) {
            if (typeof accVal === "number" && Number.isFinite(accVal)) {
              if (accVal >= 70) {
                signals.push({ key: "assessment_strong_topic", value: topicName.trim(), confidence: 1, sourceEventIds: [event.id] });
              } else {
                signals.push({ key: "assessment_weak_topic", value: topicName.trim(), confidence: 1, sourceEventIds: [event.id] });
              }
            }
          }
        } else if (Array.isArray(weakTopics)) {
          for (const topic of weakTopics) {
            if (typeof topic === "string" && topic.trim()) signals.push({ key: "assessment_weak_topic", value: topic.trim(), confidence: 1, sourceEventIds: [event.id] });
          }
        }
      }
    }
    return { userId: context.userId, section: "dashboard", signals, generatedAt: new Date().toISOString() };
  }
}

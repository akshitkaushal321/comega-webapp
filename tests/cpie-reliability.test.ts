import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { InMemoryIntelligenceSharing, validateComegaEvent } from "../src/lib/cpie/intelligence-sharing.ts";
import { DefaultDecisionMaker } from "../src/lib/cpie/decision-response.ts";
import { computeLearningInsights } from "../src/lib/cpie/learning-insights.ts";
import type { ComegaEvent, InterpretedIntelligence } from "../src/types/backend.ts";

const ctx = (userId: string) => ({ userId, requestId: `req-${userId}`, section: "ai_tutor" as const });

function topicEvent(userId: string, key: string, topic = "Gravity"): ComegaEvent {
  return {
    id: `evt-${key}`,
    userId,
    section: "ai_tutor",
    type: "topic_studied",
    subjectId: "sub-1",
    resourceId: "conv-1",
    occurredAt: new Date().toISOString(),
    idempotencyKey: key,
    metadata: { topic },
  };
}

describe("intelligence bus: validation and dedupe", () => {
  test("rejects section/type mismatches and foreign users", async () => {
    const bus = new InMemoryIntelligenceSharing();
    const bad: ComegaEvent = { ...topicEvent("user-a", "k1"), section: "dashboard" };
    assert.equal(validateComegaEvent(bad, ctx("user-a")), false);
    const foreign = await bus.publish(ctx("user-b"), topicEvent("user-a", "k2"));
    assert.equal(foreign.ok, false);
  });

  test("idempotency keys dedupe repeat publishes", async () => {
    const bus = new InMemoryIntelligenceSharing();
    const event = topicEvent("user-a", "same-key");
    await bus.publish(ctx("user-a"), event);
    await bus.publish(ctx("user-a"), event);
    const recent = await bus.listRecent(ctx("user-a"), 10);
    assert.equal(recent.length, 1);
  });
});

describe("intelligence bus: per-user retention", () => {
  test("one busy user cannot evict another user's history", async () => {
    const bus = new InMemoryIntelligenceSharing({ maxEvents: 100 });
    for (let i = 0; i < 30; i++) {
      await bus.publish(ctx("user-b"), topicEvent("user-b", `b-${i}`, `Topic ${i}`));
    }
    for (let i = 0; i < 250; i++) {
      await bus.publish(ctx("user-a"), topicEvent("user-a", `a-${i}`, `Topic ${i}`));
    }
    const bRecent = await bus.listRecent(ctx("user-b"), 200);
    assert.equal(bRecent.length, 30);
    const aRecent = await bus.listRecent(ctx("user-a"), 500);
    assert.equal(aRecent.length, 100);
  });

  test("listRecent honours the 200 cap the orchestrator requests", async () => {
    const bus = new InMemoryIntelligenceSharing({ maxEvents: 200 });
    for (let i = 0; i < 210; i++) {
      await bus.publish(ctx("user-a"), topicEvent("user-a", `k-${i}`, `T${i}`));
    }
    const recent = await bus.listRecent(ctx("user-a"), 500);
    assert.equal(recent.length, 200);
  });

  test("getContext dedupes repeated topics", async () => {
    const bus = new InMemoryIntelligenceSharing();
    await bus.publish(ctx("user-a"), topicEvent("user-a", "t1", "Gravity"));
    await bus.publish(ctx("user-a"), topicEvent("user-a", "t2", "gravity"));
    await bus.publish(ctx("user-a"), topicEvent("user-a", "t3", "Orbits"));
    const result = await bus.getContext(ctx("user-a"), { section: "dashboard" });
    assert.equal(result.ok, true);
    if (result.ok) assert.deepEqual(result.data.relevantTopics, ["Gravity", "Orbits"]);
  });
});

describe("decisions: no duplicates for repeated signals", () => {
  test("same weak topic across events yields one decision", async () => {
    const maker = new DefaultDecisionMaker();
    const intelligence: InterpretedIntelligence = {
      userId: "user-a",
      section: "dashboard",
      generatedAt: new Date().toISOString(),
      signals: [
        { key: "assessment_weak_topic", value: "Gravity", confidence: 1, sourceEventIds: ["e1"] },
        { key: "assessment_weak_topic", value: "Gravity", confidence: 1, sourceEventIds: ["e2"] },
        { key: "assessment_weak_topic", value: "Orbits", confidence: 1, sourceEventIds: ["e3"] },
      ],
    };
    const decisions = await maker.decide(ctx("user-a"), intelligence);
    assert.equal(decisions.length, 2);
    assert.ok(decisions.every((d) => d.sourceSignalKeys.length > 0));
  });
});

describe("learning insights: malformed inputs stay finite", () => {
  test("attempt without a score does not produce NaN accuracy", () => {
    const insights = computeLearningInsights({
      attempts: [
        {
          id: "att-1",
          assessmentId: "as-1",
          subjectId: "sub-1",
          subjectTitle: "Physics",
          responses: {},
          weakTopics: ["Gravity"],
          completedAt: "2026-01-01T00:00:00.000Z",
        } as never,
      ],
    });
    assert.equal(insights.weaknesses.length, 1);
    assert.ok(Number.isFinite(insights.weaknesses[0].accuracyRate));
  });
});

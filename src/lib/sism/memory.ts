/**
 * SISM · System 2 — Memory System
 *
 * Step-2 wrapper. Persistent preferences/summaries/facts need a Lovable-managed
 * Supabase schema, so this implementation uses an explicitly ephemeral store.
 * It is honest about degradation and is not wired into the live route yet.
 */

import type {
  MemorySystem,
  SISMConsentedFact,
  SISMMemorySnapshot,
} from "@/types/sism";

interface MemoryRecord {
  preferences: Record<string, string | number | boolean>;
  facts: SISMConsentedFact[];
}

const ephemeral = new Map<string, MemoryRecord>();

function recordFor(userId: string): MemoryRecord {
  const existing = ephemeral.get(userId);
  if (existing) return existing;
  const created: MemoryRecord = { preferences: {}, facts: [] };
  ephemeral.set(userId, created);
  return created;
}

function newId(): string {
  const cryptoRef = globalThis.crypto as Crypto | undefined;
  return cryptoRef?.randomUUID?.() || `fact-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function termsOf(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9+#.-]{2,}/g) || []).slice(0, 16);
}

function relevantFacts(facts: SISMConsentedFact[], query: string): SISMConsentedFact[] {
  const terms = termsOf(query);
  if (!terms.length) return facts.slice(-3);
  return facts
    .filter((fact) => {
      const haystack = `${fact.key} ${fact.value}`.toLowerCase();
      return terms.some((term) => haystack.includes(term));
    })
    .slice(-3);
}

export function createMemorySystem(): MemorySystem {
  return {
    async recall({ userId, query, maxItems }): Promise<SISMMemorySnapshot> {
      if (!userId) {
        return {
          preferences: {},
          summaries: [],
          consentedFacts: [],
          degraded: "memory_unavailable",
        };
      }
      const record = recordFor(userId);
      const facts = relevantFacts(record.facts, query).slice(0, maxItems);
      return {
        preferences: { ...record.preferences },
        summaries: [],
        consentedFacts: facts,
        degraded: record.facts.length === 0 ? "memory_unavailable" : undefined,
      };
    },

    async remember({ userId, fact }): Promise<SISMConsentedFact> {
      const full: SISMConsentedFact = {
        ...fact,
        id: newId(),
        userId,
        createdAt: new Date().toISOString(),
      };
      recordFor(userId).facts.push(full);
      return full;
    },

    async forget({ userId, factId }): Promise<void> {
      const record = recordFor(userId);
      record.facts = record.facts.filter((fact) => fact.id !== factId);
    },
  };
}

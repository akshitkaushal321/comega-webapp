/**
 * SISM · System 2 — Memory System
 *
 * Persistent, consent-aware memory backed by Supabase. All reads/writes use the
 * authenticated user's JWT, so RLS is the isolation boundary. When no token is
 * available (guests/offline) the system degrades explicitly instead of
 * pretending a memory exists.
 *
 * Tables (see src/lib/sism/migrations/20261212_create_sism_memory.sql):
 * - sism_memory_preferences  (one row per user)
 * - sism_memory_facts        (explicitly consented facts)
 * - sism_conversation_summaries
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  MemorySystem,
  SISMConsentedFact,
  SISMMemorySnapshot,
} from "@/types/sism";
import { createUserSupabaseClient } from "../server-supabase.ts";

interface MemoryRow {
  id: string;
  user_id: string;
  key: string;
  value: string;
  source: string;
  consent_at: string;
  confirmed_at: string | null;
  created_at: string;
  expires_at: string | null;
}

interface PreferenceRow {
  preferences: Record<string, string | number | boolean> | null;
}

interface SummaryRow {
  conversation_id: string;
  summary: string;
  updated_at: string;
}

export interface MemorySystemOptions {
  accessToken?: string;
  client?: SupabaseClient;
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

function rowToFact(row: MemoryRow): SISMConsentedFact {
  return {
    id: row.id,
    userId: row.user_id,
    key: row.key,
    value: row.value,
    source: "explicit",
    consentAt: row.consent_at,
    confirmedAt: row.confirmed_at ?? undefined,
    createdAt: row.created_at,
    expiresAt: row.expires_at ?? undefined,
  };
}

function unavailable(): SISMMemorySnapshot {
  return {
    preferences: {},
    summaries: [],
    consentedFacts: [],
    degraded: "memory_unavailable",
  };
}

export function createMemorySystem(options: MemorySystemOptions = {}): MemorySystem {
  const client =
    options.client ?? (options.accessToken ? createUserSupabaseClient(options.accessToken) : null);

  return {
    async recall({ userId, query, maxItems }): Promise<SISMMemorySnapshot> {
      if (!userId || !client) return unavailable();

      const [factsResult, preferencesResult, summariesResult] = await Promise.all([
        client
          .from("sism_memory_facts")
          .select("id,user_id,key,value,source,consent_at,confirmed_at,created_at,expires_at")
          .eq("user_id", userId)
          .order("created_at", { ascending: true })
          .limit(50),
        client
          .from("sism_memory_preferences")
          .select("preferences")
          .eq("user_id", userId)
          .maybeSingle(),
        client
          .from("sism_conversation_summaries")
          .select("conversation_id,summary,updated_at")
          .eq("user_id", userId)
          .order("updated_at", { ascending: false })
          .limit(3),
      ]);

      if (factsResult.error || preferencesResult.error || summariesResult.error) {
        console.warn(
          "[sism] memory recall degraded:",
          factsResult.error?.message ||
            preferencesResult.error?.message ||
            summariesResult.error?.message
        );
        return unavailable();
      }

      const now = Date.now();
      const facts = ((factsResult.data ?? []) as MemoryRow[])
        .map(rowToFact)
        .filter((fact) => !fact.expiresAt || Date.parse(fact.expiresAt) > now);
      const selected = relevantFacts(facts, query).slice(0, maxItems);
      const preferences = ((preferencesResult.data as PreferenceRow | null)?.preferences ?? {}) as Record<
        string,
        string | number | boolean
      >;
      const summaries = ((summariesResult.data ?? []) as SummaryRow[]).map((row) => ({
        conversationId: row.conversation_id,
        summary: row.summary,
        updatedAt: row.updated_at,
      }));

      return {
        preferences,
        summaries,
        consentedFacts: selected,
        degraded: facts.length === 0 ? "memory_unavailable" : undefined,
      };
    },

    async remember({ userId, fact }): Promise<SISMConsentedFact> {
      const full: SISMConsentedFact = {
        ...fact,
        id: newId(),
        userId,
        createdAt: new Date().toISOString(),
      };
      if (!client) throw new Error("Memory persistence is unavailable without an authenticated session.");

      const { error } = await client.from("sism_memory_facts").insert({
        id: full.id,
        user_id: userId,
        key: full.key,
        value: full.value,
        source: full.source,
        consent_at: full.consentAt,
        confirmed_at: full.confirmedAt ?? null,
        created_at: full.createdAt,
        expires_at: full.expiresAt ?? null,
      });
      if (error) throw new Error(`Could not persist memory fact: ${error.message}`);
      return full;
    },

    async forget({ userId, factId }): Promise<void> {
      if (!client) throw new Error("Memory persistence is unavailable without an authenticated session.");
      const { error } = await client
        .from("sism_memory_facts")
        .delete()
        .eq("user_id", userId)
        .eq("id", factId);
      if (error) throw new Error(`Could not delete memory fact: ${error.message}`);
    },
  };
}

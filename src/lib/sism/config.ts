/**
 * SISM default budgets. Values only — contracts live in src/types/sism.ts.
 * Per-user caps are deliberately generous for the public test week; step 4
 * adds the Gateway/cache/enforcement layer that uses them.
 */

import type { SISMConfig } from "@/types/sism";

export const DEFAULT_SISM_CONFIG: SISMConfig = {
  // Enough working memory for several full exchanges. Kept below the legacy
  // route's budget so the additional "RECENT CONVERSATION" system block cannot
  // push a Medium answer over the provider's per-minute token ceiling.
  historyCharBudget: { low: 3_000, medium: 8_000, high: 12_000 },
  casualHistoryCharBudget: 1_200,
  documentCharBudget: { low: 6_000, medium: 16_000, high: 24_000 },
  outputTokens: { low: 768, medium: 4_096, high: 8_192 },
  casualOutputCap: 850,
  maxEvidenceItems: 6,
  maxEvidenceChars: 3_000,
  maxMemoryItems: 3,
  maxLlmCallsPerTurn: 1,
  searchCacheTtlMs: 10 * 60 * 1000,
  excerptCacheTtlMs: 60 * 1000,
  perUserRequestsPerDay: 100,
  perUserTokensPerDay: 40_000,
};

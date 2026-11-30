/**
 * SISM per-user fair-use limiter.
 *
 * In-process for step 4: correct for a single server instance. A distributed
 * deployment should replace this with a shared store (Supabase/Redis) behind
 * the same SISMRateLimiter contract.
 */

import type { SISMRateLimiter, SISMConfig } from "@/types/sism";

interface Usage {
  day: string;
  requests: number;
  tokens: number;
}

const usage = new Map<string, Usage>();

function dayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function resetAt(): number {
  const tomorrow = new Date();
  tomorrow.setUTCHours(24, 0, 0, 0);
  return tomorrow.getTime();
}

export function createRateLimiter(config: SISMConfig): SISMRateLimiter {
  return {
    consume(userId, estimatedTokens) {
      const day = dayKey();
      const key = `${userId}:${day}`;
      const entry = usage.get(key) || { day, requests: 0, tokens: 0 };

      if (
        entry.requests >= config.perUserRequestsPerDay ||
        entry.tokens + estimatedTokens > config.perUserTokensPerDay
      ) {
        return {
          allowed: false,
          reason: "You've reached today's free study quota. It resets at midnight UTC — try again tomorrow.",
          resetsAt: resetAt(),
        };
      }

      entry.requests += 1;
      entry.tokens += estimatedTokens;
      usage.set(key, entry);
      return { allowed: true };
    },
  };
}

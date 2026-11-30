/**
 * SISM · Validator / Guardrails
 *
 * Deterministic strip-and-continue. No second LLM call. If a citation, chart
 * or resource block is invalid, remove just that piece and keep the answer.
 */

import { parseChartSpec } from "@/lib/ai/chart-parser";
import type { SISMViolation, ValidatorSystem } from "@/types/sism";

export function createValidatorSystem(): ValidatorSystem {
  return {
    validate(envelope, context) {
      void context;
      const violations: SISMViolation[] = [];
      const sourceCount = envelope.sources?.length ?? 0;
      let body = envelope.body;

      body = body.replace(/\[(\d+)\]/g, (marker, rawNumber: string) => {
        const number = Number(rawNumber);
        if (number >= 1 && number <= sourceCount) return marker;
        violations.push({
          kind: "citation",
          detail: `Removed unsupported citation ${marker}`,
          removed: [marker],
        });
        return "";
      });

      body = body.replace(/```chart\s*([\s\S]*?)\s*```/g, (block, payload: string) => {
        if (parseChartSpec(payload)) return block;
        violations.push({
          kind: "chart",
          detail: "Removed an invalid chart block",
          removed: [block],
        });
        return "";
      });

      body = body.replace(/```resource\s*([\s\S]*?)\s*```/g, (block, payload: string) => {
        try {
          JSON.parse(payload);
          return block;
        } catch {
          violations.push({
            kind: "resource",
            detail: "Removed an invalid resource block",
            removed: [block],
          });
          return "";
        }
      });

      const cleanBody = body.trim()
        ? body.trim()
        : "I couldn't format that answer cleanly. Please try again.";

      return {
        ok: violations.length === 0,
        violations,
        ...(violations.length
          ? { sanitized: { ...envelope, body: cleanBody } }
          : {}),
      };
    },
  };
}

/**
 * SISM · System 4 — Knowledge System
 *
 * Unifies local keyword RAG (existing subject-context.ts payloads) and optional
 * external research (existing external-search.ts) into one Evidence contract.
 * Keyword retrieval stays — pgvector remains deferred.
 */

import type { KnowledgeSystem, SISMEvidence, SISMEvidenceBundle } from "@/types/sism";
import type { QueryAnalysis } from "@/types/research";
import { researchExternal } from "../ai/external-search.ts";

function hashKey(value: string): string {
  let hash = 5381;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 33) ^ value.charCodeAt(index);
  }
  return (hash >>> 0).toString(36);
}

function copyBundle(bundle: SISMEvidenceBundle): SISMEvidenceBundle {
  return {
    evidence: bundle.evidence.map((item) => ({ ...item })),
    sources: bundle.sources.map((item) => ({ ...item })),
    degraded: bundle.degraded,
  };
}

export function createKnowledgeSystem(): KnowledgeSystem {
  return {
    async retrieve({
      analysis,
      subjectContext,
      allowWeb,
      effort,
      evidenceBudget,
      cache,
    }) {
      const evidence: SISMEvidence[] = [];
      const files = subjectContext?.files ?? [];
      const perFile = files.length ? Math.max(240, Math.floor(evidenceBudget / files.length)) : 0;

      files.forEach((file, index) => {
        const content = file.content?.trim();
        if (!content) return;
        const sourceId = `local-${index + 1}`;
        evidence.push({
          id: sourceId,
          kind: "local",
          title: file.name,
          text: content.slice(0, perFile),
          sourceId,
          page: 1,
          score: 1,
        });
      });

      const bundle: SISMEvidenceBundle = { evidence, sources: [] };

      if (!allowWeb || analysis.requestKind !== "research") return bundle;

      const cacheKey = hashKey(`${analysis.resolvedQuestion}|${subjectContext?.subjectId || ""}`);
      if (cache?.has(cacheKey)) return copyBundle(cache.get(cacheKey)!);

      try {
        const analysisForSearch: QueryAnalysis = {
          intent: analysis.intent,
          keyphrases: analysis.keyphrases,
          language: analysis.language,
          tone: analysis.tone,
          isFollowUp: analysis.isFollowUp,
          resolvedQuestion: analysis.resolvedQuestion,
          queries: analysis.queries,
        };
        const result = await researchExternal({
          question: analysis.resolvedQuestion,
          subjectTitle: subjectContext?.subjectTitle || "",
          subjectId: subjectContext?.subjectId || "general",
          effort,
          analysis: analysisForSearch,
        });

        bundle.sources = result.sources;
        bundle.evidence.push(
          ...result.sources.map((source) => ({
            id: `web-${source.id}`,
            kind: "web" as const,
            title: source.title,
            text: source.snippet,
            sourceId: `web-${source.id}`,
            url: source.url,
            score: source.score,
            publishedDate: source.publishedDate,
          }))
        );
        cache?.set(cacheKey, copyBundle(bundle));
      } catch (error) {
        bundle.degraded = "search_unavailable";
        console.warn("[sism] knowledge search unavailable:", error instanceof Error ? error.message : error);
      }

      return bundle;
    },
  };
}

import type { ExternalSource } from "@/types/research";

const CITATION_MARKER_PATTERN = /^\[(\d+)\]$/;

/**
 * Maps a rendered citation marker (e.g. `[2]`) to the retrieved source it
 * refers to, using the same 1-based ordering the LLM numbered its citations
 * against. Unknown markers or out-of-range indices resolve to `undefined`.
 */
export function resolveCitationSource(
  sources: ExternalSource[] | null | undefined,
  marker: string
): ExternalSource | undefined {
  const match = CITATION_MARKER_PATTERN.exec(marker.trim());
  if (!match) return undefined;
  const index = Number(match[1]) - 1;
  if (!sources || index < 0 || index >= sources.length) return undefined;
  return sources[index];
}

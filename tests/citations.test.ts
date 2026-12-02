import test from "node:test";
import assert from "node:assert/strict";
import { resolveCitationSource } from "../src/lib/ai/citations.ts";
import type { ExternalSource } from "../src/types/research.ts";

function makeSource(id: number, title: string): ExternalSource {
  return {
    id,
    title,
    url: `https://example.org/source-${id}`,
    domain: "example.org",
    snippet: "A snippet for the source.",
    favicon: "",
    score: 0.8,
    authorityTier: 1,
  };
}

test("citation marker resolves to the source at the same 1-based position", () => {
  const sources = [makeSource(11, "NASA"), makeSource(12, "ISRO")];
  assert.equal(resolveCitationSource(sources, "[1]")?.title, "NASA");
  assert.equal(resolveCitationSource(sources, "[2]")?.title, "ISRO");
});

test("citation mapping handles out-of-range markers", () => {
  const sources = [makeSource(11, "NASA")];
  assert.equal(resolveCitationSource(sources, "[0]"), undefined);
  assert.equal(resolveCitationSource(sources, "[2]"), undefined);
  assert.equal(resolveCitationSource([], "[1]"), undefined);
  assert.equal(resolveCitationSource(undefined, "[1]"), undefined);
});

test("citation mapping ignores non-numeric markers", () => {
  assert.equal(resolveCitationSource([makeSource(1, "NASA")], "NASA"), undefined);
  assert.equal(resolveCitationSource([makeSource(1, "NASA")], "[abc]"), undefined);
});

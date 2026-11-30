import test from "node:test";
import assert from "node:assert/strict";
import {
  ensureStudyNoteResource,
  extractResourcesFromResponse,
} from "../src/lib/ai/resource-parser.ts";

test("extracts a self-contained note with topics and reading time", () => {
  const raw = `Here is your note.\n\n\`\`\`resource\n{"type":"note","title":"Cell Transport","description":"A complete revision note","topics":["Osmosis","Active transport"],"level":"Beginner","content":"## Key idea\\nMovement across membranes.\\n\\n## Example\\nRoot hair cells."}\n\`\`\``;
  const { cleanText, resources } = extractResourcesFromResponse(raw, "sub-1", "conv-1");
  assert.equal(cleanText, "Here is your note.");
  assert.equal(resources.length, 1);
  assert.equal(resources[0].title, "Cell Transport");
  assert.deepEqual(resources[0].topics, ["Osmosis", "Active transport"]);
  assert.equal(resources[0].level, "Beginner");
  assert.match(resources[0].content, /## Key idea/);
  assert.ok((resources[0].readMinutes ?? 0) >= 1);

  const doubled = `Text.\n\n\`\`\`resource\n${JSON.stringify({
    type: "note",
    title: "Doubled",
    description: "Double escaped",
    content: "## Key idea\\\\nFirst line.\\\\n\\\\n## Example\\\\nSecond line.",
  })}\n\`\`\``;
  const parsed = extractResourcesFromResponse(doubled, "sub-1", "conv-1").resources[0];
  assert.match(parsed.content, /^## Key idea\nFirst line\./);
});

test("falls back to answer text for older resource blocks", () => {
  const raw = `Answer text.\n\n\`\`\`resource\n{"type":"summary","title":"Old note","description":"Legacy"}\n\`\`\``;
  const { resources } = extractResourcesFromResponse(raw, "sub-1", "conv-1");
  assert.equal(resources[0].content, "Answer text.");
  assert.equal(resources[0].topics, undefined);
});

const longAnswer =
  "## Photosynthesis\nPlants turn sunlight into chemical energy using chlorophyll.\n\n## Key idea\nLight energy is captured in the chloroplasts and stored as glucose.\n\n## Example\nA leaf exposed to sunlight produces oxygen as a by-product.\n\n## Quick summary\nLight + water + carbon dioxide → glucose + oxygen.";
const baseOptions = { effort: "medium" as const, compact: false, message: "Explain photosynthesis" };

test("guarantees a study note for a substantive medium/high answer", () => {
  const resources = ensureStudyNoteResource(longAnswer, [], "sub-1", "conv-1", baseOptions);
  assert.equal(resources.length, 1);
  assert.equal(resources[0].type, "note");
  assert.equal(resources[0].title, "Photosynthesis");
  assert.deepEqual(resources[0].topics, ["Key idea", "Example", "Quick summary"]);
  assert.equal(resources[0].content, longAnswer);
  assert.ok((resources[0].readMinutes ?? 0) >= 1);

  const high = ensureStudyNoteResource(longAnswer, [], "sub-1", "conv-1", { ...baseOptions, effort: "high" });
  assert.equal(high.length, 1);
});

test("does not add a note for low effort, conversation, short answers, or existing resources", () => {
  assert.equal(ensureStudyNoteResource(longAnswer, [], "s", "c", { ...baseOptions, effort: "low" }).length, 0);
  assert.equal(ensureStudyNoteResource(longAnswer, [], "s", "c", { ...baseOptions, compact: true }).length, 0);
  assert.equal(ensureStudyNoteResource("Too short.", [], "s", "c", baseOptions).length, 0);

  const existing = extractResourcesFromResponse(
    'Answer.\n\n```resource\n{"type":"quiz","title":"Quiz","content":"Q?"}\n```',
    "s", "c"
  ).resources;
  assert.equal(ensureStudyNoteResource(longAnswer, existing, "s", "c", baseOptions).length, 1);
  assert.equal(ensureStudyNoteResource(longAnswer, existing, "s", "c", baseOptions)[0].type, "quiz");
});

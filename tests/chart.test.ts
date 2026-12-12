import test from "node:test";
import assert from "node:assert/strict";
import {
  hasPendingChartBlock,
  parseChartSpec,
  parseChartSpecs,
  sanitizeChartsInResponse,
  stripChartBlocks,
} from "../src/lib/ai/chart-parser.ts";

const chartBlock = (payload: unknown) => "```chart\n" + JSON.stringify(payload) + "\n```";

test("parses a valid chart block and ignores unsafe ones", () => {
  const text = `Here is the trend.\n\n${chartBlock({
    type: "line",
    title: "Score trend",
    dataSource: "user",
    data: [{ label: "Week 1", value: 62 }, { label: "Week 2", value: 78 }],
    series: [{ key: "value", name: "Score" }],
  })}\n\nThe score improved.`;
  const specs = parseChartSpecs(text);
  assert.equal(specs.length, 1);
  assert.equal(specs[0].type, "line");
  assert.equal(specs[0].data.length, 2);
  assert.equal(specs[0].dataSource, "user");
  assert.equal(stripChartBlocks(text), "Here is the trend.\n\nThe score improved.");
});

test("rejects malformed specs without throwing", () => {
  assert.equal(parseChartSpec("not json"), null);
  // Type aliases are normalised instead of rejected.
  assert.equal(parseChartSpec(JSON.stringify({ type: "donut", title: "x", data: [{ label: "a", value: 1 }] }))?.type, "pie");
  assert.equal(parseChartSpec(JSON.stringify({ type: "bar", title: "x", data: [{ label: "a" }] })), null);
  assert.equal(parseChartSpec(JSON.stringify({ type: "bar", title: "x", data: [] })), null);
});

test("detects streaming placeholders and strips partial blocks", () => {
  assert.equal(hasPendingChartBlock("Text\n```chart\n{\"type\":\"line\""), true);
  assert.equal(hasPendingChartBlock("Text\n```chart\n{...}\n```\nDone"), false);
  assert.equal(stripChartBlocks("Text\n```chart\n{\"type\":\"line\""), "Text");
});

test("downgrades claimed personal charts to illustrative when no real data was supplied", () => {
  const text = `No data here.\n\n${chartBlock({
    type: "bar",
    title: "My scores",
    dataSource: "user",
    data: [{ label: "Test", value: 99 }],
  })}\n\n${chartBlock({
    type: "bar",
    title: "Illustrative",
    dataSource: "illustrative",
    data: [{ label: "A", value: 10 }],
  })}`;

  const stripped = sanitizeChartsInResponse(text, false);
  // The chart is kept but relabelled illustrative — never presented as the
  // student's own data, and never silently deleted either.
  const strippedSpecs = parseChartSpecs(stripped);
  assert.equal(strippedSpecs.length, 2);
  assert.equal(strippedSpecs[0].dataSource, "illustrative");
  assert.match(stripped, /Illustrative/);

  const kept = sanitizeChartsInResponse(text, true);
  assert.equal(parseChartSpecs(kept).length, 2);
});

test("tolerates near-JSON chart specs models actually emit", () => {
  const spec = parseChartSpec('```chart\n{"type":"Bar","title":"Rainfall","data":[{"category":"Jan","value":"62",},{"category":"Feb","value":70,}],}\n```');
  assert.ok(spec);
  assert.equal(spec?.type, "bar");
  assert.equal(spec?.data[0].label, "Jan");
  assert.equal(spec?.data[0].value, 62);
});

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
  assert.equal(parseChartSpec(JSON.stringify({ type: "donut", title: "x", data: [{ value: 1 }] })), null);
  assert.equal(parseChartSpec(JSON.stringify({ type: "bar", title: "x", data: [{ label: "a" }] })), null);
  assert.equal(parseChartSpec(JSON.stringify({ type: "bar", title: "x", data: [] })), null);
});

test("detects streaming placeholders and strips partial blocks", () => {
  assert.equal(hasPendingChartBlock("Text\n```chart\n{\"type\":\"line\""), true);
  assert.equal(hasPendingChartBlock("Text\n```chart\n{...}\n```\nDone"), false);
  assert.equal(stripChartBlocks("Text\n```chart\n{\"type\":\"line\""), "Text");
});

test("removes claimed personal charts when no real data was supplied", () => {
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
  assert.equal(parseChartSpecs(stripped).length, 1);
  assert.match(stripped, /Illustrative/);
  assert.doesNotMatch(stripped, /My scores/);

  const kept = sanitizeChartsInResponse(text, true);
  assert.equal(parseChartSpecs(kept).length, 2);
});

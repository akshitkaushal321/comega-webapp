import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeResponseForDisplay } from "../src/lib/ai/display-sanitizer.ts";

test("strips verification/epistemic labels from response text", () => {
  const input = "[Verified Fact] NASA launched a mission [1]. [Unverified] A claim [Estimate] more text [Strategic Judgment].";
  const output = sanitizeResponseForDisplay(input);
  assert.equal(output, "NASA launched a mission [1]. A claim more text.");
});

test("strips bare URLs but keeps readable markdown link labels", () => {
  const input = "See https://example.org/very/long/path?x=1 and [NASA](https://nasa.gov/mission) for details.";
  const output = sanitizeResponseForDisplay(input);
  assert.equal(output, "See and NASA for details.");
});

test("preserves numbered citation markers", () => {
  const input = "Solar capacity grew [1] while GPUs rose [2].";
  assert.equal(sanitizeResponseForDisplay(input), input);
});

test("handles empty and whitespace-only content", () => {
  assert.equal(sanitizeResponseForDisplay(""), "");
  assert.equal(sanitizeResponseForDisplay("   \n  "), "");
});

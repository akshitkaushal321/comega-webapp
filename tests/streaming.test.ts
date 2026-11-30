import test from "node:test";
import assert from "node:assert/strict";
import { takeCompleteWord } from "../src/lib/streaming/word-queue.ts";

test("holds back a half-written word until its whitespace arrives", () => {
  assert.equal(takeCompleteWord("photo"), null);
  assert.equal(takeCompleteWord("  "), null);
});

test("releases a whole word with its trailing whitespace", () => {
  assert.deepEqual(takeCompleteWord("Hello world"), { word: "Hello ", rest: "world" });
});

test("keeps newlines and indentation attached to the preceding word", () => {
  assert.deepEqual(takeCompleteWord("done.\n\nNext"), { word: "done.\n\n", rest: "Next" });
  assert.deepEqual(takeCompleteWord("  - item"), { word: "  - ", rest: "item" });
});

test("waits for a word to finish before releasing leading blank lines", () => {
  assert.equal(takeCompleteWord("\n\n"), null);
  assert.equal(takeCompleteWord("\n\nHeading"), null);
  assert.deepEqual(takeCompleteWord("\n\nHeading "), { word: "\n\nHeading ", rest: "" });
});

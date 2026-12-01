import test from "node:test";
import assert from "node:assert/strict";
import { toPlainTextForClipboard } from "../src/lib/tutor/export-text.ts";

test("converts markdown headings, bold, links, and bullets to clean plain text", () => {
  const input = [
    "## Overview",
    "",
    "**Comega** helps you study faster with [Docs](https://example.com).",
    "* First item with `inlineCode`",
    "> Quoted note",
  ].join("\n");

  const result = toPlainTextForClipboard(input);
  assert.equal(
    result,
    [
      "Overview",
      "",
      "Comega helps you study faster with Docs (https://example.com).",
      "- First item with inlineCode",
      "Quoted note",
    ].join("\n")
  );
});

test("preserves code block indentation verbatim while removing fence markers", () => {
  const input = [
    "Here is the code:",
    "```python",
    "def greet(name):",
    "    if name:",
    "        print(f'Hi {name}')",
    "```",
  ].join("\n");

  const result = toPlainTextForClipboard(input);
  assert.equal(
    result,
    [
      "Here is the code:",
      "def greet(name):",
      "    if name:",
      "        print(f'Hi {name}')",
    ].join("\n")
  );
});

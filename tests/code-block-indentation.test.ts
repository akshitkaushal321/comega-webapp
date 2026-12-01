import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { resolveLanguage, splitTokensByLine, tokenize } from "../src/lib/highlight.ts";
import { createValidatorSystem } from "../src/lib/sism/validator.ts";

function reconstructLines(code: string, lang: string): string[] {
  const resolved = resolveLanguage(lang, code);
  const tokens = tokenize(code, resolved);
  const tokenLines = splitTokensByLine(tokens);
  return tokenLines.map((line) => line.map((tok) => tok.text).join(""));
}

test("preserves deeply nested C indentation including switch cases and tabs", () => {
  const cCode = [
    "#include <stdio.h>",
    "",
    "int main(void) {",
    "    for (int i = 0; i < 3; i++) {",
    "        switch (i) {",
    "            case 0:",
    "                printf(\"zero\\n\");",
    "                break;",
    "            default:",
    "                if (i > 1) {",
    "\t\t\t\t\tprintf(\"gt1\\n\");",
    "                }",
    "        }",
    "    }",
    "    return 0;",
    "}",
  ].join("\n");

  const rendered = reconstructLines(cCode, "c");
  assert.deepEqual(rendered, cCode.split("\n"));
});

test("preserves nested Python indentation and empty lines", () => {
  const pyCode = [
    "def matrix_search(grid, target):",
    "    for row_idx, row in enumerate(grid):",
    "        for col_idx, val in enumerate(row):",
    "            if val == target:",
    "                return (row_idx, col_idx)",
    "",
    "    return None",
  ].join("\n");

  const rendered = reconstructLines(pyCode, "python");
  assert.deepEqual(rendered, pyCode.split("\n"));
});

test("preserves nested JavaScript async/try/catch/arrow indentation", () => {
  const jsCode = [
    "async function loadItems(ids) {",
    "  try {",
    "    return await Promise.all(",
    "      ids.map(async (id) => {",
    "        if (!id) {",
    "          throw new Error('Missing id');",
    "        }",
    "        return { id, ok: true };",
    "      })",
    "    );",
    "  } catch (err) {",
    "    console.error(err);",
    "    return [];",
    "  }",
    "}",
  ].join("\n");

  const rendered = reconstructLines(jsCode, "javascript");
  assert.deepEqual(rendered, jsCode.split("\n"));
});

test("preserves nested SQL CTE and subquery indentation", () => {
  const sqlCode = [
    "WITH ranked_scores AS (",
    "    SELECT",
    "        user_id,",
    "        score,",
    "        ROW_NUMBER() OVER (",
    "            PARTITION BY subject_id",
    "            ORDER BY score DESC",
    "        ) AS rn",
    "    FROM quiz_attempts",
    "    WHERE completed_at IS NOT NULL",
    ")",
    "SELECT user_id, score",
    "FROM ranked_scores",
    "WHERE rn <= 3;",
  ].join("\n");

  const rendered = reconstructLines(sqlCode, "sql");
  assert.deepEqual(rendered, sqlCode.split("\n"));
});

test("CSS does not apply white-space: nowrap to fenced code block <code> elements", () => {
  const css = fs.readFileSync(
    path.join(process.cwd(), "src", "app", "app-globals.css"),
    "utf8"
  );

  // Ensure the old colliding selector is gone
  assert.equal(css.includes(':where(.cm-code-block,'), false);

  // Ensure .cm-code-block pre, code, and .cm-code-line enforce white-space: pre
  assert.match(css, /\.cm-code-block pre,\s*\.cm-code-block pre code,\s*\.cm-code-line\s*\{[\s\S]*?white-space:\s*pre;/);
});

test("validator preserves array/list indexes like parts[0], parts[1], arr[2] in fenced and inline code", () => {
  const validator = createValidatorSystem();
  const body = [
    "Use `arr[2]` and `parts[0]` carefully.",
    "",
    "```python",
    "x = float(parts[0])",
    "y = float(parts[1])",
    "z = arr[2]",
    "```",
    "",
    "This prose citation [9] is unsupported.",
  ].join("\n");

  const result = validator.validate(
    { body, sources: [], finishReason: "stop" },
    {
      messages: [],
      subjectExcerpt: "",
      studentSnapshot: "",
      references: [],
      charBudgetUsed: 0,
      traceReason: "relevant_history",
    }
  );

  const out = result.sanitized?.body ?? body;
  assert.ok(out.includes("`arr[2]`"));
  assert.ok(out.includes("`parts[0]`"));
  assert.ok(out.includes("float(parts[0])"));
  assert.ok(out.includes("float(parts[1])"));
  assert.ok(out.includes("z = arr[2]"));
  assert.equal(out.includes("[9]"), false);
});

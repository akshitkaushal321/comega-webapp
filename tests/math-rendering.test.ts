import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { looksLikeMath, splitDisplayMathSegments, tokenizeInline } from "../src/lib/ai/math-format.ts";

describe("math & inline tokenizer", () => {
  test("parses \\(...\\) containing parentheses, brackets, and nested functions", () => {
    const tokens = tokenizeInline("Let \\(I(a) = \\int_0^1 \\frac{\\ln(1+ax)}{1+x^2}\\,dx\\) and \\(x^2+y^2\\).");
    assert.deepEqual(
      tokens.filter((t) => t.type === "math").map((t) => t.tex),
      ["I(a) = \\int_0^1 \\frac{\\ln(1+ax)}{1+x^2}\\,dx", "x^2+y^2"]
    );
  });

  test("parses $...$ with asterisks, single variables, and protects currency", () => {
    const tokens = tokenizeInline("Price is $5 and $10; let $a * b = c$, $I$, and $f(x)$.");
    assert.deepEqual(
      tokens.filter((t) => t.type === "math").map((t) => t.tex),
      ["a * b = c", "I", "f(x)"]
    );
    assert.equal(looksLikeMath("5 and "), false);
    assert.equal(looksLikeMath("100"), false);
  });

  test("preserves math inside bold and italic spans via recursive tokenization", () => {
    const tokens = tokenizeInline("**Result: \\(x^2 + y^2\\)** and *note $a > -1$*");
    assert.equal(tokens[0]?.type, "bold");
    assert.equal(tokens[2]?.type, "italic");
    if (tokens[0]?.type === "bold") {
      const inner = tokenizeInline(tokens[0].value);
      assert.equal(inner.some((t) => t.type === "math" && t.tex === "x^2 + y^2"), true);
    }
    if (tokens[2]?.type === "italic") {
      const inner = tokenizeInline(tokens[2].value);
      assert.equal(inner.some((t) => t.type === "math" && t.tex === "a > -1"), true);
    }
  });

  test("protects snake_case identifiers and incomplete streaming math from emphasis", () => {
    const snake = tokenizeInline("Use `my_code` and snake_case_var here.");
    assert.equal(snake.some((t) => t.type === "italic"), false);

    const streaming = tokenizeInline("Step 1: \\(\\frac{a_1 * b_2}");
    assert.equal(streaming.some((t) => t.type === "italic"), false);
  });

  test("splits inline \\[...\\] and $$...$$ display math segments", () => {
    const segs = splitDisplayMathSegments("Given \\[ \\frac{a}{b} \\] and $$\\int_0^1 f(x)\\,dx$$.");
    assert.deepEqual(
      segs.filter((s) => s.type === "display-math").map((s) => s.tex),
      ["\\frac{a}{b}", "\\int_0^1 f(x)\\,dx"]
    );
  });
});

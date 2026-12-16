/**
 * Lightweight TeX heuristics shared by the renderer and tests.
 *
 * Pure module: no imports.
 */

/**
 * Guards against currency and other dollar pairs being typeset as maths:
 * "$5 and $10" must stay text. A pair only counts as a formula when it carries
 * an actual TeX signal (command, superscript, subscript, relation, group, or a
 * number glued to a variable).
 */
export function looksLikeMath(tex: string): boolean {
  const trimmed = tex.trim();
  if (!trimmed) return false;
  // Reject obvious currency / plain number prose like "$5 and $10" or "$100"
  if (/^\d+(?:[.,]\d+)?(?:\s+[a-zA-Z]{2,}|\s*$)/.test(trimmed)) return false;
  // Standard TeX signals: commands, super/subscripts, relations, braces, glued alphanumerics
  if (/\\[a-zA-Z]+|\^|_|=|\{|\}|[<>]|\d[a-zA-Z]|[a-zA-Z]\d/.test(trimmed)) return true;
  // Single variable ($x$, $I$, $a$), prime notation ($f'(x)$), function calls ($f(x)$), or arithmetic ($x + y$)
  if (/^[a-zA-Z]'*$/.test(trimmed)) return true;
  if (/[a-zA-Z]'*\([^)]*\)/.test(trimmed)) return true;
  if (/[a-zA-Z]\s*[+\-*/]\s*[a-zA-Z0-9(]/.test(trimmed)) return true;
  return false;
}

export type DisplayMathSegment =
  | { type: "text"; value: string }
  | { type: "display-math"; tex: string };

export type InlineToken =
  | { type: "text"; value: string }
  | { type: "code"; value: string }
  | { type: "math"; tex: string }
  | { type: "image"; alt: string; url: string }
  | { type: "link"; label: string; url: string }
  | { type: "citation"; marker: string; num: number }
  | { type: "bolditalic"; value: string }
  | { type: "bold"; value: string }
  | { type: "italic"; value: string }
  | { type: "strike"; value: string };

function isEscapedAt(text: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === "\\"; i--) backslashes++;
  return backslashes % 2 === 1;
}

function findClosingBackticks(text: string, start: number): { end: number; tickLen: number } | null {
  let tickLen = 0;
  while (start + tickLen < text.length && text[start + tickLen] === "`") tickLen++;
  if (tickLen === 0) return null;
  let i = start + tickLen;
  while (i < text.length) {
    if (text[i] === "`") {
      let run = 0;
      while (i + run < text.length && text[i + run] === "`") run++;
      if (run === tickLen) return { end: i, tickLen };
      i += run;
    } else {
      i++;
    }
  }
  return null;
}

/**
 * Splits a single line into plain text and inline display-math (`$$...$$` or `\[...\]`)
 * segments, ignoring backtick code spans and escaped delimiters.
 */
export function splitDisplayMathSegments(line: string): DisplayMathSegment[] {
  const segments: DisplayMathSegment[] = [];
  let textStart = 0;
  let i = 0;

  const pushText = (end: number) => {
    if (end > textStart) {
      segments.push({ type: "text", value: line.slice(textStart, end) });
    }
  };

  while (i < line.length) {
    if (line[i] === "`") {
      const closed = findClosingBackticks(line, i);
      if (closed) {
        i = closed.end + closed.tickLen;
        continue;
      }
      i++;
      continue;
    }

    if (line[i] === "$" && line[i + 1] === "$" && !isEscapedAt(line, i)) {
      let close = i + 2;
      let found = -1;
      while (close < line.length - 1) {
        if (line[close] === "$" && line[close + 1] === "$" && !isEscapedAt(line, close)) {
          found = close;
          break;
        }
        close++;
      }
      if (found !== -1) {
        const inner = line.slice(i + 2, found).trim();
        if (inner) {
          pushText(i);
          segments.push({ type: "display-math", tex: inner });
          i = found + 2;
          textStart = i;
          continue;
        }
      }
      i += 2;
      continue;
    }

    if (line[i] === "\\" && line[i + 1] === "[" && !isEscapedAt(line, i)) {
      let close = i + 2;
      let found = -1;
      while (close < line.length - 1) {
        if (line[close] === "\\" && line[close + 1] === "]" && !isEscapedAt(line, close)) {
          found = close;
          break;
        }
        close++;
      }
      if (found !== -1) {
        const inner = line.slice(i + 2, found).trim();
        if (inner) {
          pushText(i);
          segments.push({ type: "display-math", tex: inner });
          i = found + 2;
          textStart = i;
          continue;
        }
      }
      i += 2;
      continue;
    }

    i++;
  }

  pushText(line.length);
  return segments;
}

function findMatchingDelim(
  text: string,
  start: number,
  delim: string,
  requireNoEdgeSpace = false
): number {
  let i = start;
  while (i <= text.length - delim.length) {
    if (text[i] === "`") {
      const closed = findClosingBackticks(text, i);
      if (closed) {
        i = closed.end + closed.tickLen;
        continue;
      }
    }
    if (text[i] === "\\" && text[i + 1] === "(" && !isEscapedAt(text, i)) {
      let end = i + 2;
      while (end < text.length - 1) {
        if (text[end] === "\\" && text[end + 1] === ")" && !isEscapedAt(text, end)) {
          end += 2;
          break;
        }
        end++;
      }
      i = end;
      continue;
    }
    if (text.startsWith(delim, i) && !isEscapedAt(text, i)) {
      if (requireNoEdgeSpace && i > start && /\s/.test(text[i - 1])) {
        i++;
        continue;
      }
      if (delim.length === 1 && text[i + 1] === delim) {
        // Skip `**` when looking for single `*`, or `__` when looking for `_`.
        i += 2;
        continue;
      }
      return i;
    }
    i++;
  }
  return -1;
}

/**
 * Deterministic inline tokenizer that protects math (`\(...\)`, `$...$`) and
 * inline code (`` `...` ``) before Markdown emphasis, links, and citations.
 */
export function tokenizeInline(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let textBuf = "";

  const flushText = () => {
    if (textBuf) {
      tokens.push({ type: "text", value: textBuf });
      textBuf = "";
    }
  };

  let i = 0;
  while (i < text.length) {
    const ch = text[i];

    // 1. Inline LaTeX \( ... \) or \[ ... \] inside list items / table cells
    if (ch === "\\" && (text[i + 1] === "(" || text[i + 1] === "[")) {
      const closeChar = text[i + 1] === "(" ? ")" : "]";
      let end = i + 2;
      let found = -1;
      while (end < text.length - 1) {
        if (text[end] === "\\" && text[end + 1] === closeChar && !isEscapedAt(text, end)) {
          found = end;
          break;
        }
        end++;
      }
      if (found !== -1) {
        flushText();
        tokens.push({ type: "math", tex: text.slice(i + 2, found) });
        i = found + 2;
        continue;
      }
      // Unclosed \( or \[ (e.g. during streaming): keep as plain text so inner * or _ is not italicized.
      textBuf += text.slice(i);
      break;
    }

    // 2. Escaped punctuation outside math/code
    if (ch === "\\" && i + 1 < text.length && /[$*_`~\\[\]()]/.test(text[i + 1])) {
      textBuf += text[i + 1];
      i += 2;
      continue;
    }

    // 3. Inline code `...`
    if (ch === "`") {
      const closed = findClosingBackticks(text, i);
      if (closed) {
        flushText();
        const rawCode = text.slice(i + closed.tickLen, closed.end);
        tokens.push({
          type: "code",
          value: closed.tickLen > 1 && rawCode.startsWith(" ") && rawCode.endsWith(" ") && rawCode.length > 2
            ? rawCode.slice(1, -1)
            : rawCode,
        });
        i = closed.end + closed.tickLen;
        continue;
      }
    }

    // 4. Inline math $$...$$ (inside list items/table cells) or $...$
    if (ch === "$" && text[i + 1] === "$") {
      let end = i + 2;
      let found = -1;
      while (end < text.length - 1) {
        if (text[end] === "$" && text[end + 1] === "$" && !isEscapedAt(text, end)) {
          found = end;
          break;
        }
        end++;
      }
      if (found !== -1) {
        const inner = text.slice(i + 2, found).trim();
        if (inner) {
          flushText();
          tokens.push({ type: "math", tex: inner });
          i = found + 2;
          continue;
        }
      }
      textBuf += "$$";
      i += 2;
      continue;
    }
    if (ch === "$" && text[i + 1] !== "$") {
      let end = i + 1;
      let found = -1;
      while (end < text.length) {
        if (text[end] === "$" && text[end + 1] !== "$" && !isEscapedAt(text, end)) {
          found = end;
          break;
        }
        if (text[end] === "$" && text[end + 1] === "$") {
          end += 2;
          continue;
        }
        end++;
      }
      if (found !== -1) {
        const inner = text.slice(i + 1, found);
        if (inner && looksLikeMath(inner)) {
          flushText();
          tokens.push({ type: "math", tex: inner });
          i = found + 1;
          continue;
        }
      } else if (looksLikeMath(text.slice(i + 1))) {
        // Unclosed $... during streaming: keep as plain text so * or _ inside isn't mangled.
        textBuf += text.slice(i);
        break;
      }
      textBuf += ch;
      i++;
      continue;
    }

    // 5. Image ![alt](https?://...) or Link [label](https?://...)
    if ((ch === "!" && text[i + 1] === "[") || ch === "[") {
      const isImage = ch === "!";
      const bracketStart = isImage ? i + 1 : i;
      const closeBracket = text.indexOf("]", bracketStart + 1);
      if (closeBracket !== -1 && text[closeBracket + 1] === "(") {
        const urlStart = closeBracket + 2;
        if (/^https?:\/\//i.test(text.slice(urlStart))) {
          let depth = 1;
          let p = urlStart;
          while (p < text.length && depth > 0 && !/\s/.test(text[p])) {
            if (text[p] === "(") depth++;
            else if (text[p] === ")") depth--;
            if (depth > 0) p++;
          }
          if (depth === 0 && text[p] === ")") {
            const label = text.slice(bracketStart + 1, closeBracket);
            const url = text.slice(urlStart, p);
            flushText();
            if (isImage) tokens.push({ type: "image", alt: label, url });
            else tokens.push({ type: "link", label, url });
            i = p + 1;
            continue;
          }
        }
      }
      // 6. Citation [123]
      if (!isImage) {
        const citeMatch = text.slice(i).match(/^\[(\d+)\]/);
        if (citeMatch) {
          flushText();
          tokens.push({ type: "citation", marker: citeMatch[0], num: Number(citeMatch[1]) });
          i += citeMatch[0].length;
          continue;
        }
      }
    }

    // 7. Strikethrough ~~...~~
    if (ch === "~" && text[i + 1] === "~") {
      const end = findMatchingDelim(text, i + 2, "~~");
      if (end !== -1 && end > i + 2) {
        flushText();
        tokens.push({ type: "strike", value: text.slice(i + 2, end) });
        i = end + 2;
        continue;
      }
    }

    // 8. Bold+Italic ***...***
    if (ch === "*" && text.startsWith("***", i)) {
      const end = findMatchingDelim(text, i + 3, "***");
      if (end !== -1 && end > i + 3) {
        flushText();
        tokens.push({ type: "bolditalic", value: text.slice(i + 3, end) });
        i = end + 3;
        continue;
      }
    }

    // 9. Bold **...** or __...__
    if ((ch === "*" && text[i + 1] === "*") || (ch === "_" && text[i + 1] === "_")) {
      const delim = ch + ch;
      if (i + 2 < text.length && !/\s/.test(text[i + 2])) {
        const end = findMatchingDelim(text, i + 2, delim, true);
        if (end !== -1 && end > i + 2) {
          flushText();
          tokens.push({ type: "bold", value: text.slice(i + 2, end) });
          i = end + 2;
          continue;
        }
      }
    }

    // 10. Italic *...* or _..._
    if (ch === "*" && text[i + 1] !== "*") {
      if (i + 1 < text.length && !/\s/.test(text[i + 1])) {
        const end = findMatchingDelim(text, i + 1, "*", true);
        if (end !== -1 && end > i + 1) {
          flushText();
          tokens.push({ type: "italic", value: text.slice(i + 1, end) });
          i = end + 1;
          continue;
        }
      }
    }
    if (ch === "_" && text[i + 1] !== "_") {
      const prevIsWord = i > 0 && /[a-zA-Z0-9]/.test(text[i - 1]);
      if (!prevIsWord && i + 1 < text.length && !/\s/.test(text[i + 1])) {
        const end = findMatchingDelim(text, i + 1, "_", true);
        const nextIsWord = end !== -1 && end + 1 < text.length && /[a-zA-Z0-9]/.test(text[end + 1]);
        if (end !== -1 && end > i + 1 && !nextIsWord) {
          flushText();
          tokens.push({ type: "italic", value: text.slice(i + 1, end) });
          i = end + 1;
          continue;
        }
      }
    }

    textBuf += ch;
    i++;
  }

  flushText();
  return tokens;
}

/** Common LaTeX commands → unicode, used where KaTeX is unavailable. */
export function texToPlain(tex: string): string {
  let text = tex
    .replace(/\\(?:dfrac|tfrac|frac)\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, "($1)/($2)")
    .replace(/\\sqrt\s*\{([^{}]+)\}/g, "\u221a($1)")
    .replace(/\\(?:left|right|displaystyle|text|mathrm|mathbf)\b/g, "")
    .replace(/\^\{([^{}]+)\}/g, "^($1)")
    .replace(/_\{([^{}]+)\}/g, "_($1)");

  const symbols: Array<[RegExp, string]> = [
    [/\\times\b/g, "\u00d7"],
    [/\\cdot\b/g, "\u00b7"],
    [/\\div\b/g, "\u00f7"],
    [/\\pm\b/g, "\u00b1"],
    [/\\leq?\b/g, "\u2264"],
    [/\\geq?\b/g, "\u2265"],
    [/\\neq?\b/g, "\u2260"],
    [/\\approx\b/g, "\u2248"],
    [/\\(?:rightarrow|to)\b/g, "\u2192"],
    [/\\infty\b/g, "\u221e"],
    [/\\sum\b/g, "\u03a3"],
    [/\\int\b/g, "\u222b"],
    [/\\pi\b/g, "\u03c0"],
    [/\\theta\b/g, "\u03b8"],
    [/\\alpha\b/g, "\u03b1"],
    [/\\beta\b/g, "\u03b2"],
    [/\\gamma\b/g, "\u03b3"],
    [/\\delta\b/g, "\u03b4"],
    [/\\lambda\b/g, "\u03bb"],
    [/\\mu\b/g, "\u03bc"],
    [/\\Delta\b/g, "\u0394"],
  ];
  for (const [pattern, replacement] of symbols) text = text.replace(pattern, replacement);

  return text
    .replace(/\\[a-zA-Z]+/g, "")
    .replace(/[{}]/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

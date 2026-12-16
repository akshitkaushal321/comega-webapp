/**
 * Markdown → printable document blocks.
 *
 * Used by the study-note PDF export. Deliberately narrow: only the Markdown the
 * tutor actually emits (headings, bullets, numbered steps, tables, code, maths,
 * quotes) is understood, so a malformed note degrades into plain paragraphs
 * instead of throwing.
 *
 * Pure module: no dependencies, unit-testable.
 */

export type DocBlock =
  | { kind: "heading"; level: number; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "bullets"; items: string[] }
  | { kind: "numbers"; items: string[] }
  | { kind: "code"; text: string }
  | { kind: "math"; text: string }
  | { kind: "table"; header: string[]; rows: string[][] }
  | { kind: "rule" };

const TABLE_DIVIDER = /^\s*\|?[\s:|-]+\|[\s:|-]*$/;

/** Removes inline Markdown markers, keeping the words. */
export function stripInline(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[(\d{1,2})\]/g, "") // citation markers
    .replace(/\*\*\*([^*]+)\*\*\*/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => stripInline(cell));
}

/** Converts note Markdown into document blocks for pagination. */
export function markdownToBlocks(markdown: string): DocBlock[] {
  const lines = (markdown ?? "").replace(/\r\n/g, "\n").split("\n");
  const blocks: DocBlock[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let listKind: "bullets" | "numbers" | null = null;
  let table: string[][] = [];
  let code: string[] | null = null;
  let codeFence = "";
  let math: string[] | null = null;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    const text = stripInline(paragraph.join(" "));
    if (text) blocks.push({ kind: "paragraph", text });
    paragraph = [];
  };
  const flushList = () => {
    if (!list.length || !listKind) return;
    const items = list.map((item) => stripInline(item)).filter(Boolean);
    if (items.length) blocks.push({ kind: listKind, items });
    list = [];
    listKind = null;
  };
  const flushTable = () => {
    if (!table.length) return;
    const [header, ...rows] = table;
    const body = rows.filter((row) => !row.every((cell) => /^\s*:?-{2,}:?\s*$/.test(cell)));
    blocks.push({ kind: "table", header, rows: body });
    table = [];
  };
  const flushAll = () => {
    flushParagraph();
    flushList();
    flushTable();
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, "");

    // ── fenced code / chart / mermaid ────────────────────────────────────
    const fence = line.match(/^\s*```\s*([\w+-]*)\s*$/);
    if (fence) {
      if (code) {
        const language = codeFence.toLowerCase();
        const source = code.join("\n").trim();
        if (source) {
          // Chart/mermaid JSON is not printable prose; keep a short marker so
          // the PDF reader knows a figure belongs there.
          if (language === "chart" || language === "json") {
            const title = (() => {
              try {
                const parsed = JSON.parse(source) as { title?: unknown };
                return typeof parsed.title === "string" ? parsed.title : undefined;
              } catch {
                return undefined;
              }
            })();
            blocks.push({ kind: "paragraph", text: title ? `[Chart: ${title}]` : "[Chart]" });
          } else if (language === "mermaid") {
            blocks.push({ kind: "paragraph", text: "[Diagram — see the Comega answer for the visual]" });
          } else {
            blocks.push({ kind: "code", text: source });
          }
        }
        code = null;
        codeFence = "";
      } else {
        flushAll();
        code = [];
        codeFence = fence[1] || "";
      }
      continue;
    }
    if (code) {
      code.push(rawLine);
      continue;
    }

    // ── display math ─────────────────────────────────────────────────────
    if (line.trim() === "$$") {
      if (math) {
        const source = math.join(" ").trim();
        if (source) blocks.push({ kind: "math", text: source });
        math = null;
      } else {
        flushAll();
        math = [];
      }
      continue;
    }
    if (math) {
      math.push(line.trim());
      continue;
    }
    const inlineMath = line.trim().match(/^\$\$(.+)\$\$$/);
    if (inlineMath) {
      flushAll();
      const source = inlineMath[1].trim();
      if (source) blocks.push({ kind: "math", text: source });
      continue;
    }

    // ── table rows ───────────────────────────────────────────────────────
    if (line.trim().includes("|") && (table.length > 0 || /^\s*\|.*\|\s*$/.test(line) || TABLE_DIVIDER.test(line))) {
      if (TABLE_DIVIDER.test(line)) {
        table.push(splitRow(line));
        continue;
      }
      if (table.length || /^\s*\|.*\|\s*$/.test(line)) {
        flushParagraph();
        flushList();
        table.push(splitRow(line));
        continue;
      }
    }
    flushTable();

    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }

    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flushAll();
      blocks.push({ kind: "rule" });
      continue;
    }

    const heading = line.match(/^\s*(#{1,6})\s+(.+)$/);
    if (heading) {
      flushAll();
      const text = stripInline(heading[2].replace(/^#+\s*/, "").replace(/\s*#+\s*$/, ""));
      if (text) blocks.push({ kind: "heading", level: Math.min(heading[1].length, 4), text });
      continue;
    }

    const quote = line.match(/^>\s?(.*)$/);
    if (quote) {
      flushList();
      paragraph.push(quote[1]);
      continue;
    }

    const bullet = line.match(/^\s*[-*+•]\s+(.+)$/);
    if (bullet) {
      flushParagraph();
      if (listKind && listKind !== "bullets") flushList();
      listKind = "bullets";
      list.push(bullet[1]);
      continue;
    }

    const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (numbered) {
      flushParagraph();
      if (listKind && listKind !== "numbers") flushList();
      listKind = "numbers";
      list.push(numbered[1]);
      continue;
    }

    flushList();
    paragraph.push(line.trim());
  }

  if (code) {
    const source = code.join("\n").trim();
    if (source) blocks.push({ kind: "code", text: source });
  }
  if (math) {
    const source = math.join(" ").trim();
    if (source) blocks.push({ kind: "math", text: source });
  }
  flushAll();
  return blocks;
}

/**
 * Maps characters the PDF's standard fonts cannot encode (WinAnsi) onto safe
 * equivalents, so the exported file never shows mojibake.
 */
export function toPrintable(text: string): string {
  const map: Record<string, string> = {
    "\u2018": "'",
    "\u2019": "'",
    "\u201c": '"',
    "\u201d": '"',
    "\u2013": "-",
    "\u2014": "-",
    "\u2212": "-",
    "\u2026": "...",
    "\u2022": "-",
    "\u00a0": " ",
    "\u2192": "->",
    "\u2190": "<-",
    "\u2191": "^",
    "\u2193": "v",
    "\u2264": "<=",
    "\u2265": ">=",
    "\u2260": "!=",
    "\u2248": "~=",
    "\u00d7": "x",
    "\u00f7": "/",
    "\u221e": "infinity",
    "\u03b1": "alpha",
    "\u03b2": "beta",
    "\u03b3": "gamma",
    "\u03b4": "delta",
    "\u03b8": "theta",
    "\u03bb": "lambda",
    "\u03bc": "mu",
    "\u03c0": "pi",
    "\u03c3": "sigma",
    "\u03c9": "omega",
    "\u0394": "delta",
    "\u03a3": "sum",
    "\u222b": "integral",
    "\u00b2": "^2",
    "\u00b3": "^3",
    "\u00b0": " deg",
    "\u2080": "0",
    "\u2081": "1",
    "\u2082": "2",
    "\u2083": "3",
    "\u2084": "4",
    "\u2070": "^0",
    "\u00b9": "^1",
  };
  let output = "";
  for (const char of text.replace(/\r\n/g, "\n")) {
    if (char === "\n") {
      output += "\n";
      continue;
    }
    const mapped = map[char];
    if (mapped !== undefined) output += mapped;
    else if (char.charCodeAt(0) <= 0xff) output += char;
    else output += "?";
  }
  return output;
}

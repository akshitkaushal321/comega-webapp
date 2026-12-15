"use client";

import { cloneElement, isValidElement, memo, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Check, Copy, Globe2, ExternalLink, Play } from "lucide-react";
import type { ExternalSource } from "@/types/research";
import { parseChartSpec } from "@/lib/ai/chart-parser";
import { resolveCitationSource } from "@/lib/ai/citations";
import { languageLabel, resolveLanguage, splitTokensByLine, tokenize, TOKEN_COLORS } from "@/lib/highlight";
import { normalizeRunnerLanguage } from "@/lib/code-runner/languages";
import { ChartErrorBoundary, ChartPending, ChartUnavailable, ChatChart } from "./chat-chart";

interface MarkdownRendererProps {
  content: string;
  isStreaming?: boolean;
  sources?: ExternalSource[];
  /** Normal chat replies: compact plain text instead of study-style formatting. */
  compact?: boolean;
  /** Supplied by the AI Tutor only: opens this code block in the Code Runner. */
  onOpenRunner?: (code: string, language: string) => void;
}

interface CodeBlockProps {
  language: string;
  code: string;
  /** When true the block is still being streamed in — only the header is shown. */
  isOpen?: boolean;
  onOpenRunner?: (code: string, language: string) => void;
}

// Threshold: show line numbers only when the block has enough lines to benefit.
const LINE_NUMBER_THRESHOLD = 6;

function CodeBlock({ language, code, isOpen = false, onOpenRunner }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const resolved = useMemo(() => resolveLanguage(language, code), [language, code]);
  const runnerLang = useMemo(
    () => normalizeRunnerLanguage(language) ?? normalizeRunnerLanguage(resolved),
    [language, resolved]
  );
  const tokens = useMemo(() => tokenize(code, resolved), [code, resolved]);
  const label = languageLabel(resolved);

  // Split the raw source into lines so we can render gutter line numbers.
  const lines = useMemo(() => code.split("\n"), [code]);
  const showLineNumbers = lines.length >= LINE_NUMBER_THRESHOLD;
  // Width of the gutter column, padded for the widest line number.
  const gutterWidth = showLineNumbers ? String(lines.length).length * 9 + 20 : 0;

  const tokenLines = useMemo(
    () => (showLineNumbers ? splitTokensByLine(tokens) : []),
    [tokens, showLineNumbers]
  );

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Copy is a convenience; keep the code selectable if clipboard access is blocked.
    }
  };

  return (
    <div className="cm-code-block my-4 w-full max-w-full overflow-hidden rounded-xl border border-white/10 bg-[#151317]">
      {/* ── Header: language label + copy button ───────────────────────── */}
      <div className="flex h-9 items-center justify-between gap-3 border-b border-white/[0.07] bg-[#111113] px-3.5">
        <span className="font-mono text-[11px] font-normal tracking-widest uppercase text-[#71717A] select-none">
          {label}
        </span>
        <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={copyCode}
          title={copied ? "Copied!" : "Copy code"}
          aria-label={copied ? "Code copied to clipboard" : "Copy code to clipboard"}
          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-normal transition-all duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20 select-none
            ${copied
              ? "bg-[#7FD1C8]/10 text-[#7FD1C8]"
              : "text-[#71717A] hover:bg-white/[0.07] hover:text-[#D4D4D8] active:scale-[0.96]"
            }`}
        >
          <span className="relative h-3.5 w-3.5 shrink-0">
            <Check
              className={`absolute inset-0 h-3.5 w-3.5 transition-all duration-200 ${copied ? "opacity-100 scale-100" : "opacity-0 scale-50"}`}
              strokeWidth={2.5}
            />
            <Copy
              className={`absolute inset-0 h-3.5 w-3.5 transition-all duration-200 ${copied ? "opacity-0 scale-50" : "opacity-100 scale-100"}`}
              strokeWidth={1.8}
            />
          </span>
          <span>{copied ? "Copied!" : "Copy"}</span>
        </button>
        {onOpenRunner && !isOpen && runnerLang && (
          <button
            type="button"
            onClick={() => onOpenRunner(code, runnerLang)}
            title="Open in Code Runner"
            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.12] bg-white/[0.06] px-2.5 py-1 text-[11px] font-normal text-[#E4E4E7] transition-colors hover:bg-white/[0.12] hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/25 active:scale-[0.96]"
          >
            <Play size={11} strokeWidth={2.2} fill="currentColor" />
            <span>Open in Runner</span>
          </button>
        )}
        </div>
      </div>

      {/* ── Streaming skeleton: only the header while fence is still open ── */}
      {isOpen ? (
        <div className="flex items-center gap-2 px-4 py-3 text-[12px] text-[#52525B]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#52525B] animate-pulse" />
          <span className="h-1.5 w-24 rounded-full bg-[#52525B]/60 animate-pulse" style={{ animationDelay: "120ms" }} />
          <span className="h-1.5 w-16 rounded-full bg-[#52525B]/40 animate-pulse" style={{ animationDelay: "240ms" }} />
        </div>
      ) : showLineNumbers ? (
        /* ── With line numbers: gutter + code side by side ─────────────── */
        <div className="cm-code-scroll overflow-x-auto">
          <div className="flex min-w-max" style={{ fontFamily: "var(--font-mono, 'JetBrains Mono', 'Fira Code', 'Cascadia Code', Consolas, 'Courier New', monospace)" }}>
            {/* Gutter */}
            <div
              aria-hidden="true"
              className="select-none shrink-0 border-r border-white/[0.05] bg-white/[0.015] py-4 text-right"
              style={{ width: gutterWidth, paddingRight: 12, paddingLeft: 12 }}
            >
              {lines.map((_, idx) => (
                <div key={idx} className="text-[12px] leading-[1.7] text-[#3F3F46]">{idx + 1}</div>
              ))}
            </div>
            {/* Code — each line is a display:block span, NOT a div.
                 Divs inside <pre> break white-space:pre; spans preserve it. */}
            <pre className="flex-1 overflow-visible py-4 pl-4 pr-6 text-[13px] leading-[1.7] text-[#D6D6DB] [tab-size:4] whitespace-pre">
              <code className="font-mono whitespace-pre">
                {tokenLines.map((lineTokens, lineIdx) => (
                  <span key={lineIdx} className="cm-code-line" style={{ display: "block" }}>
                    {lineTokens.length === 0
                      ? "\u200B" // zero-width space keeps the line height for empty lines
                      : lineTokens.map((tok, ti) =>
                          tok.type === "plain" ? (
                            tok.text
                          ) : (
                            <span
                              key={ti}
                              style={{ color: TOKEN_COLORS[tok.type as keyof typeof TOKEN_COLORS] }}
                              className={tok.type === "comment" ? "italic" : undefined}
                            >
                              {tok.text}
                            </span>
                          )
                        )}
                  </span>
                ))}
              </code>
            </pre>
          </div>
        </div>
      ) : (
        /* ── Short blocks: simple scrollable pre, no gutter ─────────────── */
        <pre
          className="cm-code-scroll overflow-x-auto px-4 py-4 text-[13px] leading-[1.7] text-[#D6D6DB] [tab-size:4] whitespace-pre"
          style={{ scrollbarWidth: "thin", fontFamily: "var(--font-mono, 'JetBrains Mono', 'Fira Code', 'Cascadia Code', Consolas, 'Courier New', monospace)" }}
        >
          <code className="block w-max min-w-full font-mono whitespace-pre">
            {tokens.map((token, index) =>
              token.type === "plain" ? (
                token.text
              ) : (
                <span
                  key={index}
                  style={{ color: TOKEN_COLORS[token.type] }}
                  className={token.type === "comment" ? "italic" : undefined}
                >
                  {token.text}
                </span>
              ),
            )}
          </code>
        </pre>
      )}
    </div>
  );
}

function MermaidFlow({ source }: { source: string }) {
  const lines = source.split("\n").map((line) => line.trim()).filter(Boolean);
  const direction = /\bLR\b|\bRL\b/.test(lines[0] || "") ? "horizontal" : "vertical";
  const nodeLabels = new Map<string, string>();
  const edges: Array<{ from: string; to: string; label?: string }> = [];

  for (const line of lines.slice(1)) {
    const edge = line.match(/([\w-]+)\s*-->(?:\|([^|]+)\|)?\s*([\w-]+)/);
    if (edge) edges.push({ from: edge[1], to: edge[3], label: edge[2]?.trim() });
    for (const match of line.matchAll(/([\w-]+)\s*(?:\[([^\]]+)\]|\(([^)]+)\)|\{([^}]+)\})/g)) {
      nodeLabels.set(match[1], match[2] || match[3] || match[4]);
    }
  }
  if (edges.length === 0) return <pre className="my-3 overflow-x-auto rounded-lg bg-[#181818] p-4 text-[12px] text-[#D4D4D8]">{source}</pre>;
  for (const edge of edges) {
    if (!nodeLabels.has(edge.from)) nodeLabels.set(edge.from, edge.from);
    if (!nodeLabels.has(edge.to)) nodeLabels.set(edge.to, edge.to);
  }

  return (
    <div role="img" aria-label="Inline flowchart" className={`my-4 flex ${direction === "horizontal" ? "flex-row flex-wrap items-center" : "flex-col items-start"} gap-2 overflow-x-auto py-1`}>
      {edges.map((edge, index) => (
        <div key={`${edge.from}-${edge.to}-${index}`} className={`flex ${direction === "horizontal" ? "flex-row" : "flex-col"} items-center gap-2`}>
          {index === 0 && <div className="rounded-lg border border-white/15 bg-zinc-800/70 px-3 py-2 text-sm text-[#D4D4D8]">{nodeLabels.get(edge.from)}</div>}
          <div className={`flex ${direction === "horizontal" ? "flex-row" : "flex-col"} items-center gap-1 text-[#A1A1AA]`} aria-hidden="true">
            {edge.label && <span className="text-[11px]">{edge.label}</span>}
            <span>{direction === "horizontal" ? "→" : "↓"}</span>
          </div>
          <div className="rounded-lg border border-white/15 bg-zinc-800/70 px-3 py-2 text-sm text-[#D4D4D8]">{nodeLabels.get(edge.to)}</div>
        </div>
      ))}
    </div>
  );
}

function renderChartBlock(source: string, key: string): React.ReactNode {
  const spec = parseChartSpec(source);
  if (!spec) return <ChartUnavailable key={key} />;
  return (
    <ChartErrorBoundary key={key}>
      <ChatChart spec={spec} />
    </ChartErrorBoundary>
  );
}

export const MarkdownRenderer = memo(function MarkdownRenderer({ content, isStreaming = false, sources = [], compact = false, onOpenRunner }: MarkdownRendererProps) {
  const elements = useMemo(() => {
    const inline = (text: string) => renderInline(text, sources, isStreaming);
    const lines = content.replace(/\r\n/g, "\n").split("\n");
    const result: React.ReactNode[] = [];
    let tableRows: string[][] = [];
    let codeLines: string[] = [];
    let inCode = false;
    let codeLanguage = "";
    let inMath = false;
    let mathLines: string[] = [];

    const flushTable = (key: number) => {
      if (!tableRows.length) return;
      const [header, ...rows] = tableRows;
      result.push(
        <div key={`table-${key}`} className="my-5 overflow-x-auto rounded-[12px] border border-white/10 bg-white/[0.02]">
          <table className="w-full min-w-[440px] border-collapse text-left text-[14px] sm:text-[15px]">
            <thead className="border-b border-white/[0.09] bg-white/[0.04]">
              <tr>{header.map((cell, index) => (
                <th key={index} className="whitespace-nowrap px-3 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-white sm:px-3.5 sm:text-[13px]">
                  {inline(cell.trim())}
                </th>
              ))}</tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {rows.filter((row) => !row.every((cell) => /^\s*:?-{3,}:?\s*$/.test(cell))).map((row, rowIndex) => (
                <tr key={rowIndex} className="align-top transition-colors hover:bg-white/[0.035]">
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex} className={`break-words px-3 py-2.5 leading-[1.7] sm:px-3.5 ${cellIndex === 0 ? "font-medium text-white" : "font-light"}`}>
                      {inline(cell.trim())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      tableRows = [];
    };

    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const fence = line.match(/^\s*```\s*([\w+-]*)\s*$/);
      if (fence) {
        if (inCode) {
          const source = codeLines.join("\n");
          const lowerLang = codeLanguage.toLowerCase();
          const isChartFence = lowerLang === "chart" || lowerLang === "comega-chart";
          const isJsonChart = lowerLang === "json" && parseChartSpec(source) !== null;
          result.push(isChartFence || isJsonChart
            ? renderChartBlock(source, `chart-${index}`)
            : lowerLang === "mermaid"
              ? <MermaidFlow key={`diagram-${index}`} source={source} />
              : <CodeBlock key={`code-${index}`} language={codeLanguage} code={source} onOpenRunner={onOpenRunner} />);
          codeLines = [];
          inCode = false;
          codeLanguage = "";
        } else {
          inCode = true;
          codeLanguage = fence[1] || "";
        }
        continue;
      }
      if (inCode) { codeLines.push(line); continue; }

      const displayMath = line.trim().match(/^\$\$([\s\S]+)\$\$$/);
      if (displayMath && line.trim().length > 4) {
        result.push(<div key={`math-${index}`} role="math" className="my-3 overflow-x-auto rounded-lg bg-zinc-900/60 px-4 py-3 font-mono text-[14px] text-white">{displayMath[1].trim()}</div>);
        continue;
      }
      if (line.trim() === "$$") {
        if (inMath) {
          result.push(<div key={`math-${index}`} role="math" className="my-3 overflow-x-auto rounded-lg bg-zinc-900/60 px-4 py-3 font-mono text-[14px] text-white">{mathLines.join(" ")}</div>);
          mathLines = [];
          inMath = false;
        } else inMath = true;
        continue;
      }
      if (inMath) { mathLines.push(line.trim()); continue; }

      const trimmedLine = line.trim();
      const nextLine = (lines[index + 1] ?? "").trim();
      const looksLikeSeparator = /^[\s|:.-]+$/.test(nextLine) && nextLine.includes("-") && nextLine.includes("|");
      const isTableRow =
        trimmedLine.includes("|") &&
        (tableRows.length > 0 || looksLikeSeparator || (trimmedLine.startsWith("|") && trimmedLine.endsWith("|") && trimmedLine.length > 1 && (trimmedLine.match(/\|/g)?.length ?? 0) >= 2 && looksLikeSeparator));
      if (isTableRow) {
        tableRows.push(trimmedLine.replace(/^\|/, "").replace(/\|$/, "").split("|"));
        continue;
      }
      if (tableRows.length) flushTable(index);
      if (!line.trim()) continue;

      if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
        result.push(<hr key={`hr-${index}`} className="my-5 border-white/[0.08]" />);
        continue;
      }

      const heading = line.match(/^\s*(#{1,4})\s+(.+)$/);
      if (heading) {
        const level = heading[1].length;
        const Tag = level === 1 ? "h2" : level === 2 ? "h3" : "h4";
        // Headings sit ~3px above body copy so the hierarchy is readable at a
        // glance while streaming (Android renders the same scale).
        const size = level === 1 ? "text-[22px]" : level === 2 ? "text-[20px]" : "text-[18px]";
        // Never show "#" markers in chat headings, even if the model emits
        // doubled/closed ATX markers or indents the heading.
        const headingText = heading[2].replace(/^#+\s*/, "").replace(/\s*#+\s*$/, "").trim();
        result.push(
          <Tag key={index} className={`mb-2 mt-7 font-semibold leading-[1.4] text-white first:mt-0 ${size}`}>
            {inline(headingText)}
          </Tag>
        );
        continue;
      }
      const quote = line.match(/^>\s?(.*)$/);
      if (quote) {
        result.push(<blockquote key={index} className="my-5 border-l-2 border-white/15 py-0.5 pl-4 font-light">{inline(quote[1])}</blockquote>);
        continue;
      }
      const bullet = line.match(/^\s*[-*•]\s+(.+)$/);
      if (bullet) {
        const items: string[] = [bullet[1]];
        let cursor = index + 1;
        while (cursor < lines.length) {
          if (!lines[cursor].trim()) {
            // Tolerate a blank line between items (common model output).
            let ahead = cursor + 1;
            while (ahead < lines.length && !lines[ahead].trim()) ahead++;
            if (ahead < lines.length && /^\s*[-*•]\s+.+$/.test(lines[ahead])) { cursor = ahead; continue; }
            break;
          }
          const next = lines[cursor].match(/^\s*[-*•]\s+(.+)$/);
          if (!next) break;
          items.push(next[1]);
          cursor += 1;
        }
        index = cursor - 1;
        result.push(
          <ul key={`ul-${index}`} className="my-3 list-disc pl-[22px] font-light marker:text-white/60">
            {items.map((item, itemIndex) => <li key={itemIndex} className="my-2 pl-1 leading-[1.7]">{inline(item)}</li>)}
          </ul>
        );
        continue;
      }
      const numbered = line.match(/^\s*(\d+)[.)]\s+(.+)$/);
      if (numbered) {
        const items: string[] = [numbered[2]];
        let cursor = index + 1;
        while (cursor < lines.length) {
          if (!lines[cursor].trim()) {
            let ahead = cursor + 1;
            while (ahead < lines.length && !lines[ahead].trim()) ahead++;
            if (ahead < lines.length && /^\s*\d+[.)]\s+.+$/.test(lines[ahead])) { cursor = ahead; continue; }
            break;
          }
          const next = lines[cursor].match(/^\s*(\d+)[.)]\s+(.+)$/);
          if (!next) break;
          items.push(next[2]);
          cursor += 1;
        }
        index = cursor - 1;
        result.push(
          <ol key={`ol-${index}`} className="my-3 list-decimal pl-[22px] font-light marker:text-white/60">
            {items.map((item, itemIndex) => <li key={itemIndex} className="my-2 pl-1 leading-[1.7]">{inline(item)}</li>)}
          </ol>
        );
        continue;
      }
      result.push(<p key={index} className="my-3 leading-[1.7] font-light first:mt-0">{inline(line.trim().replace(/^#+\s*/, ""))}</p>);
    }

    if (inCode) {
      const source = codeLines.join("\n");
      const lowerLang = codeLanguage.toLowerCase();
      if (lowerLang === "chart" || lowerLang === "comega-chart") {
        // Never render half-written chart JSON: show a calm pending state while
        // streaming, and leave truncated old messages as plain text.
        if (isStreaming) result.push(<ChartPending key="chart-pending" />);
      } else {
        result.push(lowerLang === "mermaid"
          ? <MermaidFlow key="diagram-open" source={source} />
          // During streaming the fence is still open: show a skeleton so the
          // block doesn't flicker as lines arrive one by one.
          : <CodeBlock key="code-open" language={codeLanguage} code={source} isOpen={isStreaming} onOpenRunner={onOpenRunner} />);
      }
    }
    if (inMath && mathLines.length) result.push(<div key="math-open" role="math" className="my-3 overflow-x-auto rounded-lg bg-zinc-900/60 px-4 py-3 font-mono text-[14px] text-white">{mathLines.join(" ")}</div>);
    if (tableRows.length) flushTable(lines.length);

    // Attach the blinking caret to the end of the last paragraph, so it sits
    // right after the newest word (Gemini/ChatGPT style) instead of dropping
    // onto a new line below the answer.
    if (isStreaming && content.trim()) {
      const caret = <span key="stream-caret" className="cm-stream-caret" aria-hidden="true" />;
      const last = result[result.length - 1];
      if (isValidElement(last) && last.type === "p") {
        const paragraph = last as ReactElement<{ children?: ReactNode }>;
        result[result.length - 1] = cloneElement(
          paragraph,
          {},
          paragraph.props.children,
          caret
        );
      } else {
        result.push(caret);
      }
    }

    return result;
  }, [content, sources, isStreaming, onOpenRunner]);

  return (
    <div
      className={`font-light ${compact ? "chat-compact" : ""}${isStreaming ? " response-streaming" : ""}`}
    >
      {elements}
    </div>
  );
});

/**
 * Splits a plain-text run into words wrapped in spans with index-based keys.
 * Because keys are stable, React reuses the spans already on screen, so only
 * newly arrived words run the fade-in animation.
 */
function renderWordSpans(text: string, keyPrefix: string): React.ReactNode[] {
  return text
    .split(/(\s+)/)
    .filter(Boolean)
    .map((piece, index) => (
      // Whitespace stays as its own keyed span so every child of the array has a
      // stable key; only words carry the fade-in class.
      <span key={`${keyPrefix}-${index}`} className={/^\s/.test(piece) ? undefined : "cm-stream-word"}>
        {piece}
      </span>
    ));
}

/**
 * Compact numbered citation badge. Clicking (or focusing) the badge opens a
 * minimal source preview — title and publisher — without ever exposing the
 * raw source URL.
 */
function CitationBadge({ source, marker, index, alignRight }: { source: ExternalSource; marker: string; index: number; alignRight?: boolean }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideInteraction = (event: MouseEvent | TouchEvent) => {
      const target = event.target;
      if (containerRef.current && target instanceof Node && containerRef.current.contains(target)) return;
      setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutsideInteraction);
    document.addEventListener("touchstart", closeOnOutsideInteraction);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideInteraction);
      document.removeEventListener("touchstart", closeOnOutsideInteraction);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  const publisher = source.domain || source.title;

  return (
    <span key={index} ref={containerRef} className="citation-ref group relative mx-0.5 inline-flex align-middle">
      <a
        href={source.url}
        target="_blank"
        rel="noopener noreferrer"
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        aria-label={`Source ${source.id}: ${source.title} (${publisher})`}
        className="citation-badge group inline-grid h-[17px] min-w-[17px] place-items-center rounded-[5px] border border-white/10 bg-white/[0.08] px-1 align-super font-[inherit] text-[11px] font-medium leading-[17px] text-white no-underline transition-colors hover:bg-white/[0.14] focus-visible:outline-2 focus-visible:outline-white/60 focus-visible:outline-offset-2"
      >
        {marker.replace(/^\[|\]$/g, "")}
      </a>
      {open && (
        <span
          className={`citation-popover pointer-events-auto absolute bottom-full left-1/2 z-30 mb-2 w-60 max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-[10px] border border-white/[0.12] bg-[#1c1c20] p-2.5 text-left opacity-100 shadow-2xl shadow-black/50${alignRight ? " align-right" : ""}`}
        >
          <span className="flex items-center gap-1.5">
            {source.favicon ? (
              <img
                src={source.favicon}
                alt=""
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0 rounded-[3px]"
                onError={(event) => { event.currentTarget.style.display = "none"; }}
              />
            ) : (
              <Globe2 className="h-3.5 w-3.5 shrink-0 text-[#8E8E9E]" aria-hidden="true" />
            )}
            <span className="truncate text-[11px] font-semibold text-[#E5E7EB]">{source.title}</span>
          </span>
          {publisher ? (
            <span className="mt-1 block truncate text-[10px] text-[#c9c9ce]">{publisher}</span>
          ) : null}
          {source.url ? (
            <a
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open source: ${source.title}`}
              onClick={(event) => event.stopPropagation()}
              className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-normal text-white transition-colors hover:text-white underline underline-offset-1"
            >
              <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
              <span>Open source</span>
            </a>
          ) : null}
        </span>
      )}
    </span>
  );
}

function renderInline(text: string, sources: ExternalSource[] = [], animateWords = false): React.ReactNode {
  // Order matters: triple emphasis before bold before italic. Math and code are
  // captured whole so symbols inside them are never treated as emphasis.
  const parts = text.split(
    /(\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|\*[^\s*](?:[^*\n]*[^\s*])?\*|\$[^$\n]+\$|`[^`\n]+`|~~[^~\n]+~~|\[\d+\]|!?\[[^\]\n]*\]\(https?:\/\/[^\s)]+\))/g
  );
  return parts.map((part, index) => {
    const link = part.match(/^(!?)\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)\)$/);
    if (link) {
      const [, bang, label, url] = link;
      if (bang === "!") {
        return <img key={index} src={url} alt={label} loading="lazy" className="my-2 max-h-[320px] w-auto max-w-full rounded-[12px] border border-white/10 object-contain" />;
      }
      return (
        <a key={index} href={url} target="_blank" rel="noopener noreferrer" className="text-white underline decoration-white/40 underline-offset-2 transition-colors hover:decoration-white">
          {label || url}
        </a>
      );
    }
    const citation = part.match(/^\[(\d+)\]$/);
    if (citation) {
      const source = resolveCitationSource(sources, part);
      if (source) {
        return (
          <CitationBadge
            key={index}
            source={source}
            marker={part}
            index={index}
            alignRight={Number(citation[1]) % 2 === 0}
          />
        );
      }
      return <span key={index} className="text-[10px] text-[#8E8E9E]">{part}</span>;
    }
    if (part.startsWith("***") && part.endsWith("***")) {
      const inner = part.slice(3, -3).trim();
      return (
        <strong key={index} className="font-normal italic text-white">
          {animateWords ? renderWordSpans(inner, `bi${index}`) : inner}
        </strong>
      );
    }
    if (part.startsWith("**") && part.endsWith("**")) {
      const inner = part.slice(2, -2).trim();
      return (
        <strong key={index} className="font-normal text-white">
          {animateWords ? renderWordSpans(inner, `b${index}`) : inner}
        </strong>
      );
    }
    if (part.startsWith("*") && part.endsWith("*")) {
      const inner = part.slice(1, -1).trim();
      return <em key={index} className="italic">{animateWords ? renderWordSpans(inner, `i${index}`) : inner}</em>;
    }
    if (part.startsWith("$") && part.endsWith("$")) return <code key={index} className="rounded-[5px] border border-white/[0.06] bg-white/[0.06] px-1.5 py-0.5 font-mono text-[0.85em] text-white">{part.slice(1, -1)}</code>;
    if (part.startsWith("`") && part.endsWith("`")) return <code key={index} className="rounded-[5px] border border-white/[0.06] bg-white/[0.06] px-1.5 py-0.5 font-mono text-[0.85em] text-white">{part.slice(1, -1)}</code>;
    if (part.startsWith("~~") && part.endsWith("~~")) return <del key={index}>{part.slice(2, -2)}</del>;
    return animateWords ? renderWordSpans(part, `w${index}`) : part;
  });
}

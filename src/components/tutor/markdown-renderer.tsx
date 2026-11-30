"use client";

import { cloneElement, isValidElement, memo, useMemo, useState, type ReactElement, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import type { ExternalSource } from "@/types/research";
import { parseChartSpec } from "@/lib/ai/chart-parser";
import { ChartErrorBoundary, ChartPending, ChartUnavailable, ChatChart } from "./chat-chart";

interface MarkdownRendererProps {
  content: string;
  isStreaming?: boolean;
  sources?: ExternalSource[];
  /** Normal chat replies: compact plain text instead of study-style formatting. */
  compact?: boolean;
}

const TOKEN_PATTERN = /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:const|let|var|function|return|if|else|for|while|class|import|from|export|async|await|def|print|public|static|void|int|String|true|false|null|None|self|new|throw|try|catch)\b|\b\d+(?:\.\d+)?\b)/g;

function highlightCode(code: string) {
  const parts = code.split(TOKEN_PATTERN);
  return parts.map((part, index) => {
    if (!part) return null;
    const isComment = /^(\/\/|#|\/\*)/.test(part);
    const isString = /^("|'|`)/.test(part);
    const isKeyword = /^(const|let|var|function|return|if|else|for|while|class|import|from|export|async|await|def|print|public|static|void|int|String|true|false|null|None|self|new|throw|try|catch)$/.test(part);
    const isNumber = /^\d/.test(part);
    const color = isComment ? "text-[#8B8B91]" : isString ? "text-[#D4D4D8]" : isKeyword ? "text-[#F0F0F2] font-semibold" : isNumber ? "text-[#C4C4CA]" : "";
    return color ? <span key={index} className={color}>{part}</span> : part;
  });
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Copy is a convenience; keep the code selectable if clipboard access is blocked.
    }
  };

  return (
    <div className="my-4 overflow-hidden rounded-xl border border-white/10 bg-[#181818]">
      <div className="flex h-9 items-center justify-between border-b border-white/[0.08] px-3 text-[11px] text-[#A1A1AA]">
        <span className="font-mono lowercase">{language || "code"}</span>
        <button type="button" onClick={copyCode} title="Copy code" aria-label="Copy code" className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 hover:bg-white/[0.07] hover:text-[#D4D4D8] transition-colors">
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-4 text-[13px] leading-[1.65] text-[#D4D4D8]"><code className="font-mono whitespace-pre">{highlightCode(code)}</code></pre>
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

export const MarkdownRenderer = memo(function MarkdownRenderer({ content, isStreaming = false, sources = [], compact = false }: MarkdownRendererProps) {
  const elements = useMemo(() => {
    const inline = (text: string) => renderInline(text, sources, isStreaming);
    const lines = content.split("\n");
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
        <div key={`table-${key}`} className="my-5 overflow-x-auto rounded-[12px] border border-white/[0.08] bg-white/[0.015]">
          <table className="w-full min-w-[440px] border-collapse text-left text-[14px] sm:text-[15px]">
            <thead className="border-b border-white/[0.09] bg-white/[0.04]">
              <tr>{header.map((cell, index) => (
                <th key={index} className="whitespace-nowrap px-3 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-[#A1A1AA] sm:px-3.5 sm:text-[13px]">
                  {inline(cell.trim())}
                </th>
              ))}</tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {rows.filter((row) => !row.every((cell) => /^\s*:?-{3,}:?\s*$/.test(cell))).map((row, rowIndex) => (
                <tr key={rowIndex} className="align-top transition-colors hover:bg-white/[0.035]">
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex} className={`break-words px-3 py-2.5 leading-relaxed text-[#D4D4D8] sm:px-3.5 ${cellIndex === 0 ? "font-medium text-[#E5E7EB]" : ""}`}>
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
          result.push(lowerLang === "chart"
            ? renderChartBlock(source, `chart-${index}`)
            : lowerLang === "mermaid"
              ? <MermaidFlow key={`diagram-${index}`} source={source} />
              : <CodeBlock key={`code-${index}`} language={codeLanguage} code={source} />);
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

      if (line.trim() === "$$") {
        if (inMath) {
          result.push(<div key={`math-${index}`} role="math" className="my-3 overflow-x-auto rounded-lg bg-zinc-900/60 px-4 py-3 font-mono text-[14px] text-[#D4D4D8]">{mathLines.join(" ")}</div>);
          mathLines = [];
          inMath = false;
        } else inMath = true;
        continue;
      }
      if (inMath) { mathLines.push(line.trim()); continue; }

      if (line.trim().startsWith("|") && line.trim().endsWith("|")) {
        tableRows.push(line.trim().slice(1, -1).split("|"));
        continue;
      }
      if (tableRows.length) flushTable(index);
      if (!line.trim()) continue;

      if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
        result.push(<hr key={`hr-${index}`} className="my-5 border-white/[0.08]" />);
        continue;
      }

      const heading = line.match(/^(#{1,4})\s+(.+)$/);
      if (heading) {
        const level = heading[1].length;
        const Tag = level === 1 ? "h2" : level === 2 ? "h3" : "h4";
        const size = compact
          ? "text-[15px] sm:text-[16px]"
          : level === 1
            ? "text-[22px] sm:text-[27px]"
            : level === 2
              ? "text-[21px] sm:text-[26px]"
              : "text-[18px] sm:text-[22px]";
        result.push(
          <Tag key={index} className={`mb-2 mt-6 font-semibold leading-snug text-[#F4F4F5] first:mt-0 ${size}`}>
            {inline(heading[2])}
          </Tag>
        );
        continue;
      }
      const quote = line.match(/^>\s?(.*)$/);
      if (quote) {
        result.push(<blockquote key={index} className="my-3 border-l-2 border-white/15 pl-3 text-[#A1A1AA]">{inline(quote[1])}</blockquote>);
        continue;
      }
      const bullet = line.match(/^\s*[-*•]\s+(.+)$/);
      if (bullet) {
        const items: string[] = [bullet[1]];
        while (index + 1 < lines.length) {
          const next = lines[index + 1].match(/^\s*[-*•]\s+(.+)$/);
          if (!next) break;
          items.push(next[1]);
          index += 1;
        }
        result.push(
          <ul key={`ul-${index}`} className="my-2.5 list-disc space-y-1 pl-5 text-[#D4D4D8] marker:text-[#8B8B92]">
            {items.map((item, itemIndex) => <li key={itemIndex} className="leading-[1.85]">{inline(item)}</li>)}
          </ul>
        );
        continue;
      }
      const numbered = line.match(/^\s*(\d+)[.)]\s+(.+)$/);
      if (numbered) {
        const items: string[] = [numbered[2]];
        while (index + 1 < lines.length) {
          const next = lines[index + 1].match(/^\s*(\d+)[.)]\s+(.+)$/);
          if (!next) break;
          items.push(next[2]);
          index += 1;
        }
        result.push(
          <ol key={`ol-${index}`} className="my-2.5 list-decimal space-y-1 pl-5 text-[#D4D4D8] marker:text-[#8B8B92]">
            {items.map((item, itemIndex) => <li key={itemIndex} className="leading-[1.85]">{inline(item)}</li>)}
          </ol>
        );
        continue;
      }
      result.push(<p key={index} className="my-3 leading-[1.95] text-[#D4D4D8] first:mt-0">{inline(line)}</p>);
    }

    if (inCode) {
      const source = codeLines.join("\n");
      const lowerLang = codeLanguage.toLowerCase();
      if (lowerLang === "chart") {
        // Never render half-written chart JSON: show a calm pending state while
        // streaming, and leave truncated old messages as plain text.
        if (isStreaming) result.push(<ChartPending key="chart-pending" />);
      } else {
        result.push(lowerLang === "mermaid"
          ? <MermaidFlow key="diagram-open" source={source} />
          : <CodeBlock key="code-open" language={codeLanguage} code={source} />);
      }
    }
    if (inMath && mathLines.length) result.push(<div key="math-open" role="math" className="my-3 overflow-x-auto rounded-lg bg-zinc-900/60 px-4 py-3 font-mono text-[14px] text-[#D4D4D8]">{mathLines.join(" ")}</div>);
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
  }, [content, sources, compact, isStreaming]);

  return (
    <div
      className={`${compact ? "chat-compact text-[16px] leading-[1.65] sm:text-[17px]" : ""}${isStreaming ? " response-streaming" : ""}`}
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

function renderInline(text: string, sources: ExternalSource[] = [], animateWords = false): React.ReactNode {
  const parts = text.split(/(\*\*.*?\*\*|\$[^$]+\$|`[^`]+`|~~.*?~~|\[\d+\])/g);
  return parts.map((part, index) => {
    const citation = part.match(/^\[(\d+)\]$/);
    if (citation) {
      const source = sources[Number(citation[1]) - 1];
      if (source) {
        return (
          <span key={index} className="citation-ref group relative mx-0.5 inline-flex align-middle">
            <a
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              title={`${source.title} — ${source.domain}`}
              className="inline-grid h-[18px] min-w-[18px] place-items-center rounded-[5px] border border-[#579BFF]/25 bg-[#579BFF]/15 px-1 text-[10px] font-bold leading-none text-[#8FC0FF] transition-colors group-hover:border-[#579BFF]/50 group-hover:bg-[#579BFF]/25 group-hover:text-white"
            >
              {citation[1]}
            </a>
            {/* Hover preview — title, domain and a short excerpt */}
            <span className={`citation-popover pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 w-60 max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-[10px] border border-white/[0.12] bg-[#1c1c20] p-2.5 text-left opacity-0 shadow-2xl shadow-black/50 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100${Number(citation[1]) % 2 === 0 ? " align-right" : ""}`}>
              <span className="flex items-center gap-1.5">
                <img
                  src={source.favicon}
                  alt=""
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 rounded-[3px]"
                  onError={(event) => { event.currentTarget.style.display = "none"; }}
                />
                <span className="truncate text-[11px] font-semibold text-[#E5E7EB]">{source.title}</span>
              </span>
              <span className="mt-1 block truncate text-[10px] text-[#8FC0FF]">{source.domain}</span>
              <span className="mt-1.5 line-clamp-3 block text-[10px] leading-snug text-[#9CA3AF]">{source.snippet}</span>
            </span>
          </span>
        );
      }
      return <span key={index} className="text-[10px] text-[#8E8E9E]">{part}</span>;
    }
    if (part.startsWith("**") && part.endsWith("**")) {
      const inner = part.slice(2, -2);
      return (
        <strong key={index} className="font-semibold text-[#D4D4D8]">
          {animateWords ? renderWordSpans(inner, `b${index}`) : inner}
        </strong>
      );
    }
    if (part.startsWith("$") && part.endsWith("$")) return <code key={index} className="rounded bg-zinc-500/15 px-1 font-mono text-[13px] text-[#D4D4D8]">{part.slice(1, -1)}</code>;
    if (part.startsWith("`") && part.endsWith("`")) return <code key={index} className="rounded bg-white/[0.07] px-1 font-mono text-[13px] text-[#D4D4D8]">{part.slice(1, -1)}</code>;
    if (part.startsWith("~~") && part.endsWith("~~")) return <del key={index}>{part.slice(2, -2)}</del>;
    return animateWords ? renderWordSpans(part, `w${index}`) : part;
  });
}

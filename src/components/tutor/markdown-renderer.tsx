"use client";

import { memo, useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";

interface MarkdownRendererProps {
  content: string;
  isStreaming?: boolean;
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

export const MarkdownRenderer = memo(function MarkdownRenderer({ content, isStreaming = false }: MarkdownRendererProps) {
  const elements = useMemo(() => {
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
        <div key={`table-${key}`} className="my-4 overflow-x-auto rounded-lg border border-white/10">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="border-b border-white/10 bg-white/[0.04]"><tr>{header.map((cell, index) => <th key={index} className="px-3 py-2.5 font-semibold text-[#D4D4D8]">{renderInline(cell.trim())}</th>)}</tr></thead>
            <tbody className="divide-y divide-white/[0.06]">{rows.filter((row) => !row.every((cell) => /^\s*:?-{3,}:?\s*$/.test(cell))).map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex} className="px-3 py-2.5 text-[#D1D1D6]">{renderInline(cell.trim())}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
      tableRows = [];
    };

    lines.forEach((line, index) => {
      const fence = line.match(/^\s*```\s*([\w+-]*)\s*$/);
      if (fence) {
        if (inCode) {
          const source = codeLines.join("\n");
          result.push(codeLanguage.toLowerCase() === "mermaid"
            ? <MermaidFlow key={`diagram-${index}`} source={source} />
            : <CodeBlock key={`code-${index}`} language={codeLanguage} code={source} />);
          codeLines = [];
          inCode = false;
          codeLanguage = "";
        } else {
          inCode = true;
          codeLanguage = fence[1] || "";
        }
        return;
      }
      if (inCode) { codeLines.push(line); return; }

      if (line.trim() === "$$") {
        if (inMath) {
          result.push(<div key={`math-${index}`} role="math" className="my-3 overflow-x-auto rounded-lg bg-zinc-900/60 px-4 py-3 font-mono text-[14px] text-[#D4D4D8]">{mathLines.join(" ")}</div>);
          mathLines = [];
          inMath = false;
        } else inMath = true;
        return;
      }
      if (inMath) { mathLines.push(line.trim()); return; }

      if (line.trim().startsWith("|") && line.trim().endsWith("|")) {
        tableRows.push(line.trim().slice(1, -1).split("|"));
        return;
      }
      if (tableRows.length) flushTable(index);
      if (!line.trim()) return;

      const heading = line.match(/^(#{1,4})\s+(.+)$/);
      if (heading) {
        const Tag = heading[1].length <= 2 ? "h3" : "h4";
        result.push(<Tag key={index} className="mt-5 mb-2 text-[16px] font-semibold leading-snug text-[#D4D4D8]">{renderInline(heading[2])}</Tag>);
        return;
      }
      const quote = line.match(/^>\s?(.*)$/);
      if (quote) {
        result.push(<blockquote key={index} className="my-3 border-l-2 border-[#D4D4D8]/50 pl-3 text-[#D1D1D6]">{renderInline(quote[1])}</blockquote>);
        return;
      }
      const bullet = line.match(/^\s*[-*•]\s+(.+)$/);
      if (bullet) {
        result.push(<div key={index} className="flex items-start gap-2 py-0.5"><span className="text-[#D4D4D8]">•</span><span>{renderInline(bullet[1])}</span></div>);
        return;
      }
      const numbered = line.match(/^\s*(\d+)[.)]\s+(.+)$/);
      if (numbered) {
        result.push(<div key={index} className="flex items-start gap-2 py-0.5"><span className="min-w-4 text-[#D4D4D8]">{numbered[1]}.</span><span>{renderInline(numbered[2])}</span></div>);
        return;
      }
      result.push(<p key={index} className="my-2 leading-[1.7]">{renderInline(line)}</p>);
    });

    if (inCode) {
      const source = codeLines.join("\n");
      result.push(codeLanguage.toLowerCase() === "mermaid"
        ? <MermaidFlow key="diagram-open" source={source} />
        : <CodeBlock key="code-open" language={codeLanguage} code={source} />);
    }
    if (inMath && mathLines.length) result.push(<div key="math-open" role="math" className="my-3 overflow-x-auto rounded-lg bg-zinc-900/60 px-4 py-3 font-mono text-[14px] text-[#D4D4D8]">{mathLines.join(" ")}</div>);
    if (tableRows.length) flushTable(lines.length);
    return result;
  }, [content]);

  return <div className={`space-y-1${isStreaming ? " response-streaming" : ""}`}>{elements}</div>;
});

function renderInline(text: string): React.ReactNode {
  const parts = text.split(/(\*\*.*?\*\*|\$[^$]+\$|`[^`]+`|~~.*?~~)/g);
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={index} className="font-semibold text-[#D4D4D8]">{part.slice(2, -2)}</strong>;
    if (part.startsWith("$") && part.endsWith("$")) return <code key={index} className="rounded bg-zinc-500/15 px-1 font-mono text-[13px] text-[#D4D4D8]">{part.slice(1, -1)}</code>;
    if (part.startsWith("`") && part.endsWith("`")) return <code key={index} className="rounded bg-white/[0.07] px-1 font-mono text-[13px] text-[#D4D4D8]">{part.slice(1, -1)}</code>;
    if (part.startsWith("~~") && part.endsWith("~~")) return <del key={index}>{part.slice(2, -2)}</del>;
    return part;
  });
}

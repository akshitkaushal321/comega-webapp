"use client";

/**
 * Diagram rendering for ```mermaid fences.
 *
 * Three deterministic layouts cover the diagrams the tutor is allowed to emit:
 * flowcharts, mind maps and timelines. Everything is CSS — no Mermaid bundle,
 * no canvas — so the chat stays fast and Android can mirror the same structures
 * as text. Unsupported syntax falls back to the raw source instead of failing.
 */

import { memo, useMemo } from "react";
import { GitBranch } from "lucide-react";
import { flowLevels, parseDiagram, type FlowNode, type FlowchartDiagram, type MindMapDiagram, type TimelineDiagram } from "@/lib/ai/diagram-parser";

const NODE_BASE =
  "inline-flex max-w-[220px] items-center rounded-[10px] border px-2.5 py-1.5 text-[12.5px] leading-snug transition-colors";

function nodeClass(node: FlowNode): string {
  if (node.shape === "terminal") return `${NODE_BASE} rounded-full border-[#EE217F]/40 bg-[#EE217F]/10 text-[#F8D7E5]`;
  if (node.shape === "decision") return `${NODE_BASE} rounded-[8px] border-white/[0.22] bg-white/[0.06] text-[#EDEDEF]`;
  if (node.shape === "round") return `${NODE_BASE} rounded-full border-white/[0.14] bg-[#17171A] text-[#E4E4E7]`;
  return `${NODE_BASE} border-white/[0.12] bg-[#17171A] text-[#E4E4E7]`;
}

function edgeLabels(diagram: FlowchartDiagram, level: FlowNode[], next: FlowNode[]): string[] {
  const fromIds = new Set(level.map((node) => node.id));
  const toIds = new Set(next.map((node) => node.id));
  return [
    ...new Set(
      diagram.edges
        .filter((edge) => fromIds.has(edge.from) && toIds.has(edge.to) && edge.label)
        .map((edge) => edge.label as string),
    ),
  ].slice(0, 4);
}

function FlowchartView({ diagram }: { diagram: FlowchartDiagram }) {
  const levels = useMemo(() => flowLevels(diagram), [diagram]);
  const horizontal = diagram.direction === "LR";
  const arrow = horizontal ? "→" : "↓";

  return (
    <div
      className={`flex gap-1.5 ${horizontal ? "flex-col md:flex-row md:items-center" : "flex-col items-center"} overflow-x-auto py-1`}
    >
      {levels.map((level, levelIndex) => {
        const next = levels[levelIndex + 1];
        const labels = next ? edgeLabels(diagram, level, next) : [];
        return (
          <div
            key={`level-${levelIndex}`}
            className={`flex shrink-0 items-center gap-1.5 ${horizontal ? "flex-row" : "flex-col"}`}
          >
            <div className={`flex flex-wrap items-center justify-center gap-1.5 ${horizontal ? "flex-col" : "flex-row"}`}>
              {level.map((node) => (
                <span key={node.id} className={nodeClass(node)} title={node.label}>
                  {node.label}
                </span>
              ))}
            </div>
            {next && (
              <span aria-hidden="true" className="flex items-center gap-1 text-[11px] text-[#8E8E9E]">
                <span className="text-[13px] leading-none">{arrow}</span>
                {labels.length > 0 && <span className="max-w-[120px] truncate">{labels.join(" · ")}</span>}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function MindMapView({ diagram }: { diagram: MindMapDiagram }) {
  return (
    <div className="flex flex-col items-center gap-3">
      <span className="rounded-full border border-[#EE217F]/45 bg-[#EE217F]/12 px-3 py-1.5 text-[13px] font-medium text-white">
        {diagram.root}
      </span>
      <div className="grid w-full gap-2 sm:grid-cols-2">
        {diagram.branches.map((branch, index) => (
          <div
            key={`${branch.label}-${index}`}
            className="rounded-[10px] border border-white/[0.09] border-l-2 border-l-[#EE217F]/55 bg-[#141416] px-3 py-2"
          >
            <p className="text-[12.5px] font-medium leading-snug text-[#EDEDEF]">{branch.label}</p>
            {branch.children.length > 0 && (
              <ul className="mt-1.5 space-y-1">
                {branch.children.map((child, childIndex) => (
                  <li key={`${child}-${childIndex}`} className="flex gap-1.5 text-[11.5px] leading-snug text-[#A1A1AA]">
                    <span className="mt-[5px] h-[3px] w-[3px] shrink-0 rounded-full bg-[#8E8E9E]" aria-hidden="true" />
                    <span>{child}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function TimelineView({ diagram }: { diagram: TimelineDiagram }) {
  return (
    <div className="w-full">
      {diagram.title && <p className="mb-2 text-[12px] font-medium text-[#C9C9CE]">{diagram.title}</p>}
      <ol className="relative space-y-2.5 pl-5">
        <span aria-hidden="true" className="absolute bottom-1 left-[3px] top-1 w-px bg-white/[0.12]" />
        {diagram.events.map((event, index) => (
          <li key={`${event.time}-${index}`} className="relative">
            <span
              aria-hidden="true"
              className="absolute -left-5 top-[5px] h-[7px] w-[7px] rounded-full border border-[#EE217F] bg-[#EE217F]"
            />
            <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#EE217F]">{event.time}</span>
            <span className="block text-[12.5px] leading-snug text-[#E4E4E7]">{event.label}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

const TYPE_LABEL = {
  flowchart: "Flowchart",
  mindmap: "Mind map",
  timeline: "Timeline",
} as const;

export const DiagramBlock = memo(function DiagramBlock({ source }: { source: string }) {
  const diagram = useMemo(() => parseDiagram(source), [source]);

  if (!diagram) {
    // Unknown diagram syntax: show the source so nothing is silently lost.
    return (
      <pre className="my-3 overflow-x-auto rounded-[12px] border border-white/[0.07] bg-[#181818] p-4 text-[12px] text-[#D4D4D8]">
        {source}
      </pre>
    );
  }

  const label = TYPE_LABEL[diagram.kind];

  return (
    <figure className="my-4 overflow-hidden rounded-[14px] border border-white/[0.09] bg-[#101012]">
      <figcaption className="flex items-center gap-2 border-b border-white/[0.07] px-3.5 py-2 text-[10px] font-semibold uppercase tracking-wide text-[#8E8E9E]">
        <GitBranch className="h-3.5 w-3.5 text-[#EE217F]" aria-hidden="true" />
        {label}
      </figcaption>
      <div role="img" aria-label={`${label} diagram`} className="px-3.5 py-3">
        {diagram.kind === "flowchart" && <FlowchartView diagram={diagram} />}
        {diagram.kind === "mindmap" && <MindMapView diagram={diagram} />}
        {diagram.kind === "timeline" && <TimelineView diagram={diagram} />}
      </div>
    </figure>
  );
});

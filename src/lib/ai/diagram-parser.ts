/**
 * Diagram parsing for Comega responses.
 *
 * The tutor emits compact, linear Mermaid syntax inside ```mermaid fences.
 * Parsing it ourselves (rather than shipping Mermaid) keeps the chat bundle
 * small and keeps Android parity trivial: the same structures feed the native
 * text outline. Anything we do not understand is rejected (`null`) so the
 * caller can fall back to the raw source instead of rendering half a diagram.
 *
 * Pure module: no imports, no DOM, unit-testable.
 */

export type FlowDirection = "LR" | "TD";
export type FlowShape = "box" | "round" | "decision" | "terminal";

export interface FlowNode {
  id: string;
  label: string;
  shape: FlowShape;
}

export interface FlowEdge {
  from: string;
  to: string;
  label?: string;
}

export interface FlowchartDiagram {
  kind: "flowchart";
  direction: FlowDirection;
  nodes: FlowNode[];
  edges: FlowEdge[];
}

export interface MindMapBranch {
  label: string;
  children: string[];
}

export interface MindMapDiagram {
  kind: "mindmap";
  root: string;
  branches: MindMapBranch[];
}

export interface TimelineEvent {
  time: string;
  label: string;
}

export interface TimelineDiagram {
  kind: "timeline";
  title?: string;
  events: TimelineEvent[];
}

export type DiagramSpec = FlowchartDiagram | MindMapDiagram | TimelineDiagram;

/** Hard caps so a malformed model output can never blow up the renderer. */
const MAX_NODES = 40;
const MAX_EDGES = 80;
const MAX_BRANCHES = 12;
const MAX_CHILDREN = 8;
const MAX_EVENTS = 24;
const MAX_LABEL = 160;

function cleanLabel(value: string): string {
  return value
    .replace(/["`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_LABEL);
}

function firstMeaningfulLine(source: string): string {
  return (
    source
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith("%%")) ?? ""
  ).toLowerCase();
}

/* ── Flowchart ──────────────────────────────────────────────────────────── */

/** `id[Label]`, `id(Label)`, `id{Label}`, `id((Label))`, `id([Label])`. */
const NODE_DEF =
  /([A-Za-z0-9_][\w-]*)\s*(\(\(([^)]*)\)\)|\(\[([^\]]*)\]\)|\[([^\]]*)\]|\(([^)]*)\)|\{([^}]*)\})/g;

const ARROW_SPLIT = /\s*(?:-{2,3}>|-\.+-?>|={2,}>|~{3,}>|<-{2,3}|-{3,}|={3,})\s*/;

/**
 * Edge labels are moved to a sentinel token before splitting so a label always
 * attaches to the edge it sits on ("A --> B -->|yes| C" keeps "yes" on B→C).
 */
const LABEL_TOKEN = "\u0000LBL:";
const LABEL_TOKEN_END = "\u0000";
const LABEL_TOKEN_RE = /^\u0000LBL:([\s\S]*)\u0000$/;

function shapeOf(...groups: Array<string | undefined>): FlowShape {
  if (groups[0] !== undefined) return "terminal"; // ((round))
  if (groups[1] !== undefined) return "round"; // ([stadium])
  if (groups[3] !== undefined) return "round"; // (round)
  if (groups[4] !== undefined) return "decision"; // {decision}
  return "box";
}

function parseFlowchart(source: string): FlowchartDiagram | null {
  const lines = source.split("\n");
  const header = (lines[0] ?? "").toLowerCase();
  const direction: FlowDirection = /\b(lr|rl)\b/.test(header) ? "LR" : "TD";
  const nodes = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];

  const upsert = (id: string, label?: string, shape?: FlowShape) => {
    const existing = nodes.get(id);
    const nextLabel = label ? cleanLabel(label) : existing?.label ?? id;
    nodes.set(id, {
      id,
      label: nextLabel,
      shape: shape && shape !== "box" ? shape : existing?.shape ?? "box",
    });
  };

  for (const rawLine of lines.slice(1)) {
    let line = rawLine.replace(/%%.*$/, "").trim();
    if (!line || /^(subgraph|end|style|classDef|class|linkStyle|click)\b/i.test(line)) continue;

    // Mermaid keeps edge labels in pipes: A -->|yes| B. The label becomes its
    // own segment between two arrows so it attaches to exactly one edge.
    line = line.replace(
      /\|([^|]*)\|/g,
      (_, label: string) => ` --> ${LABEL_TOKEN}${cleanLabel(label)}${LABEL_TOKEN_END} --> `,
    );

    // Mermaid also allows inline labels: A -- yes --> B
    line = line.replace(
      /(--|==)\s+([^-|<>[\]{}()\u0000]+?)\s+(-->|==>|---|===)/g,
      (_, _open: string, label: string) =>
        `--> ${LABEL_TOKEN}${cleanLabel(label)}${LABEL_TOKEN_END} -->`,
    );

    // Replace node definitions with their bare ids, remembering the labels.
    line = line.replace(NODE_DEF, (_match, id: string, _all, g1?: string, g2?: string, g3?: string, g4?: string, g5?: string) => {
      const label = g1 ?? g2 ?? g3 ?? g4 ?? g5 ?? "";
      upsert(id, label, shapeOf(g1, g2, g3, g4, g5));
      return id;
    });

    const chain = line
      .split(ARROW_SPLIT)
      .map((part) => part.trim())
      .filter(Boolean);
    if (!chain.length) continue;

    let pendingLabel: string | undefined;
    let previous: string[] = [];

    for (const token of chain) {
      const labelled = token.match(LABEL_TOKEN_RE);
      if (labelled) {
        pendingLabel = cleanLabel(labelled[1]);
        continue;
      }
      const current = token.split("&").map((item) => item.trim()).filter(Boolean);
      if (!current.length) continue;
      for (const from of previous) {
        for (const to of current) {
          if (from === to) continue;
          if (edges.length < MAX_EDGES) {
            edges.push({ from, to, ...(pendingLabel ? { label: pendingLabel } : {}) });
          }
        }
      }
      for (const id of current) upsert(id);
      previous = current;
      pendingLabel = undefined;
    }
  }

  if (!edges.length) return null;
  return {
    kind: "flowchart",
    direction,
    nodes: [...nodes.values()].slice(0, MAX_NODES),
    edges,
  };
}

/* ── Mind map ───────────────────────────────────────────────────────────── */

function indentOf(line: string): number {
  const expanded = line.replace(/\t/g, "  ");
  return expanded.length - expanded.trimStart().length;
}

function parseMindMap(source: string): MindMapDiagram | null {
  const entries = source
    .split("\n")
    .slice(1)
    .map((line) => line.replace(/\s+$/, ""))
    .filter((line) => line.trim() && !line.trim().startsWith("%%"))
    .filter((line) => !/^(title|section)\b/i.test(line.trim()))
    .map((line) => ({
      indent: indentOf(line),
      text: cleanLabel(
        line
          .trim()
          .replace(/^[-*+]\s+/, "")
          .replace(/^\(\((.*)\)\)$/, "$1")
          .replace(/^\[(.*)\]$/, "$1")
          .replace(/^\{(.*)\}$/, "$1"),
      ),
    }))
    .filter((entry) => entry.text.length > 0);

  if (!entries.length) return null;

  const levels = [...new Set(entries.map((entry) => entry.indent))].sort((a, b) => a - b);
  // Flat output (model ignored indentation): first line is the root, the rest
  // become top-level branches rather than being dropped.
  const rootLevel = levels[0] ?? 0;
  const branchLevel = levels[1] ?? rootLevel;

  const rootEntry = entries.find((entry) => entry.indent === rootLevel);
  if (!rootEntry) return null;

  const branches: MindMapBranch[] = [];
  for (const entry of entries) {
    if (entry === rootEntry) continue;
    if (entry.indent <= branchLevel && branches.length < MAX_BRANCHES) {
      branches.push({ label: entry.text, children: [] });
      continue;
    }
    const current = branches[branches.length - 1];
    if (current && current.children.length < MAX_CHILDREN) current.children.push(entry.text);
  }

  if (!branches.length) return null;
  return { kind: "mindmap", root: rootEntry.text, branches };
}

/* ── Timeline ───────────────────────────────────────────────────────────── */

const TIMELINE_ROW = /^([^:]{1,48}?)\s*:\s*(.+)$/;

function parseTimeline(source: string): TimelineDiagram | null {
  let title: string | undefined;
  const events: TimelineEvent[] = [];

  for (const rawLine of source.split("\n").slice(1)) {
    const line = rawLine.trim().replace(/^[-*+]\s+/, "");
    if (!line || line.startsWith("%%") || /^section\b/i.test(line)) continue;
    const titleMatch = line.match(/^title\s+(.+)$/i);
    if (titleMatch) {
      title = cleanLabel(titleMatch[1]);
      continue;
    }
    const row = line.match(TIMELINE_ROW);
    if (!row) continue;
    const time = cleanLabel(row[1]);
    if (!time) continue;
    // One period can carry several events: "1999 : email : web".
    for (const label of row[2].split(/\s+:\s+/)) {
      const cleaned = cleanLabel(label);
      if (cleaned && events.length < MAX_EVENTS) events.push({ time, label: cleaned });
    }
  }

  if (!events.length) return null;
  return { kind: "timeline", ...(title ? { title } : {}), events };
}

/**
 * Parses a ```mermaid fence. Returns `null` for unsupported syntax so the
 * caller can show the raw source instead of an empty box.
 */
export function parseDiagram(source: string): DiagramSpec | null {
  const text = source.replace(/\r\n/g, "\n").trim();
  if (!text) return null;
  const header = firstMeaningfulLine(text);
  try {
    if (/^(flowchart|graph)\b/.test(header)) return parseFlowchart(text);
    if (/^mindmap\b/.test(header)) return parseMindMap(text);
    if (/^timeline\b/.test(header)) return parseTimeline(text);
  } catch {
    return null;
  }
  return null;
}

/**
 * Layered node order for the flowchart renderer: level 0 holds roots, and every
 * level after it holds the nodes reached from the previous one. Cycles are cut
 * by only visiting each node once.
 */
export function flowLevels(diagram: FlowchartDiagram): FlowNode[][] {
  const byId = new Map(diagram.nodes.map((node) => [node.id, node]));
  const incoming = new Set(diagram.edges.map((edge) => edge.to));
  const roots = diagram.nodes.filter((node) => !incoming.has(node.id));
  const start = roots.length ? roots : diagram.nodes.slice(0, 1);
  const seen = new Set<string>();
  const levels: FlowNode[][] = [];
  let frontier = start.filter((node) => !seen.has(node.id));

  while (frontier.length && levels.length < 12) {
    for (const node of frontier) seen.add(node.id);
    levels.push(frontier);
    const nextIds = diagram.edges
      .filter((edge) => frontier.some((node) => node.id === edge.from))
      .map((edge) => edge.to);
    frontier = [...new Set(nextIds)]
      .filter((id) => !seen.has(id))
      .map((id) => byId.get(id))
      .filter((node): node is FlowNode => Boolean(node));
  }

  // Orphan nodes (unreachable from a root) still need a home.
  const orphans = diagram.nodes.filter((node) => !seen.has(node.id));
  if (orphans.length && levels.length < 12) levels.push(orphans);
  return levels.length ? levels : [diagram.nodes];
}

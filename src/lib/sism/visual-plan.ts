/**
 * SISM · Visual selection
 *
 * One deterministic decision per turn: which response format (if any) genuinely
 * helps the student. This is the single place that decides "table vs chart vs
 * flowchart vs mind map vs timeline vs equation", so the SISM prompt, the
 * legacy prompt and the Android panel can never disagree.
 *
 * The default is always "no visual". A visual is only chosen when the intent
 * and the wording both point at it — decorative diagrams are a failure, not a
 * feature.
 *
 * Pure module: no imports, no network, unit-testable.
 */

export type VisualChoice = "table" | "chart" | "flowchart" | "mindmap" | "timeline" | "math" | "none";

export interface VisualPlanInput {
  intent: string;
  question: string;
  /** conversation = casual chat, research = a real study question. */
  requestKind?: "research" | "conversation";
  /** "DEEP_COMPARATIVE_ANALYSIS" | "FACT_CHECK" | "STANDARD", when known. */
  routeClass?: string;
}

export interface VisualPlan {
  primary: VisualChoice;
  /** Whether a ```chart block is allowed (and expected) to appear. */
  allowChart: boolean;
  /** Whether a Markdown table is allowed (and expected) to appear. */
  allowTable: boolean;
  /** Prompt-ready instruction. Empty string when no visual is warranted. */
  guidance: string;
}

const CHART_WORDS =
  /\b(graph|graphs|plot|plots|chart|charts|trend|trends|over time|distribution|histogram|curve|rate of|growth|decline|increase|decrease|statistics|data points|scatter)\b/i;
const FLOW_WORDS =
  /\b(flowchart|flow chart|flow diagram|process|steps|cycle|pipeline|workflow|stage|stages|how does .{1,40} work|mechanism)\b/i;
const TIMELINE_WORDS =
  /\b(timeline|chronolog|history of|evolution of|development of|over the years|milestones?|when did)\b/i;
const MINDMAP_WORDS = /\b(mind ?map|concept map|topic map|branches of|breakdown of|break down)\b/i;
const MATH_WORDS =
  /\b(calculate|compute|solve|derive|prove|proof|equation|formula|integral|derivative|probability|matrix|simplify|evaluate)\b/i;
const COMPARISON_WORDS = /\b(compare|comparison|difference|differences|versus|vs\.?|better|advantages?|disadvantages?)\b/i;

function tableGuidance(subject: string): string {
  return [
    `VISUAL PLAN: a Markdown table is the right format for this answer${subject ? ` (${subject})` : ""}.`,
    "Put one row per item compared and one column per attribute, inside '## At a glance'. Never compare in prose only. Do not add a chart unless the answer also contains a numeric trend.",
  ].join("\n");
}

function chartGuidance(subject: string): string {
  return [
    `VISUAL PLAN: include ONE small \`\`\`chart block${subject ? ` (${subject})` : ""}.`,
    "Pick line/area for change over time, bar for comparisons of amounts, pie only for parts of one whole, scatter for x–y relationships or plotted functions.",
    "Keep it under 12 points, explain in words what the chart shows before or after it, and never invent the student's own numbers.",
  ].join("\n");
}

function flowchartGuidance(): string {
  return [
    "VISUAL PLAN: the concept is a process, so ONE compact \`\`\`mermaid flowchart is allowed.",
    "Use 'flowchart TD' with short node labels ('A[Read input] --> B{Valid?}') and at most 8 nodes. Put the numbered steps in prose as well — the diagram supports the steps, it never replaces them.",
  ].join("\n");
}

function mindMapGuidance(): string {
  return [
    "VISUAL PLAN: ONE compact \`\`\`mermaid mindmap is allowed (topic with indented branches).",
    "Keep it to one root, 2–6 branches and at most 3 leaves per branch, then explain each branch in prose.",
  ].join("\n");
}

function timelineGuidance(): string {
  return [
    "VISUAL PLAN: ONE compact \`\`\`mermaid timeline is allowed ('timeline' then '1999 : event' rows).",
    "Order it chronologically, keep 3–8 entries, and keep the explanation in prose around it.",
  ].join("\n");
}

function mathGuidance(): string {
  return [
    "VISUAL PLAN: this is a numerical/derivation answer — typeset the mathematics.",
    "Number each step ('## Step N'), put every identity/substitution/calculation on its own $$…$$ block, and end with \\boxed{…} for the final value.",
    "Explain the reasoning before each transformation, verify constraints and equality conditions, and state when equality occurs.",
    "Never describe a formula in words when you can render it.",
  ].join("\n");
}

const NO_PLAN: VisualPlan = { primary: "none", allowChart: false, allowTable: false, guidance: "" };

/**
 * Chooses at most one primary visual. Explicit wording wins over intent:
 * a student who asks for a chart gets a chart; a comparison intent that never
 * mentions numbers gets a table, not a decorative chart.
 */
export function selectVisualPlan(input: VisualPlanInput): VisualPlan {
  const question = (input.question ?? "").trim();
  const intent = (input.intent ?? "").toLowerCase();
  if (!question) return NO_PLAN;
  // Small talk never gets a visualisation.
  if (input.requestKind === "conversation") return NO_PLAN;

  const wantsTimeline = TIMELINE_WORDS.test(question);
  const wantsMindMap = MINDMAP_WORDS.test(question);
  const wantsChart = CHART_WORDS.test(question);
  const wantsFlow = FLOW_WORDS.test(question) || /\b(explain the process|step by step|walk me through)\b/i.test(question);
  const comparative = intent === "comparison" || input.routeClass === "DEEP_COMPARATIVE_ANALYSIS" || COMPARISON_WORDS.test(question);

  // 1. Explicit structural requests first.
  if (wantsTimeline && intent !== "calculation") {
    return { primary: "timeline", allowChart: false, allowTable: false, guidance: timelineGuidance() };
  }
  if (wantsMindMap) {
    return { primary: "mindmap", allowChart: false, allowTable: false, guidance: mindMapGuidance() };
  }

  // 2. Numerical work: equations are the visual.
  if (intent === "calculation" || (MATH_WORDS.test(question) && intent !== "comparison")) {
    return {
      primary: wantsChart ? "chart" : "math",
      allowChart: wantsChart,
      allowTable: false,
      guidance: wantsChart ? `${mathGuidance()}\n${chartGuidance("plot of the function or data")}` : mathGuidance(),
    };
  }

  // 3. Data questions: a chart only when numbers/trends are actually involved.
  if (wantsChart) {
    return { primary: "chart", allowChart: true, allowTable: comparative, guidance: chartGuidance("") };
  }

  // 4. Comparisons: table always, chart only with numbers.
  if (comparative) {
    return { primary: "table", allowChart: false, allowTable: true, guidance: tableGuidance("") };
  }

  // 5. Processes and mechanisms: a flowchart when the wording is procedural.
  if (intent === "procedure" || intent === "exam_prep" || (intent === "causal" && wantsFlow)) {
    return { primary: "flowchart", allowChart: false, allowTable: false, guidance: flowchartGuidance() };
  }

  // 6. Everything else stays text. No decorative visuals.
  return NO_PLAN;
}

/** True when the guidance expects a fenced block the renderer can draw. */
export function expectsVisualBlock(plan: VisualPlan): boolean {
  return plan.primary === "chart" || plan.primary === "flowchart" || plan.primary === "mindmap" || plan.primary === "timeline";
}

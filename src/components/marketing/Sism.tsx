"use client";

import { useEffect, useState, type ReactNode } from "react";

type SystemVisualKey =
  | "context"
  | "memory"
  | "nlp"
  | "knowledge"
  | "response"
  | "personality"
  | "intelligence";

interface WorkflowStep {
  title: string;
  activeNodeIds: string[];
  payload: Record<string, unknown>;
}

interface SystemItem {
  name: string;
  description: string;
  chips: string[];
  visual: SystemVisualKey;
}

const WORKFLOW_STEPS: WorkflowStep[] = [
  {
    title: "Query received",
    activeNodeIds: ["q", "orch"],
    payload: {
      query: "Compare mitosis and meiosis, with an example",
      session: "s_4182",
      origin: "CPIE · Biology space",
      next: "fan-out",
    },
  },
  {
    title: "Parallel analysis",
    activeNodeIds: ["1", "2", "3", "4"],
    payload: {
      context: { topic: "cell division", resolved: "it → mitosis" },
      memory: { level: "beginner", prefers: "worked examples" },
      nlp: { lang: "en", intent: "compare", ambiguity: 0.04 },
      knowledge: { sources: 3, top_score: 0.91 },
    },
  },
  {
    title: "Plan the response",
    activeNodeIds: ["5"],
    payload: {
      structure: ["overview", "comparison_table", "example", "summary"],
      depth: "standard",
      format: "markdown",
    },
  },
  {
    title: "Adapt the voice",
    activeNodeIds: ["6"],
    payload: { tone: "friendly", complexity: "intro", language: "en" },
  },
  {
    title: "Generate via gateway",
    activeNodeIds: ["7"],
    payload: {
      gateway: "provider-gateway",
      instructions: "reason from evidence, follow plan",
      evidence: ["notes.pdf §2", "textbook p.84"],
    },
  },
  {
    title: "Validate",
    activeNodeIds: ["val"],
    payload: {
      schema: "pass",
      evidence_refs: "pass",
      format_rules: "pass",
      verdict: "approved",
    },
  },
  {
    title: "Deliver",
    activeNodeIds: ["out"],
    payload: { status: "delivered", sections: 4, returned_to: "CPIE" },
  },
];

const SYSTEMS: SystemItem[] = [
  {
    name: "Context Awareness",
    description:
      "Understands conversation history, user intent, contextual references and topic continuity.",
    chips: ["History", "Intent", "References", "Continuity"],
    visual: "context",
  },
  {
    name: "Memory",
    description:
      "Manages long-term preferences, relevant user information and conversation summaries.",
    chips: ["Preferences", "User info", "Summaries"],
    visual: "memory",
  },
  {
    name: "NLP",
    description: "Handles language detection, intent recognition, semantic understanding and ambiguity.",
    chips: ["Language", "Intent", "Semantics", "Ambiguity"],
    visual: "nlp",
  },
  {
    name: "Knowledge",
    description:
      "Provides RAG, keyword-based retrieval, document knowledge, web research and web image retrieval.",
    chips: ["RAG", "Keyword", "Documents", "Web research", "Web images"],
    visual: "knowledge",
  },
  {
    name: "Response Architecture",
    description:
      "Dynamically plans response structure, depth, headings, comparisons, examples, summaries and formatting.",
    chips: ["Structure", "Depth", "Comparisons", "Examples", "Summaries"],
    visual: "response",
  },
  {
    name: "Personality Adaptation",
    description: "Adapts communication style, tone, language and complexity to the person asking.",
    chips: ["Style", "Tone", "Language", "Complexity"],
    visual: "personality",
  },
  {
    name: "Intelligence",
    description:
      "Handles LLM-based generation, reasoning instructions, evidence utilization and response generation through the centralized provider gateway.",
    chips: ["Generation", "Reasoning", "Evidence", "Provider gateway"],
    visual: "intelligence",
  },
];

interface FlowNode {
  id: string;
  title: string;
  hint: string;
  className?: string;
  index?: string;
}

interface FlowColumn {
  label: string;
  nodes: FlowNode[];
}

const FLOW_COLUMNS: FlowColumn[] = [
  {
    label: "Input",
    nodes: [
      { id: "q", title: "User query", hint: "via CPIE" },
      { id: "orch", title: "Orchestrator", hint: "plan · route · merge", className: "orch" },
    ],
  },
  {
    label: "Parallel · independent",
    nodes: [
      { id: "1", title: "Context", hint: "Awareness", index: "01" },
      { id: "2", title: "Memory", hint: "Long-term", index: "02" },
      { id: "3", title: "NLP", hint: "Language + intent", index: "03" },
      { id: "4", title: "Knowledge", hint: "Retrieval + research", index: "04" },
    ],
  },
  {
    label: "Sequential · dependent",
    nodes: [
      { id: "5", title: "Response Architecture", hint: "Plan the structure", index: "05" },
      { id: "6", title: "Personality", hint: "Adapt the voice", index: "06" },
    ],
  },
  {
    label: "Generate · verify",
    nodes: [
      { id: "7", title: "Intelligence", hint: "LLM via gateway", index: "07" },
      { id: "val", title: "Validator", hint: "Deterministic" },
    ],
  },
  {
    label: "Output",
    nodes: [{ id: "out", title: "Structured response", hint: "back to CPIE" }],
  },
];

const JSON_TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?\b/g;
const GREEN_VALUES = new Set(["pass", "approved", "delivered"]);

function highlightedJson(value: Record<string, unknown>): ReactNode[] {
  const source = JSON.stringify(value, null, 2);
  const parts: ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  JSON_TOKEN.lastIndex = 0;

  while ((match = JSON_TOKEN.exec(source)) !== null) {
    if (match.index > cursor) parts.push(source.slice(cursor, match.index));
    const token = match[0];
    if (match[1] && match[2]) {
      parts.push(
        <span className="sx-code-k" key={`k-${match.index}`}>{match[1]}</span>,
        <span key={`c-${match.index}`}>{match[2]}</span>
      );
    } else if (match[1]) {
      const plain = match[1].slice(1, -1);
      parts.push(
        <span
          className={GREEN_VALUES.has(plain) ? "sx-code-ok" : "sx-code-s"}
          key={`v-${match.index}`}
        >
          {match[1]}
        </span>
      );
    } else {
      parts.push(token);
    }
    cursor = match.index + token.length;
  }
  if (cursor < source.length) parts.push(source.slice(cursor));
  return parts;
}

function BarRow({ label, value, width }: { label: string; value: string; width: number }) {
  return (
    <div className="sx-lay">
      <div><span>{label}</span><span>{value}</span></div>
      <i style={{ ["--w" as string]: `${width}%` }} />
    </div>
  );
}

function SystemVisual({ visual }: { visual: SystemVisualKey }) {
  switch (visual) {
    case "context":
      return (
        <div className="sx-v">
          <div className="sx-vr"><span className="sx-d">turn 1</span>What is mitosis?</div>
          <div className="sx-vr"><span className="sx-d">turn 2</span>How is it different from meiosis?</div>
          <div className="sx-vr hl"><span className="sx-d">turn 3</span>Give an example of it</div>
          <div className="sx-res">“it” → mitosis · topic: cell division</div>
        </div>
      );
    case "memory":
      return (
        <div className="sx-v">
          <BarRow label="Preferences" value="worked examples" width={82} />
          <BarRow label="User information" value="beginner level" width={60} />
          <BarRow label="Conversation summaries" value="3 sessions" width={44} />
        </div>
      );
    case "nlp":
      return (
        <div className="sx-v">
          <div className="sx-chips"><span className="sx-chip">lang: en</span><span className="sx-chip">intent: compare</span></div>
          <div className="sx-chips"><span className="sx-chip">mitosis</span><span className="sx-chip">meiosis</span><span className="sx-chip">example</span></div>
          <BarRow label="Ambiguity" value="low" width={6} />
        </div>
      );
    case "knowledge":
      return (
        <div className="sx-v">
          {[
            ["RAG", "0.91", 91],
            ["Keyword", "0.74", 74],
            ["Documents", "0.82", 82],
            ["Web research", "0.66", 66],
            ["Web images", "0.58", 58],
          ].map(([label, value, width]) => (
            <BarRow key={String(label)} label={String(label)} value={String(value)} width={Number(width)} />
          ))}
        </div>
      );
    case "response":
      return (
        <div className="sx-v">
          <div className="sx-sk" style={{ ["--h" as string]: "16px", ["--w" as string]: "45%" }} />
          <div className="sx-sk" style={{ ["--h" as string]: "10px" }} />
          <div className="sx-sk" style={{ ["--h" as string]: "56px" }} />
          <div className="sx-sk" style={{ ["--h" as string]: "16px", ["--w" as string]: "35%" }} />
          <div className="sx-sk" style={{ ["--h" as string]: "34px" }} />
          <div className="sx-sk" style={{ ["--h" as string]: "10px", ["--w" as string]: "70%" }} />
        </div>
      );
    case "personality":
      return (
        <div className="sx-v">
          {[
            { label: "Tone", options: ["Formal", "Friendly", "Concise"], active: 1 },
            { label: "Complexity", options: ["Intro", "Standard", "Expert"], active: 0 },
            { label: "Language", options: ["English", "हिन्दी", "Hinglish"], active: 0 },
          ].map((row) => (
            <div key={row.label}>
              <div className="sx-lay"><div><span>{row.label}</span></div></div>
              <div className="sx-seg">
                {row.options.map((option, index) => (
                  <span key={option} className={index === row.active ? "on" : undefined}>{option}</span>
                ))}
              </div>
            </div>
          ))}
        </div>
      );
    case "intelligence":
      return (
        <div className="sx-v">
          <div className="sx-vr">Plan + persona + evidence</div>
          <div className="sx-arrow">↓</div>
          <div className="sx-vr hl">Centralized provider gateway</div>
          <div className="sx-arrow">↓</div>
          <div className="sx-vr">Draft response → Validator</div>
        </div>
      );
  }
}

export function Sism() {
  const [currentStep, setCurrentStep] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [activeSystem, setActiveSystem] = useState(0);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      setIsPlaying(false);
      return;
    }
    setIsPlaying(true);
  }, [reducedMotion]);

  useEffect(() => {
    if (!isPlaying || reducedMotion) return;
    const timer = window.setInterval(
      () => setCurrentStep((step) => (step + 1) % WORKFLOW_STEPS.length),
      2600
    );
    return () => window.clearInterval(timer);
  }, [isPlaying, reducedMotion]);

  const step = WORKFLOW_STEPS[currentStep];
  const system = SYSTEMS[activeSystem];

  return (
    <section id="sism" className="sx-section">
      <div className="ck-wrap">
        <div className="ck-sec-head">
          <span className="ck-eyebrow">Modular intelligence architecture</span>
          <h2 className="ck-h2">SISM. <span>Series of Intelligence Systems.</span></h2>
          <p>
            Seven specialised systems, one central Orchestrator. SISM turns every question into a
            planned, grounded and validated response, and plugs directly into CPIE.
          </p>
        </div>

        <div className="sx-grid3">
          <div className="sx-p">
            <small>What it is</small>
            <h3>A series, not a single prompt.</h3>
            <p>Understanding, memory, knowledge, planning, style and generation are separate systems with clear contracts between them.</p>
          </div>
          <div className="sx-p">
            <small>Why it exists</small>
            <h3>So answers are engineered.</h3>
            <p>One monolithic prompt guesses. Modular systems can be inspected, improved and validated one at a time.</p>
          </div>
          <div className="sx-p">
            <small>How it works</small>
            <h3>Structured data, end to end.</h3>
            <p>The Orchestrator passes typed objects between systems, runs independent ones in parallel and gates the result with a Validator.</p>
          </div>
        </div>

        <div className="sx-board" aria-label="SISM end-to-end workflow">
          <div className="sx-top">
            <span>Live workflow · <code>“Compare mitosis and meiosis, with an example”</code></span>
            <button
              type="button"
              className="sx-play"
              onClick={() => setIsPlaying((playing) => !playing)}
              aria-pressed={isPlaying}
              disabled={reducedMotion}
            >
              {isPlaying ? "Pause" : "Play"}
            </button>
          </div>

          <div className="sx-flow">
            {FLOW_COLUMNS.map((column) => (
              <div className="sx-col" key={column.label}>
                <div className="sx-lab">{column.label}</div>
                {column.nodes.map((node) => {
                  const active = step.activeNodeIds.includes(node.id);
                  return (
                    <div
                      className={`sx-n${active ? " on" : ""}${node.className ? ` ${node.className}` : ""}`}
                      key={node.id}
                    >
                      <b>{node.index ? <i>{node.index}</i> : null}{node.title}</b>
                      <small>{node.hint}</small>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="sx-run">
            <div className="sx-steps">
              {WORKFLOW_STEPS.map((item, index) => (
                <button
                  type="button"
                  className={`sx-s${index === currentStep ? " on" : ""}`}
                  key={item.title}
                  onClick={() => { setIsPlaying(false); setCurrentStep(index); }}
                >
                  <em>0{index + 1}</em><span>{item.title}</span>
                </button>
              ))}
            </div>
            <pre className="sx-code" aria-live="polite">{highlightedJson(step.payload)}</pre>
          </div>
        </div>

        <div className="sx-ex">
          <div className="sx-tabs" role="tablist" aria-label="The seven systems">
            {SYSTEMS.map((item, index) => (
              <button
                type="button"
                className={`sx-t${index === activeSystem ? " on" : ""}`}
                key={item.name}
                role="tab"
                aria-selected={index === activeSystem}
                onClick={() => setActiveSystem(index)}
              >
                <em>0{index + 1}</em>{item.name}
              </button>
            ))}
          </div>
          <div className="sx-panel" role="tabpanel">
            <div>
              <span className="sx-tag">System 0{activeSystem + 1} of 07</span>
              <h3>{system.name}</h3>
              <p>{system.description}</p>
              <div className="sx-chips">{system.chips.map((chip) => <span className="sx-chip" key={chip}>{chip}</span>)}</div>
            </div>
            <SystemVisual key={system.visual} visual={system.visual} />
          </div>
        </div>

        <div className="sx-bot">
          <div className="sx-card">
            <span className="sx-tag">Deterministic validation</span>
            <h3>The Validator is not another model.</h3>
            <p>Rule-based checks gate every response before it leaves SISM. The same input always gets the same verdict.</p>
            <ul className="sx-checks">
              <li>Schema matches the response plan<b>pass</b></li>
              <li>Claims map to retrieved evidence<b>pass</b></li>
              <li>Format and length constraints<b>pass</b></li>
              <li>Language matches the request<b>pass</b></li>
            </ul>
          </div>
          <div className="sx-card">
            <span className="sx-tag">Integration</span>
            <h3>SISM inside CPIE.</h3>
            <p>CPIE owns the learning context. SISM owns the intelligence pipeline.</p>
            <div className="sx-link">
              <div className="sx-n"><b>CPIE</b><small>subjects · materials · progress</small></div>
              <div className="mid">grounded context →<br />← structured response</div>
              <div className="sx-n on"><b>SISM</b><small>7 systems · Orchestrator</small></div>
            </div>
            <ul className="sx-checks">
              <li>Subject materials feed Knowledge and Context<b>in</b></li>
              <li>Progress signals feed Memory and Personality<b>in</b></li>
              <li>Validated responses return to the tutor<b>out</b></li>
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

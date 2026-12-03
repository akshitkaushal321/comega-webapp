"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Check, ChevronRight } from "lucide-react";

export interface StepsFlowchartStep {
  title: string;
  subSteps: string[];
  /** Flowchart nodes highlighted while this step runs. */
  nodeIds: string[];
}

export const DEFAULT_TUTOR_STEPS: StepsFlowchartStep[] = [
  { title: "Sawaal samjho", subSteps: ["Question padho", "Language pehchano", "Asli intent nikalo"], nodeIds: ["question", "intent"] },
  { title: "Decide karo", subSteps: ["Kya latest info chahiye?", "Search chahiye ya nahi"], nodeIds: ["decision"] },
  { title: "Info jama karo", subSteps: ["Web search chalao", "Sources compare karo", "Zaroori facts chuno"], nodeIds: ["web", "knowledge"] },
  { title: "Jawab likho", subSteps: ["Structure banao", "Draft likho", "Final check"], nodeIds: ["response"] },
];

/** Animated tutor reasoning card. Keep the editable content in one `steps` array. */
export function StepsFlowchart({ steps = DEFAULT_TUTOR_STEPS, title = "Comega soch raha hai…" }: {
  steps?: StepsFlowchartStep[];
  title?: string;
}) {
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(-1);
  const [highlighted, setHighlighted] = useState(-1);
  const [completed, setCompleted] = useState(0);
  const [running, setRunning] = useState(false);
  const runToken = useRef(0);
  const stepsRef = useRef(steps);
  const markerId = `steps-flow-arrow-${useId().replace(/:/g, "")}`;

  const run = useCallback(async () => {
    const token = ++runToken.current;
    const runSteps = stepsRef.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setRunning(true);
    setActive(-1); setOpen(-1); setHighlighted(-1); setCompleted(0);
    for (let i = 0; i < runSteps.length; i++) {
      if (token !== runToken.current) return;
      setActive(i); setOpen(i);
      for (let j = 0; j < runSteps[i].subSteps.length; j++) {
        setHighlighted(j);
        await new Promise((resolve) => window.setTimeout(resolve, reduced ? 0 : 650));
        if (token !== runToken.current) return;
      }
      setActive(-1); setOpen(-1); setHighlighted(-1);
      setCompleted(i + 1);
    }
    setRunning(false);
  }, []);

  useEffect(() => { stepsRef.current = steps; }, [steps]);

  useEffect(() => {
    void run();
    const tokenRef = runToken;
    return () => { tokenRef.current++; };
  }, [run]);

  const statusFor = (id: string) => {
    const owner = steps.findIndex((step) => step.nodeIds.includes(id));
    return owner < 0 ? "" : owner === active ? "is-active" : owner < completed ? "is-done" : "";
  };

  return (
    <section className="steps-flow" aria-label="Tutor reasoning steps">
      <header className="steps-flow__header">
        <h2>{title}</h2>
        <button type="button" className="steps-flow__run" onClick={() => void run()} disabled={running}>Run again</button>
      </header>
      <div className="steps-flow__list">
        {steps.map((step, i) => {
          const done = i < completed;
          const isActive = active === i;
          const expanded = open === i;
          return <article key={`${i}-${step.title}`} className={`steps-flow__step${isActive ? " is-active" : ""}${done ? " is-done" : ""}${expanded ? " is-open" : ""}`}>
            <button type="button" className="steps-flow__toggle" aria-expanded={expanded} onClick={() => setOpen(expanded ? -1 : i)}>
              <span className="steps-flow__number">{done ? <Check size={14} strokeWidth={2.5} /> : i + 1}</span>
              <span>{step.title}</span><ChevronRight className="steps-flow__chevron" size={17} aria-hidden="true" />
            </button>
            <div className="steps-flow__body"><div><ul>{step.subSteps.map((item, j) => <li key={item} className={isActive && highlighted === j ? "is-current" : ""}>{item}</li>)}</ul></div></div>
          </article>;
        })}
      </div>
      <div className="steps-flow__chart">
        <h3>Flowchart</h3>
        <svg viewBox="0 0 560 430" role="img" aria-label="Question flows through intent and search decisions into a response">
          <defs><marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="var(--sf-muted)" /></marker></defs>
          <path className="steps-flow__edge" d="M280 50V80" markerEnd={`url(#${markerId})`}/><path className="steps-flow__edge" d="M280 120V150" markerEnd={`url(#${markerId})`}/>
          <path className="steps-flow__edge" d="M200 185H110V270" markerEnd={`url(#${markerId})`}/><path className="steps-flow__edge" d="M360 185H450V270" markerEnd={`url(#${markerId})`}/>
          <path className="steps-flow__edge" d="M110 310V390H200" markerEnd={`url(#${markerId})`}/><path className="steps-flow__edge" d="M450 310V390H360" markerEnd={`url(#${markerId})`}/>
          <text className="steps-flow__label" x="150" y="177">Haan</text><text className="steps-flow__label" x="395" y="177">Nahi</text>
          <g className={`steps-flow__node ${statusFor("question")}`}><rect x="200" y="10" width="160" height="40" rx="10"/><text x="280" y="30">Question</text></g>
          <g className={`steps-flow__node ${statusFor("intent")}`}><rect x="200" y="80" width="160" height="40" rx="10"/><text x="280" y="100">Intent samjho</text></g>
          <g className={`steps-flow__node ${statusFor("decision")}`}><polygon points="280,150 360,185 280,220 200,185"/><text x="280" y="185">Search?</text></g>
          <g className={`steps-flow__node ${statusFor("web")}`}><rect x="40" y="270" width="140" height="40" rx="10"/><text x="110" y="290">Web search</text></g>
          <g className={`steps-flow__node ${statusFor("knowledge")}`}><rect x="380" y="270" width="140" height="40" rx="10"/><text x="450" y="290">Apna knowledge</text></g>
          <g className={`steps-flow__node ${statusFor("response")}`}><rect x="200" y="370" width="160" height="40" rx="10"/><text x="280" y="390">Response likho</text></g>
        </svg>
      </div>
    </section>
  );
}

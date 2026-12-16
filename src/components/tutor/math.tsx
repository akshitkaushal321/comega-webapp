"use client";

/**
 * KaTeX rendering for the tutor.
 *
 * KaTeX (~270 KB) is loaded lazily on the first formula the student actually
 * sees, so answers without maths never pay for it. Until the engine is ready
 * the raw TeX is shown in the existing mono style, which keeps streaming
 * answers readable and avoids layout shift (KaTeX's own metrics are close).
 *
 * `trust: false` keeps \href and friends out of the output, and
 * `throwOnError: false` means a malformed formula renders in the error colour
 * instead of breaking the message.
 */

import { useEffect, useMemo, useState } from "react";
import "katex/dist/katex.min.css";

interface KatexLike {
  renderToString(tex: string, options: Record<string, unknown>): string;
}

let engine: KatexLike | null = null;
let enginePromise: Promise<KatexLike | null> | null = null;
const renderCache = new Map<string, string>();
const MAX_CACHE = 200;

function loadEngine(): Promise<KatexLike | null> {
  if (engine) return Promise.resolve(engine);
  if (!enginePromise) {
    enginePromise = import("katex")
      .then((module) => {
        const candidate = (module as unknown as { default?: KatexLike }).default ?? (module as unknown as KatexLike);
        engine = typeof candidate?.renderToString === "function" ? candidate : null;
        return engine;
      })
      .catch(() => null);
  }
  return enginePromise;
}

function renderTeX(katex: KatexLike, tex: string, displayMode: boolean): string | null {
  const key = `${displayMode ? "D" : "I"}:${tex}`;
  const cached = renderCache.get(key);
  if (cached) return cached;
  try {
    const html = katex.renderToString(tex, {
      displayMode,
      throwOnError: false,
      strict: "ignore",
      trust: false,
      output: "html",
      errorColor: "#FF8FB8",
    });
    if (renderCache.size > MAX_CACHE) renderCache.clear();
    renderCache.set(key, html);
    return html;
  } catch {
    return null;
  }
}

function useTeX(tex: string, displayMode: boolean): string | null {
  const source = useMemo(() => tex.trim(), [tex]);
  // The second slot triggers a re-render once the lazy-loaded engine resolves.
  const [, setEngineReady] = useState(engine !== null);

  useEffect(() => {
    // If the engine is already loaded there is nothing to await — the render
    // path below typesets synchronously. Only kick off an async load when it
    // is not available yet. setEngineReady is only called inside the promise
    // callback, never synchronously in the effect body.
    if (engine) return;
    let alive = true;
    loadEngine().then((katex) => {
      if (!alive || !katex) return;
      setEngineReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!source) return null;
  if (engine) return renderTeX(engine, source, displayMode);
  return null;
}

/**
 * Guards against currency and other dollar pairs being typeset as maths:
 * "$5 and $10" must stay text. A pair only counts as a formula when it carries
 * an actual TeX signal.
 */
export { looksLikeMath } from "@/lib/ai/math-format";

/** Display equation: centred, subtly framed, horizontally scrollable on narrow screens. */export function MathBlock({ tex }: { tex: string }) {
  const source = tex.trim();
  const html = useTeX(source, true);

  if (html) {
    return (
      <div className="cm-math-display" role="math" aria-label={source}>
        <span className="cm-equation-box" dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    );
  }

  return (
    <div
      className="my-3 overflow-x-auto rounded-[10px] border border-white/[0.05] bg-white/[0.015] px-4 py-3 font-mono text-[13.5px] text-[#E4E4E7]"
      role="math"
      aria-label={source}
    >
      {source}
    </div>
  );
}

/** Inline formula inside a sentence; keeps the line height stable. */
export function InlineMath({ tex }: { tex: string }) {
  const source = tex.trim();
  const html = useTeX(source, false);

  if (!html) {
    return (
      <code className="cm-math-inline font-mono text-[0.85em] text-[#E4E4E7]">
        {source}
      </code>
    );
  }

  return (
    <span
      role="math"
      aria-label={source}
      className="cm-math-inline inline align-baseline text-[1em]"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

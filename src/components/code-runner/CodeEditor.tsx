"use client";

import { useMemo, useRef, type KeyboardEvent } from "react";
import { splitTokensByLine, tokenize, TOKEN_COLORS } from "@/lib/highlight";
import { useRunnerStore } from "./runner-store";

/**
 * Directly editable code editor with line numbers, syntax highlighting matching
 * chat code blocks, synchronized scroll, and Tab = 4 spaces.
 */
export function CodeEditor() {
  const { code, language, setCode } = useRunnerStore();
  const preRef = useRef<HTMLPreElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const lines = useMemo(
    () => splitTokensByLine(tokenize(code, language)),
    [code, language]
  );

  const gutterDigits = Math.max(2, String(lines.length).length);
  const gutterPx = gutterDigits * 9 + 24;

  const syncScroll = () => {
    if (!textareaRef.current || !preRef.current) return;
    preRef.current.scrollTop = textareaRef.current.scrollTop;
    preRef.current.scrollLeft = textareaRef.current.scrollLeft;
  };

  const handleTab = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Tab") return;
    event.preventDefault();
    const target = event.currentTarget;
    const start = target.selectionStart;
    const end = target.selectionEnd;
    const next = `${code.slice(0, start)}    ${code.slice(end)}`;
    setCode(next);
    requestAnimationFrame(() => {
      target.selectionStart = start + 4;
      target.selectionEnd = start + 4;
    });
  };

  return (
    <div className="cr-editor-wrap relative flex-1 min-h-[140px] overflow-hidden bg-[#141416]">
      <pre
        ref={preRef}
        aria-hidden="true"
        className="cr-code-layer pointer-events-none absolute inset-0 m-0 overflow-hidden py-3.5 pr-4 text-[13px] leading-[1.7] text-[#D6D6DB] [tab-size:4] whitespace-pre"
        style={{
          fontFamily: "var(--font-mono)",
          paddingLeft: gutterPx + 12,
        }}
      >
        <div
          aria-hidden="true"
          className="absolute left-0 top-0 bottom-0 select-none border-r border-white/[0.06] bg-white/[0.015] py-3.5 text-right text-[12px] leading-[1.7] text-[#52525B]"
          style={{ width: gutterPx, paddingRight: 10 }}
        >
          {lines.map((_, idx) => (
            <div key={idx}>{idx + 1}</div>
          ))}
        </div>
        <code className="block font-mono whitespace-pre">
          {lines.map((lineTokens, lineIdx) => (
            <span key={lineIdx} style={{ display: "block", minHeight: "1.7em" }}>
              {lineTokens.length === 0
                ? "\u200B"
                : lineTokens.map((tok, tokIdx) =>
                    tok.type === "plain" ? (
                      tok.text
                    ) : (
                      <span
                        key={tokIdx}
                        style={{ color: TOKEN_COLORS[tok.type] }}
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

      <textarea
        ref={textareaRef}
        className="cr-textarea-layer absolute inset-0 h-full w-full resize-none bg-transparent py-3.5 pr-4 text-[13px] leading-[1.7] text-transparent caret-[#F3F4F6] selection:bg-white/20 focus:outline-none [tab-size:4] whitespace-pre overflow-auto"
        style={{
          fontFamily: "var(--font-mono)",
          paddingLeft: gutterPx + 12,
        }}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        aria-label="Code editor"
        value={code}
        onChange={(event) => setCode(event.target.value)}
        onScroll={syncScroll}
        onKeyDown={handleTab}
      />
    </div>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, Copy, Loader2, Play, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CodeEditor } from "./CodeEditor";
import { OutputTab } from "./OutputTab";
import { cancelActiveExecution, executeCode } from "./workers";
import { languageLabelForRunner, useRunnerStore } from "./runner-store";

export function CodeRunnerPanel() {
  const store = useRunnerStore();
  const {
    open,
    code,
    language,
    languageSupported,
    rawLanguage,
    stdin,
    inputOpen,
    running,
    width,
    closeRunner,
    setStdin,
    setInputOpen,
    setOutput,
    setRunning,
    setWidth,
  } = store;

  const [copied, setCopied] = useState(false);
  const [outputRatio, setOutputRatio] = useState(0.35);
  const panelRef = useRef<HTMLElement | null>(null);
  const draggingWidth = useRef(false);
  const draggingSplit = useRef(false);
  const runSeqRef = useRef(0);

  const run = useCallback(async () => {
    if (!languageSupported) return;
    if (running) {
      cancelActiveExecution();
    }
    const seq = ++runSeqRef.current;
    setRunning(true);
    setOutput(null);
    try {
      const result = await executeCode(language, code, stdin);
      if (runSeqRef.current !== seq) return;
      const ok = !result.error && !result.stderr && !result.compileOutput;
      setOutput({
        stdout: result.stdout,
        stderr: result.stderr,
        compileOutput: result.compileOutput,
        ok,
        runtimeMs: result.runtimeMs,
        memoryKb: result.memoryKb,
        error: result.error,
      });
    } catch (error) {
      if (runSeqRef.current !== seq) return;
      const message = error instanceof Error ? error.message : String(error);
      if (message === "Execution cancelled") return;
      setOutput({
        stdout: "",
        stderr: "",
        ok: false,
        error: message,
      });
    } finally {
      if (runSeqRef.current === seq) {
        setRunning(false);
      }
    }
  }, [running, languageSupported, language, code, stdin, setRunning, setOutput]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        void run();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, run]);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      if (draggingWidth.current) {
        setWidth(window.innerWidth - event.clientX);
      } else if (draggingSplit.current && panelRef.current) {
        const rect = panelRef.current.getBoundingClientRect();
        const fromBottom = rect.bottom - event.clientY;
        const ratio = Math.max(0.18, Math.min(0.65, fromBottom / Math.max(1, rect.height)));
        setOutputRatio(ratio);
      }
    };
    const onUp = () => {
      draggingWidth.current = false;
      draggingSplit.current = false;
      document.body.style.userSelect = "";
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [setWidth]);

  if (!open) return null;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard may be blocked in restricted contexts
    }
  };

  return (
    <aside
      ref={panelRef}
      className="cr-runner border-l border-white/[0.07] bg-[#101012] text-[#F3F4F6]"
      style={{ width }}
      aria-label="Code Runner"
    >
      {/* Left-edge drag resizer */}
      <div
        className="cr-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize Code Runner"
        onPointerDown={(event) => {
          event.preventDefault();
          draggingWidth.current = true;
          document.body.style.userSelect = "none";
        }}
      />

      {/* 1. Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.07] px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[13px] font-semibold tracking-tight text-[#F3F4F6]">
            Code Runner
          </span>
          <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 font-mono text-[11px] text-[#A1A1AA]">
            {languageSupported ? languageLabelForRunner(language) : rawLanguage}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void copyCode()}
            title={copied ? "Copied!" : "Copy code"}
            aria-label={copied ? "Code copied" : "Copy code"}
            className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium text-[#A1A1AA] transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[#7FD1C8]" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
          <button
            type="button"
            onClick={closeRunner}
            title="Close Code Runner"
            aria-label="Close Code Runner"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#A1A1AA] transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 2. Editor */}
      <CodeEditor />

      {/* 3. Toolbar row: [Run] ... [Input toggle] */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-white/[0.07] bg-[#141416] px-3.5 py-2">
        <div className="flex items-center gap-2.5">
          {languageSupported && (
            <>
              <Button
                type="button"
                size="sm"
                onClick={() => void run()}
                disabled={running}
                className="h-8 rounded-lg bg-white px-3 text-[12px] font-semibold text-[#121212] hover:bg-white/90 disabled:opacity-50"
              >
                {running ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" />
                )}
                <span>{running ? "Running" : "Run"}</span>
              </Button>
              <span className="hidden sm:inline-block rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-[#71717A]">
                Ctrl ↵
              </span>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setInputOpen(!inputOpen)}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium text-[#A1A1AA] transition-colors hover:bg-white/[0.06] hover:text-white"
        >
          {inputOpen ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          <span>{inputOpen ? "Hide input" : "Add input"}</span>
        </button>
      </div>

      {/* 4. Input (stdin) textarea when expanded */}
      {inputOpen && (
        <div className="shrink-0 border-t border-white/[0.06] bg-[#121214] px-3.5 py-2.5">
          <label
            htmlFor="cr-stdin-input"
            className="mb-1.5 block text-[11px] font-medium text-[#9CA3AF]"
          >
            Input (stdin)
          </label>
          <textarea
            id="cr-stdin-input"
            rows={3}
            value={stdin}
            onChange={(event) => setStdin(event.target.value)}
            placeholder="One input per line"
            className="w-full resize-y rounded-lg border border-white/[0.08] bg-[#0c0c0e] px-2.5 py-2 font-mono text-[12px] leading-relaxed text-[#E4E4E7] placeholder:text-[#52525B] focus:border-white/25 focus:outline-none"
          />
        </div>
      )}

      {/* Horizontal split resizer between Editor/Input and Output */}
      <div
        className="h-1.5 shrink-0 cursor-row-resize border-t border-white/[0.07] bg-[#141416] transition-colors hover:bg-white/[0.12]"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize output pane"
        onPointerDown={(event) => {
          event.preventDefault();
          draggingSplit.current = true;
          document.body.style.userSelect = "none";
        }}
      />

      {/* 5. Output area (~35% default height, resizable) */}
      <div className="shrink-0 overflow-hidden" style={{ height: `${Math.round(outputRatio * 100)}%` }}>
        <OutputTab />
      </div>
    </aside>
  );
}

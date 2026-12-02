"use client";

import { useRunnerStore } from "./runner-store";

function formatMemory(memoryKb?: number | null): string | null {
  if (typeof memoryKb !== "number" || !Number.isFinite(memoryKb) || memoryKb <= 0) {
    return null;
  }
  if (memoryKb >= 1024) {
    return `${(memoryKb / 1024).toFixed(1)} MB`;
  }
  return `${Math.round(memoryKb)} KB`;
}

export function OutputTab() {
  const { output, running, clearOutput } = useRunnerStore();
  const memText = formatMemory(output?.memoryKb);

  return (
    <div className="flex h-full flex-col bg-[#0c0c0e]">
      <div className="flex items-center justify-between border-b border-white/[0.06] px-3.5 py-2">
        <div className="flex items-center gap-2 text-[11px] font-medium text-[#9CA3AF]">
          <span>Output</span>
          {output?.runtimeMs !== undefined && (
            <span className="text-[#71717A]">
              · Ran in {Math.round(output.runtimeMs)} ms{memText ? ` · ${memText}` : ""}
            </span>
          )}
        </div>
        {output && (
          <button
            type="button"
            onClick={clearOutput}
            className="rounded-md px-2 py-0.5 text-[11px] text-[#9CA3AF] transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            Clear
          </button>
        )}
      </div>

      <div
        className="flex-1 overflow-auto px-3.5 py-3 text-[12.5px] leading-[1.65]"
        style={{ fontFamily: "var(--font-mono)" }}
      >
        {running ? (
          <span className="text-[#71717A]">Running…</span>
        ) : !output ? (
          <span className="text-[#71717A]">Press Run or Ctrl+Enter to execute.</span>
        ) : (
          <div className="space-y-2">
            {output.compileOutput && (
              <pre className="m-0 whitespace-pre-wrap break-words text-rose-400">
                {output.compileOutput}
              </pre>
            )}
            {output.stdout && (
              <pre className="m-0 whitespace-pre-wrap break-words text-[#E4E4E7]">
                {output.stdout}
              </pre>
            )}
            {output.stderr && (
              <pre className="m-0 whitespace-pre-wrap break-words text-rose-400">
                {output.stderr}
              </pre>
            )}
            {output.error && (
              <pre className="m-0 whitespace-pre-wrap break-words text-rose-400">
                {output.error}
              </pre>
            )}
            {!output.compileOutput && !output.stdout && !output.stderr && !output.error && (
              <span className="text-[#71717A]">(no output)</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

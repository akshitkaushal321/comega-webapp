"use client";

/**
 * Minimal store for the Code Runner side panel. The provider is mounted in
 * the workspace layout; only the AI Tutor page renders the panel, opened from
 * supported assistant code blocks.
 */

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { resolveLanguage } from "@/lib/highlight";

export type RunnerLanguage = "python" | "javascript" | "typescript" | "java" | "cpp" | "go";

export const RUNNER_SUPPORTED_LANGUAGES = new Set<string>([
  "python",
  "javascript",
  "typescript",
  "java",
  "cpp",
  "go",
]);

export const LANGUAGES: Array<{ id: RunnerLanguage; label: string; ext: string }> = [
  { id: "python", label: "Python", ext: "py" },
  { id: "javascript", label: "JavaScript", ext: "js" },
  { id: "typescript", label: "TypeScript", ext: "ts" },
  { id: "java", label: "Java", ext: "java" },
  { id: "cpp", label: "C++", ext: "cpp" },
  { id: "go", label: "Go", ext: "go" },
];

export interface RunnerOutput {
  stdout: string;
  stderr: string;
  ok: boolean;
  runtimeMs?: number;
  error?: string;
}

export function languageLabelForRunner(language: RunnerLanguage): string {
  return LANGUAGES.find((item) => item.id === language)?.label ?? language;
}

export function runnerLanguage(label: string, code: string): RunnerLanguage {
  const resolved = resolveLanguage(label, code);
  if (
    resolved === "python" ||
    resolved === "javascript" ||
    resolved === "typescript" ||
    resolved === "java" ||
    resolved === "cpp" ||
    resolved === "go"
  ) {
    return resolved;
  }
  if (/\b(def|import|from)\s/.test(code)) return "python";
  return "javascript";
}

export function codeNeedsInput(code: string): boolean {
  return /\b(input|readline|prompt)\s*\(/.test(code);
}

interface RunnerStore {
  open: boolean;
  code: string;
  language: RunnerLanguage;
  stdin: string;
  inputOpen: boolean;
  output: RunnerOutput | null;
  running: boolean;
  width: number;
  openRunner: (code: string, language?: string) => void;
  closeRunner: () => void;
  setCode: (code: string) => void;
  setStdin: (stdin: string) => void;
  setInputOpen: (open: boolean) => void;
  setOutput: (output: RunnerOutput | null) => void;
  clearOutput: () => void;
  setRunning: (running: boolean) => void;
  setWidth: (width: number) => void;
}

const RunnerContext = createContext<RunnerStore | null>(null);

function readWidth(): number {
  try {
    const raw = window.localStorage.getItem("comega-runner-width");
    const value = raw ? Number(raw) : NaN;
    return Number.isFinite(value) ? Math.max(360, Math.min(900, value)) : 500;
  } catch {
    return 500;
  }
}

export function CodeRunnerProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [language, setLanguage] = useState<RunnerLanguage>("python");
  const [stdin, setStdin] = useState("");
  const [inputOpen, setInputOpen] = useState(false);
  const [output, setOutput] = useState<RunnerOutput | null>(null);
  const [running, setRunning] = useState(false);
  const [width, setWidthState] = useState(500);

  const openRunner = useCallback((nextCode: string, label?: string) => {
    setCode(nextCode);
    if (label) setLanguage(runnerLanguage(label, nextCode));
    setStdin("");
    setInputOpen(codeNeedsInput(nextCode));
    setOutput(null);
    setOpen(true);
    setWidthState(readWidth());
  }, []);

  const closeRunner = useCallback(() => setOpen(false), []);
  const clearOutput = useCallback(() => setOutput(null), []);

  const setWidth = useCallback((value: number) => {
    const clamped = Math.max(360, Math.min(900, value));
    setWidthState(clamped);
    try {
      window.localStorage.setItem("comega-runner-width", String(clamped));
    } catch {
      // Storage can be blocked (private mode); resizing still works in-memory.
    }
  }, []);

  const value = useMemo<RunnerStore>(
    () => ({
      open,
      code,
      language,
      stdin,
      inputOpen,
      output,
      running,
      width,
      openRunner,
      closeRunner,
      setCode,
      setStdin,
      setInputOpen,
      setOutput,
      clearOutput,
      setRunning,
      setWidth,
    }),
    [
      open,
      code,
      language,
      stdin,
      inputOpen,
      output,
      running,
      width,
      openRunner,
      closeRunner,
      clearOutput,
      setWidth,
    ]
  );

  return <RunnerContext.Provider value={value}>{children}</RunnerContext.Provider>;
}

export function useRunnerStore(): RunnerStore {
  const store = useContext(RunnerContext);
  if (!store) throw new Error("useRunnerStore must be used inside CodeRunnerProvider");
  return store;
}

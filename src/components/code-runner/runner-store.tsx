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
import {
  codeNeedsInput,
  getRunnerLanguageSpec,
  normalizeRunnerLanguage,
  RUNNER_LANGUAGES,
  RUNNER_SUPPORTED_LANGUAGES,
  type RunnerLanguage,
} from "@/lib/code-runner/languages";
import { cancelActiveExecution } from "./workers";

export { RUNNER_SUPPORTED_LANGUAGES, codeNeedsInput, type RunnerLanguage };

export const LANGUAGES = RUNNER_LANGUAGES;

export interface RunnerOutput {
  stdout: string;
  stderr: string;
  compileOutput?: string;
  ok: boolean;
  runtimeMs?: number;
  memoryKb?: number | null;
  error?: string;
}

export function languageLabelForRunner(language: RunnerLanguage | string): string {
  return getRunnerLanguageSpec(language)?.label ?? language;
}

export function runnerLanguage(label: string, code: string): RunnerLanguage | null {
  const direct = normalizeRunnerLanguage(label);
  if (direct) return direct;
  const resolved = resolveLanguage(label, code);
  const fromResolved = normalizeRunnerLanguage(resolved);
  if (fromResolved) return fromResolved;
  if (label.trim()) return null;
  if (/\b(def|import|from)\s/.test(code)) return "python";
  return "javascript";
}

interface RunnerStore {
  open: boolean;
  code: string;
  language: RunnerLanguage;
  languageSupported: boolean;
  rawLanguage: string;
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
  const [languageSupported, setLanguageSupported] = useState(true);
  const [rawLanguage, setRawLanguage] = useState("python");
  const [stdin, setStdin] = useState("");
  const [inputOpen, setInputOpen] = useState(false);
  const [output, setOutput] = useState<RunnerOutput | null>(null);
  const [running, setRunning] = useState(false);
  const [width, setWidthState] = useState(500);

  const openRunner = useCallback((nextCode: string, label?: string) => {
    cancelActiveExecution();
    setRunning(false);
    setCode(nextCode);
    const detected = runnerLanguage(label ?? "", nextCode);
    if (detected) {
      setLanguage(detected);
      setLanguageSupported(true);
      setRawLanguage(detected);
    } else {
      setLanguage("python");
      setLanguageSupported(false);
      setRawLanguage(label?.trim() || "text");
    }
    setStdin("");
    setInputOpen(codeNeedsInput(nextCode));
    setOutput(null);
    setOpen(true);
    setWidthState(readWidth());
  }, []);

  const closeRunner = useCallback(() => {
    cancelActiveExecution();
    setRunning(false);
    setOpen(false);
  }, []);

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
      languageSupported,
      rawLanguage,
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
      languageSupported,
      rawLanguage,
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

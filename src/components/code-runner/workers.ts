import { codeNeedsInput, type RunnerLanguage } from "../../lib/code-runner/languages.ts";
import type { ServerRunStatus } from "../../lib/code-runner/server-runner.ts";
import { getApiAuthHeaders } from "../../lib/api-auth-client.ts";

export interface ExecutionResult {
  stdout: string;
  stderr: string;
  compileOutput?: string;
  status?: ServerRunStatus;
  error?: string;
  result?: string | null;
  runtimeMs?: number;
  memoryKb?: number | null;
}

const EXEC_TIMEOUT_MS = 5000;
const PYODIDE_LOAD_TIMEOUT_MS = 30000;
const SERVER_FETCH_TIMEOUT_MS = 18000;
export const WAITING_FOR_INPUT_MSG =
  "This program is waiting for input. Add it in the Input box and run again.";

// Reusable browser workers (terminated only on timeout or explicit cancel)
let pythonWorker: Worker | null = null;
let jsWorker: Worker | null = null;
let activeAbortController: AbortController | null = null;
let activeReject: ((reason?: unknown) => void) | null = null;
let activeWorkerLang: "python" | "javascript" | null = null;

function terminateWorkerPool(lang: "python" | "javascript") {
  if (lang === "python" && pythonWorker) {
    pythonWorker.terminate();
    pythonWorker = null;
  } else if (lang === "javascript" && jsWorker) {
    jsWorker.terminate();
    jsWorker = null;
  }
}

function getOrCreateWorker(lang: "python" | "javascript"): Worker {
  if (lang === "python") {
    if (!pythonWorker) {
      pythonWorker = new Worker("/code-runner/workers/python.js");
    }
    return pythonWorker;
  }
  if (!jsWorker) {
    jsWorker = new Worker("/code-runner/workers/javascript.js");
  }
  return jsWorker;
}

/** Cancel any in-flight browser worker or /api/run request. */
export function cancelActiveExecution(): void {
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
  if (activeWorkerLang) {
    terminateWorkerPool(activeWorkerLang);
    activeWorkerLang = null;
  }
  if (activeReject) {
    const reject = activeReject;
    activeReject = null;
    reject(new Error("Execution cancelled"));
  }
}

/**
 * Deterministic TypeScript-to-JavaScript stripper for running TS snippets
 * inside the browser JS Web Worker without altering string literals or indexing.
 */
export function stripTypeScriptTypes(source: string): string {
  return source
    .replace(/^\s*import\s+type\s+[^;]+;\s*$/gm, "")
    .replace(
      /^\s*(?:export\s+)?(?:interface|type)\s+[A-Za-z_$][\w$]*(?:<[^>]*>)?\s*(?:=\s*[\s\S]*?;|extends\s+[^{]+\{[\s\S]*?\}|\{[\s\S]*?\})/gm,
      ""
    )
    .replace(/\b(public|private|protected|readonly|abstract|override)\s+/g, "")
    .replace(/([A-Za-z_$][\w$]*)\s*<[^>()\n;]+>\s*\(/g, "$1(")
    .replace(/(\b(?:const|let|var)\s+[A-Za-z_$][\w$]*)\s*:\s*[A-Za-z_$][\w$<>\[\]|&.,\s]*(?=\s*=)/g, "$1")
    .replace(/([A-Za-z_$][\w$]*)\s*\??:\s*[A-Za-z_$][\w$<>\[\]|&.\s]*(?=[,)=;])/g, "$1")
    .replace(/\)\s*:\s*[A-Za-z_$][\w$<>\[\]|&.\s]*(?=\s*(?:\{|=>))/g, ")")
    .replace(/\s+as\s+(?:const|[A-Za-z_$][\w$<>\[\]|&.\s]*)/g, "")
    .replace(/^\s*export\s+(?=(?:const|let|var|function|async|class)\b)/gm, "");
}

/**
 * Hybrid execution:
 * - Python, JavaScript, TypeScript run in reusable browser Web Workers.
 * - All other languages run through /api/run (Judge0 on server).
 */
export async function executeCode(
  language: RunnerLanguage,
  code: string,
  stdin: string
): Promise<ExecutionResult> {
  if (language === "python") {
    return runInWorker("python", code, stdin);
  }
  if (language === "javascript") {
    return runInWorker("javascript", code, stdin);
  }
  if (language === "typescript") {
    return runInWorker("javascript", stripTypeScriptTypes(code), stdin);
  }

  const controller = new AbortController();
  activeAbortController = controller;
  const timeoutId = window.setTimeout(() => controller.abort(), SERVER_FETCH_TIMEOUT_MS);

  const started = performance.now();
  try {
    const response = await fetch("/api/run", {
      method: "POST",
      headers: await getApiAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ language, code, stdin }),
      signal: controller.signal,
    });

    const payload = (await response.json().catch(() => ({}))) as {
      stdout?: string;
      stderr?: string;
      compileOutput?: string;
      status?: ServerRunStatus;
      timeMs?: number | null;
      memoryKb?: number | null;
      error?: string;
    };

    if (!response.ok) {
      throw new Error(payload.error || "Server execution isn't configured for this language.");
    }

    const status = payload.status || "ok";
    let error: string | undefined;
    if (status === "timeout") {
      error =
        codeNeedsInput(code) && !stdin.trim()
          ? WAITING_FOR_INPUT_MSG
          : "Time limit exceeded";
    } else if (status === "memory_limit") {
      error = "Memory limit exceeded";
    } else if (status === "compile_error") {
      error = "Compilation failed";
    } else if (status === "internal_error") {
      error = "Server execution failed";
    }

    return {
      stdout: payload.stdout || "",
      stderr: payload.stderr || "",
      compileOutput: payload.compileOutput || "",
      status,
      error,
      runtimeMs:
        typeof payload.timeMs === "number"
          ? payload.timeMs
          : Math.round((performance.now() - started) * 10) / 10,
      memoryKb: typeof payload.memoryKb === "number" ? payload.memoryKb : null,
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error("Time limit exceeded");
    }
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
    if (activeAbortController === controller) {
      activeAbortController = null;
    }
  }
}

function runInWorker(
  workerLang: "python" | "javascript",
  code: string,
  stdin: string
): Promise<ExecutionResult> {
  return new Promise<ExecutionResult>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = getOrCreateWorker(workerLang);
    } catch (error) {
      reject(error);
      return;
    }

    const id = `${Date.now()}-${Math.random()}`;
    activeWorkerLang = workerLang;
    activeReject = reject;

    let loadTimer: number | null = null;
    let execTimer: number | null = null;
    let settled = false;

    const cleanup = () => {
      if (loadTimer !== null) window.clearTimeout(loadTimer);
      if (execTimer !== null) window.clearTimeout(execTimer);
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      if (activeReject === reject) activeReject = null;
      if (activeWorkerLang === workerLang) activeWorkerLang = null;
    };

    const startExecTimer = () => {
      if (execTimer !== null) return;
      execTimer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        terminateWorkerPool(workerLang);
        reject(new Error("Time limit exceeded"));
      }, EXEC_TIMEOUT_MS);
    };

    // Guard against hanging Pyodide CDN load; once worker signals "ready", switch to strict 5s exec timer.
    loadTimer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      terminateWorkerPool(workerLang);
      reject(new Error("Runtime took too long to initialize"));
    }, workerLang === "python" ? PYODIDE_LOAD_TIMEOUT_MS : EXEC_TIMEOUT_MS);

    const onMessage = (event: MessageEvent) => {
      const data = event.data || {};
      if (data.id !== id) return;
      if (data.type === "ready") {
        if (loadTimer !== null) {
          window.clearTimeout(loadTimer);
          loadTimer = null;
        }
        startExecTimer();
        return;
      }
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        stdout: String(data.stdout || ""),
        stderr: String(data.stderr || ""),
        error: data.error ? String(data.error) : undefined,
        result: data.result ?? null,
        runtimeMs: Number(data.execMs) || 0,
      });
    };

    const onError = (event: ErrorEvent) => {
      if (settled) return;
      settled = true;
      cleanup();
      terminateWorkerPool(workerLang);
      resolve({
        stdout: "",
        stderr: "",
        error: event.message || "Worker failed to start",
        runtimeMs: 0,
      });
    };

    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    worker.postMessage({ id, code, stdin });
  });
}

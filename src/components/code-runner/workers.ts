import type { RunnerLanguage } from "./runner-store";

export interface ExecutionResult {
  stdout: string;
  stderr: string;
  error?: string;
  result?: string | null;
  runtimeMs: number;
}

const TIMEOUT_MS = 5000;

function withTimeout<T>(promise: Promise<T>, terminate: () => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      terminate();
      reject(new Error("Time limit exceeded"));
    }, TIMEOUT_MS);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      }
    );
  });
}

/**
 * Lightweight deterministic TypeScript-to-JavaScript stripper for running
 * TS snippets inside the browser JS Web Worker.
 */
export function stripTypeScriptTypes(source: string): string {
  return source
    .replace(/^\s*(?:export\s+)?(?:interface|type)\s+[A-Za-z_$][\w$]*(?:<[^>]*>)?\s*(?:=\s*[^;]+;|extends\s+[^{]+\{[\s\S]*?\}|\{[\s\S]*?\})/gm, "")
    .replace(/\b(public|private|protected|readonly)\s+/g, "")
    .replace(/([A-Za-z_$][\w$]*)\s*\??:\s*[A-Za-z_$][\w$<>\[\]|\s,&]*(?=[,)=;])/g, "$1")
    .replace(/\)\s*:\s*[A-Za-z_$][\w$<>\[\]|\s,&]*(?=\s*(?:\{|=>))/g, ")")
    .replace(/\s+as\s+[A-Za-z_$][\w$<>\[\]|\s,&]*/g, "");
}

/**
 * Local execution for Python (Pyodide) and JavaScript/TypeScript (dedicated worker).
 * Other languages go through /api/run, which is the Judge0 integration point.
 */
export async function executeCode(
  language: RunnerLanguage,
  code: string,
  stdin: string
): Promise<ExecutionResult> {
  if (language === "python") {
    return runWithKillableWorker("/code-runner/workers/python.js", code, stdin);
  }
  if (language === "javascript") {
    return runWithKillableWorker("/code-runner/workers/javascript.js", code, stdin);
  }
  if (language === "typescript") {
    return runWithKillableWorker("/code-runner/workers/javascript.js", stripTypeScriptTypes(code), stdin);
  }

  const started = performance.now();
  let response: Response;
  try {
    response = await fetch("/api/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ language, code, stdin }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw error instanceof Error && error.name === "TimeoutError"
      ? new Error("Time limit exceeded")
      : error;
  }
  const payload = (await response.json().catch(() => ({}))) as {
    stdout?: string;
    stderr?: string;
    error?: string;
  };
  if (!response.ok) {
    throw new Error(payload.error || "Execution for this language needs the server runner");
  }
  return {
    stdout: payload.stdout || "",
    stderr: payload.stderr || "",
    error: payload.error,
    runtimeMs: performance.now() - started,
  };
}

/** Worker wrapper that exposes terminate() to the timeout helper. */
function runWithKillableWorker(url: string, code: string, stdin: string): Promise<ExecutionResult> {
  let worker: Worker | null = null;
  const promise = new Promise<ExecutionResult>((resolve, reject) => {
    try {
      worker = new Worker(url);
    } catch (error) {
      reject(error);
      return;
    }
    const active = worker;
    const id = `${Date.now()}-${Math.random()}`;
    const finish = (value: ExecutionResult) => {
      active.terminate();
      resolve(value);
    };
    active.onmessage = (event) => {
      const data = event.data || {};
      if (data.id !== id) return;
      finish({
        stdout: String(data.stdout || ""),
        stderr: String(data.stderr || ""),
        error: data.error ? String(data.error) : undefined,
        result: data.result ?? null,
        runtimeMs: Number(data.execMs) || 0,
      });
    };
    active.onerror = (event) => {
      finish({
        stdout: "",
        stderr: "",
        error: event.message || "Worker failed to start",
        runtimeMs: 0,
      });
    };
    active.postMessage({ id, code, stdin });
  });
  return withTimeout(promise, () => worker?.terminate());
}

import {
  getRunnerLanguageSpec,
  RUNNER_LANGUAGES,
  type RunnerLanguage,
} from "./languages.ts";

const MAX_BYTES = 100 * 1024; // 100 KB
const CPU_TIME_LIMIT_SEC = 5;
const MEMORY_LIMIT_KB = 256000;
const POLL_INTERVAL_MS = 500;
const MAX_POLL_DURATION_MS = 15000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_RUNS = 20;

export type ServerRunStatus =
  | "ok"
  | "compile_error"
  | "runtime_error"
  | "timeout"
  | "memory_limit"
  | "internal_error";

export interface ServerRunResponse {
  stdout: string;
  stderr: string;
  compileOutput: string;
  status: ServerRunStatus;
  timeMs: number | null;
  memoryKb: number | null;
}

interface Judge0Language {
  id: number;
  name: string;
}

interface Judge0SubmissionResult {
  stdout?: string | null;
  stderr?: string | null;
  compile_output?: string | null;
  message?: string | null;
  time?: string | number | null;
  memory?: number | null;
  status?: { id?: number; description?: string } | null;
}

const languageMapCache = new Map<string, Map<RunnerLanguage, number>>();
const ipRunTimestamps = new Map<string, number[]>();

function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const recent = (ipRunTimestamps.get(ip) ?? []).filter(
    (ts) => now - ts < RATE_LIMIT_WINDOW_MS
  );
  if (recent.length >= RATE_LIMIT_MAX_RUNS) {
    ipRunTimestamps.set(ip, recent);
    return false;
  }
  recent.push(now);
  ipRunTimestamps.set(ip, recent);
  return true;
}

function encodeBase64(value: string): string {
  return Buffer.from(value, "utf8").toString("base64");
}

function decodeBase64(value?: string | null): string {
  if (!value) return "";
  try {
    return Buffer.from(value, "base64").toString("utf8");
  } catch {
    return "";
  }
}

function buildJudge0Headers(): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const apiKey = process.env.JUDGE0_API_KEY?.trim();
  const apiHost = process.env.JUDGE0_API_HOST?.trim();
  const customHeader = process.env.JUDGE0_API_KEY_HEADER?.trim();

  if (apiKey) {
    const headerName = customHeader || (apiHost ? "X-RapidAPI-Key" : "X-Auth-Token");
    headers[headerName] = apiKey;
  }
  if (apiHost) {
    headers["X-RapidAPI-Host"] = apiHost;
  }
  return headers;
}

async function resolveJudge0LanguageId(
  baseUrl: string,
  headers: Record<string, string>,
  language: RunnerLanguage
): Promise<number | null> {
  let cached = languageMapCache.get(baseUrl);
  if (!cached) {
    const res = await fetch(`${baseUrl}/languages`, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`Judge0 language lookup failed (${res.status})`);
    }
    const list = (await res.json()) as Judge0Language[];
    if (!Array.isArray(list)) {
      throw new Error("Invalid Judge0 language list");
    }

    const mapped = new Map<RunnerLanguage, number>();
    for (const spec of RUNNER_LANGUAGES) {
      for (const pattern of spec.judge0Patterns) {
        const lowerPattern = pattern.toLowerCase();
        const found = list.find((entry) =>
          entry.name.toLowerCase().includes(lowerPattern)
        );
        if (found) {
          mapped.set(spec.id, found.id);
          break;
        }
      }
    }
    languageMapCache.set(baseUrl, mapped);
    cached = mapped;
  }

  return cached.get(language) ?? null;
}

function mapJudge0Status(
  result: Judge0SubmissionResult,
  stderr: string,
  compileOutput: string
): ServerRunStatus {
  const statusId = result.status?.id ?? 0;
  const desc = (result.status?.description || "").toLowerCase();

  if (statusId === 3) return "ok";
  if (statusId === 5 || desc.includes("time limit")) return "timeout";
  if (statusId === 6 || desc.includes("compilation")) return "compile_error";
  if (
    desc.includes("memory") ||
    (typeof result.memory === "number" && result.memory >= MEMORY_LIMIT_KB)
  ) {
    return "memory_limit";
  }
  if (statusId >= 7 && statusId <= 12) return "runtime_error";
  if (statusId === 13 || statusId === 14) return "internal_error";
  if (compileOutput) return "compile_error";
  if (stderr) return "runtime_error";
  return "ok";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function handleServerRun(request: Request): Promise<Response> {
  const backend = (process.env.RUNNER_BACKEND || "none").trim().toLowerCase();
  const baseUrl = (process.env.JUDGE0_URL || "").trim().replace(/\/+$/, "");
  const apiKey = (process.env.JUDGE0_API_KEY || "").trim();

  const requiresApiKey = /rapidapi\.com/i.test(baseUrl);

  if (backend !== "judge0" || !baseUrl || (requiresApiKey && !apiKey)) {
    return Response.json(
      { error: "Server execution isn't configured for this language." },
      { status: 503 }
    );
  }

  const ip = getClientIp(request);
  if (!checkRateLimit(ip)) {
    return Response.json(
      { error: "Rate limit exceeded (20 runs per minute). Please wait a moment and try again." },
      { status: 429 }
    );
  }

  let payload: { language?: unknown; code?: unknown; stdin?: unknown };
  try {
    payload = (await request.json()) as typeof payload;
  } catch {
    return Response.json({ error: "Invalid request body" }, { status: 400 });
  }

  const rawLanguage = typeof payload.language === "string" ? payload.language : "";
  const spec = getRunnerLanguageSpec(rawLanguage);
  if (!spec) {
    return Response.json({ error: "Unsupported language" }, { status: 400 });
  }

  if (typeof payload.code !== "string" || payload.code.length === 0) {
    return Response.json({ error: "Code is required" }, { status: 400 });
  }

  if (Buffer.byteLength(payload.code, "utf8") > MAX_BYTES) {
    return Response.json(
      { error: "Code exceeds the 100 KB maximum size limit" },
      { status: 400 }
    );
  }

  const stdin = typeof payload.stdin === "string" ? payload.stdin : "";
  if (Buffer.byteLength(stdin, "utf8") > MAX_BYTES) {
    return Response.json(
      { error: "Input exceeds the 100 KB maximum size limit" },
      { status: 400 }
    );
  }

  const headers = buildJudge0Headers();

  try {
    const languageId = await resolveJudge0LanguageId(baseUrl, headers, spec.id);
    if (!languageId) {
      return Response.json(
        { error: "This language is not currently available on the execution server." },
        { status: 400 }
      );
    }

    const submitRes = await fetch(
      `${baseUrl}/submissions?base64_encoded=true&wait=false`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          language_id: languageId,
          source_code: encodeBase64(payload.code),
          stdin: encodeBase64(stdin),
          cpu_time_limit: CPU_TIME_LIMIT_SEC,
          memory_limit: MEMORY_LIMIT_KB,
        }),
        signal: AbortSignal.timeout(8000),
      }
    );

    if (!submitRes.ok) {
      return Response.json(
        { error: "Code execution service is temporarily unavailable." },
        { status: 502 }
      );
    }

    const { token } = (await submitRes.json()) as { token?: string };
    if (!token) {
      return Response.json(
        { error: "Code execution service returned an invalid submission." },
        { status: 502 }
      );
    }

    const deadline = Date.now() + MAX_POLL_DURATION_MS;
    let finalResult: Judge0SubmissionResult | null = null;

    while (Date.now() < deadline) {
      await sleep(POLL_INTERVAL_MS);
      const pollRes = await fetch(
        `${baseUrl}/submissions/${encodeURIComponent(token)}?base64_encoded=true`,
        {
          method: "GET",
          headers,
          signal: AbortSignal.timeout(5000),
        }
      );

      if (!pollRes.ok) {
        return Response.json(
          { error: "Unable to retrieve execution results." },
          { status: 502 }
        );
      }

      const candidate = (await pollRes.json()) as Judge0SubmissionResult;
      const statusId = candidate.status?.id ?? 0;
      if (statusId === 1 || statusId === 2) {
        continue;
      }
      finalResult = candidate;
      break;
    }

    if (!finalResult) {
      const timeoutPayload: ServerRunResponse = {
        stdout: "",
        stderr: "",
        compileOutput: "",
        status: "timeout",
        timeMs: null,
        memoryKb: null,
      };
      return Response.json(timeoutPayload);
    }

    const stdout = decodeBase64(finalResult.stdout);
    const decodedStderr = decodeBase64(finalResult.stderr);
    const decodedMsg = decodeBase64(finalResult.message);
    const stderr = decodedStderr || (finalResult.status?.id !== 3 ? decodedMsg : "");
    const compileOutput = decodeBase64(finalResult.compile_output);
    const status = mapJudge0Status(finalResult, stderr, compileOutput);

    const timeSec =
      finalResult.time !== null && finalResult.time !== undefined
        ? Number(finalResult.time)
        : NaN;
    const timeMs = Number.isFinite(timeSec) ? Math.round(timeSec * 1000 * 10) / 10 : null;
    const memoryKb =
      typeof finalResult.memory === "number" && Number.isFinite(finalResult.memory)
        ? finalResult.memory
        : null;

    const responsePayload: ServerRunResponse = {
      stdout,
      stderr,
      compileOutput,
      status,
      timeMs,
      memoryKb,
    };
    return Response.json(responsePayload);
  } catch {
    return Response.json(
      { error: "Server execution failed. Please try again." },
      { status: 502 }
    );
  }
}

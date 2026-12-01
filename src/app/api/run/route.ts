import { NextResponse } from "next/server";

/**
 * Server runner stub. Python and JavaScript execute in browser workers;
 * Java / C++ / Go are forwarded here. Wire JUDGE0_URL (+ optional
 * JUDGE0_API_KEY) to enable real execution.
 */
const JUDGE0_LANGUAGE_IDS: Record<string, number> = {
  java: 62,
  cpp: 54,
  go: 60,
};

function encode(value: string): string {
  return Buffer.from(value, "utf8").toString("base64");
}

export async function POST(request: Request) {
  const endpoint = process.env.JUDGE0_URL || process.env.JUDGE0_API_KEY;
  if (!endpoint) {
    return NextResponse.json(
      { error: "Execution for this language needs the server runner" },
      { status: 503 }
    );
  }

  let payload: { language?: string; code?: string; stdin?: string };
  try {
    payload = (await request.json()) as typeof payload;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const language = String(payload.language || "");
  const languageId = JUDGE0_LANGUAGE_IDS[language];
  if (!languageId || !payload.code) {
    return NextResponse.json({ error: "Unsupported language" }, { status: 400 });
  }

  const base = process.env.JUDGE0_URL || "https://judge0-ce.p.rapidapi.com";
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (process.env.JUDGE0_API_KEY) headers["X-RapidAPI-Key"] = process.env.JUDGE0_API_KEY;

  try {
    const submission = await fetch(`${base}/submissions?base64_encoded=true&wait=true`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        language_id: languageId,
        source_code: encode(payload.code),
        stdin: encode(payload.stdin || ""),
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!submission.ok) {
      return NextResponse.json(
        { error: `Server runner returned ${submission.status}` },
        { status: 502 }
      );
    }
    const result = (await submission.json()) as {
      stdout?: string | null;
      stderr?: string | null;
      message?: string | null;
    };
    return NextResponse.json({
      stdout: result.stdout ? Buffer.from(result.stdout, "base64").toString("utf8") : "",
      stderr: result.stderr ? Buffer.from(result.stderr, "base64").toString("utf8") : result.message || "",
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Server runner unavailable" },
      { status: 502 }
    );
  }
}

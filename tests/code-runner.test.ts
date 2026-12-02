import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

import {
  codeNeedsInput,
  getRunnerLanguageSpec,
  normalizeRunnerLanguage,
  RUNNER_LANGUAGES,
} from "../src/lib/code-runner/languages.ts";
import { stripTypeScriptTypes } from "../src/components/code-runner/workers.ts";
import { handleServerRun as runPost } from "../src/lib/code-runner/server-runner.ts";

test("language registry normalizes all 15 supported languages and aliases, and rejects unsupported tags", () => {
  assert.equal(RUNNER_LANGUAGES.length, 15);

  const aliases: Array<[string, string]> = [
    ["py", "python"],
    ["python3", "python"],
    ["js", "javascript"],
    ["node", "javascript"],
    ["ts", "typescript"],
    ["c++", "cpp"],
    ["cc", "cpp"],
    ["cpp", "cpp"],
    ["cs", "csharp"],
    ["c#", "csharp"],
    ["golang", "go"],
    ["rb", "ruby"],
    ["sh", "bash"],
    ["shell", "bash"],
    ["sqlite", "sql"],
    ["java", "java"],
    ["c", "c"],
    ["rust", "rust"],
    ["kotlin", "kotlin"],
    ["swift", "swift"],
    ["php", "php"],
  ];

  for (const [input, expected] of aliases) {
    assert.equal(normalizeRunnerLanguage(input), expected, `Failed alias ${input}`);
    assert.ok(getRunnerLanguageSpec(input), `Missing spec for ${input}`);
  }

  assert.equal(normalizeRunnerLanguage("json"), null);
  assert.equal(normalizeRunnerLanguage("yaml"), null);
  assert.equal(normalizeRunnerLanguage("markdown"), null);
  assert.equal(codeNeedsInput("name = input('Name: ')"), true);
  assert.equal(codeNeedsInput("print('hello')"), false);
});

test("stripTypeScriptTypes removes TS annotations while preserving array indexing like parts[0]", () => {
  const tsCode = `
interface User {
  id: number;
  name: string;
}
function greet<T>(user: T, parts: string[]): string {
  const first: string = parts[0] as string;
  return first;
}
console.log(greet<User>({ id: 1, name: "Ada" }, ["hi", "there"]));
`;
  const jsCode = stripTypeScriptTypes(tsCode);
  assert.match(jsCode, /parts\[0\]/);
  const logs: string[] = [];
  vm.runInNewContext(jsCode, {
    console: { log: (...args: unknown[]) => logs.push(args.join(" ")) },
  });
  assert.deepEqual(logs, ["hi"]);
});

test("/api/run returns 503 when RUNNER_BACKEND is none or JUDGE0_API_KEY is missing", async () => {
  const prevBackend = process.env.RUNNER_BACKEND;
  const prevUrl = process.env.JUDGE0_URL;
  const prevKey = process.env.JUDGE0_API_KEY;
  try {
    process.env.RUNNER_BACKEND = "none";
    process.env.JUDGE0_URL = "https://judge0.example";
    process.env.JUDGE0_API_KEY = "secret-key";

    const res = await runPost(
      new Request("http://localhost/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.1" },
        body: JSON.stringify({ language: "cpp", code: "int main(){}", stdin: "" }),
      })
    );
    assert.equal(res.status, 503);
    const body = (await res.json()) as { error?: string };
    assert.equal(body.error, "Server execution isn't configured for this language.");
    assert.equal(JSON.stringify(body).includes("secret-key"), false);
  } finally {
    process.env.RUNNER_BACKEND = prevBackend;
    process.env.JUDGE0_URL = prevUrl;
    process.env.JUDGE0_API_KEY = prevKey;
  }
});

test("/api/run validates language, 100KB code/stdin limits, and executes Judge0 flow dynamically", async () => {
  const prevBackend = process.env.RUNNER_BACKEND;
  const prevUrl = process.env.JUDGE0_URL;
  const prevKey = process.env.JUDGE0_API_KEY;
  const prevFetch = globalThis.fetch;

  process.env.RUNNER_BACKEND = "judge0";
  process.env.JUDGE0_URL = "https://judge0.mock.local";
  process.env.JUDGE0_API_KEY = "super-secret-judge0-key";

  const mockLanguages = [
    { id: 50, name: "C (GCC 9.2.0)" },
    { id: 54, name: "C++ (GCC 9.2.0)" },
    { id: 62, name: "Java (OpenJDK 13.0.1)" },
    { id: 51, name: "C# (Mono 6.6.0.161)" },
    { id: 60, name: "Go (1.13.5)" },
    { id: 73, name: "Rust (1.40.0)" },
    { id: 78, name: "Kotlin (1.3.70)" },
    { id: 83, name: "Swift (5.2.3)" },
    { id: 72, name: "Ruby (2.7.0)" },
    { id: 68, name: "PHP (7.4.1)" },
    { id: 46, name: "Bash (5.0.0)" },
    { id: 82, name: "SQL (SQLite 3.27.2)" },
  ];

  let lastSubmissionBody: { language_id?: number; source_code?: string; stdin?: string } = {};
  let pollStep = 0;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const reqHeaders = (init?.headers ?? {}) as Record<string, string>;
    assert.equal(reqHeaders["X-Auth-Token"], "super-secret-judge0-key");

    if (url.endsWith("/languages")) {
      return new Response(JSON.stringify(mockLanguages), { status: 200 });
    }
    if (url.includes("/submissions?base64_encoded=true&wait=false")) {
      lastSubmissionBody = JSON.parse(String(init?.body || "{}"));
      pollStep = 0;
      return new Response(JSON.stringify({ token: "tok-123" }), { status: 201 });
    }
    if (url.includes("/submissions/tok-123")) {
      pollStep += 1;
      if (pollStep === 1) {
        return new Response(JSON.stringify({ status: { id: 2, description: "Processing" } }), {
          status: 200,
        });
      }
      const decodedStdin = Buffer.from(lastSubmissionBody.stdin || "", "base64").toString("utf8");
      const decodedSrc = Buffer.from(lastSubmissionBody.source_code || "", "base64").toString("utf8");
      if (decodedSrc.includes("COMPILE_ERR")) {
        return new Response(
          JSON.stringify({
            status: { id: 6, description: "Compilation Error" },
            compile_output: Buffer.from("error: missing ';'", "utf8").toString("base64"),
            time: "0.01",
            memory: 2048,
          }),
          { status: 200 }
        );
      }
      if (decodedSrc.includes("INFINITE_LOOP")) {
        return new Response(
          JSON.stringify({
            status: { id: 5, description: "Time Limit Exceeded" },
            time: "5.00",
            memory: 4096,
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          status: { id: 3, description: "Accepted" },
          stdout: Buffer.from(`ok:${decodedStdin}`, "utf8").toString("base64"),
          stderr: null,
          compile_output: null,
          time: "0.042",
          memory: 10240,
        }),
        { status: 200 }
      );
    }
    return new Response("Not found", { status: 404 });
  }) as typeof fetch;

  try {
    // Unsupported language -> 400
    const badLang = await runPost(
      new Request("http://localhost/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.2" },
        body: JSON.stringify({ language: "brainfuck", code: "+++" }),
      })
    );
    assert.equal(badLang.status, 400);

    // >100 KB code -> 400
    const bigCode = await runPost(
      new Request("http://localhost/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.2" },
        body: JSON.stringify({ language: "cpp", code: "a".repeat(100 * 1024 + 1) }),
      })
    );
    assert.equal(bigCode.status, 400);

    // Valid C++ stdin echo
    const okRes = await runPost(
      new Request("http://localhost/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.2" },
        body: JSON.stringify({
          language: "cpp",
          code: "int main(){return 0;}",
          stdin: "hello-stdin",
        }),
      })
    );
    assert.equal(okRes.status, 200);
    const okJson = (await okRes.json()) as {
      stdout: string;
      status: string;
      timeMs: number;
      memoryKb: number;
    };
    assert.equal(lastSubmissionBody.language_id, 54);
    assert.equal(okJson.status, "ok");
    assert.equal(okJson.stdout, "ok:hello-stdin");
    assert.equal(okJson.timeMs, 42);
    assert.equal(okJson.memoryKb, 10240);

    // Compile error
    const ceRes = await runPost(
      new Request("http://localhost/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.2" },
        body: JSON.stringify({ language: "java", code: "COMPILE_ERR" }),
      })
    );
    const ceJson = (await ceRes.json()) as { status: string; compileOutput: string };
    assert.equal(ceJson.status, "compile_error");
    assert.match(ceJson.compileOutput, /missing ';'/);

    // Timeout
    const tleRes = await runPost(
      new Request("http://localhost/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.2" },
        body: JSON.stringify({ language: "rust", code: "INFINITE_LOOP" }),
      })
    );
    const tleJson = (await tleRes.json()) as { status: string };
    assert.equal(tleJson.status, "timeout");
  } finally {
    globalThis.fetch = prevFetch;
    process.env.RUNNER_BACKEND = prevBackend;
    process.env.JUDGE0_URL = prevUrl;
    process.env.JUDGE0_API_KEY = prevKey;
  }
});

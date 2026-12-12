import test from "node:test";
import assert from "node:assert/strict";

process.env.GROQ_API_KEY = process.env.GROQ_API_KEY || "test-groq-key";
process.env.NVIDIA_API_KEY = process.env.NVIDIA_API_KEY || "test-nvidia-key";
process.env.EXA_API_KEY = process.env.EXA_API_KEY || "test-exa-key";
delete process.env.GROQ_MODEL;
delete process.env.NVIDIA_MODEL;

const {
  streamRoutedChat,
  generateRoutedChat,
  selectProviderRoute,
  AiProviderError,
} = await import("../src/lib/ai/provider-router.ts");
const { exaSearch } = await import("../src/lib/ai/exa.ts");

const encoder = new TextEncoder();

function sseResponse(payloads: string[], finishReason: string | null = "stop"): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const text of payloads) {
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: null }] })}\n\n`
          )
        );
      }
      controller.enqueue(
        encoder.encode(
          `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: finishReason }], usage: { prompt_tokens: 3, completion_tokens: 1 } })}\n\n`
        )
      );
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

type FakeCall = { url: string; body: any; headers: Record<string, string> };

function recordingFetch(
  handler: (call: FakeCall, callIndex: number) => Response | Promise<Response>
) {
  const calls: FakeCall[] = [];
  const fetchImpl = (async (input: any, init: any = {}) => {
    const headers: Record<string, string> = {};
    const raw = init.headers ?? {};
    if (raw instanceof Headers) raw.forEach((v, k) => (headers[k] = v));
    else Object.assign(headers, raw);
    const call: FakeCall = {
      url: String(input),
      body: init.body ? JSON.parse(String(init.body)) : null,
      headers,
    };
    calls.push(call);
    return handler(call, calls.length - 1);
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const baseParams = {
  messages: [{ role: "user" as const, content: "Explain recursion in two sentences." }],
  effort: { temperature: 0.2, maxTokens: 128 },
  effortLevel: "medium" as const,
};

test("normal text routes to Groq GPT-OSS 120B and streams", async () => {
  const { calls, fetchImpl } = recordingFetch(() => sseResponse(["Recur", "sion is…"]));
  const chunks: string[] = [];
  const iterator = streamRoutedChat({ ...baseParams, fetchImpl });
  while (true) {
    const step = await iterator.next();
    if (step.done) {
      assert.equal(step.value.provider, "groq");
      assert.equal(step.value.model, "openai/gpt-oss-120b");
      break;
    }
    chunks.push(step.value);
  }
  assert.equal(chunks.join(""), "Recursion is…");
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /^https:\/\/api\.groq\.com\/openai\/v1\/chat\/completions$/);
  assert.equal(calls[0].body.model, "openai/gpt-oss-120b");
});

test("image requests route to NVIDIA with image_url parts", async () => {
  const { calls, fetchImpl } = recordingFetch(() => sseResponse(["Red"]));
  const params = {
    ...baseParams,
    requiresVision: true,
    messages: [
      {
        role: "user" as const,
        content: "What colour is this image?",
        images: [{ mimeType: "image/png", base64: "AAAA" }],
      },
    ],
  };
  let text = "";
  for await (const chunk of streamRoutedChat({ ...params, fetchImpl })) text += chunk;
  assert.equal(text, "Red");
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /^https:\/\/integrate\.api\.nvidia\.com\/v1\/chat\/completions$/);
  assert.equal(calls[0].body.model, "nvidia/nemotron-3.5-super-vl-120b-a12b");
  assert.deepEqual(calls[0].body.chat_template_kwargs, { enable_thinking: false });
  const parts = calls[0].body.messages.at(-1).content;
  assert.ok(Array.isArray(parts));
  assert.equal(parts[1].type, "image_url");
  assert.equal(parts[1].image_url.url, "data:image/png;base64,AAAA");
});

test("Groq 429 falls back to NVIDIA before any token is emitted", async () => {
  const { calls, fetchImpl } = recordingFetch((call) => {
    if (call.url.includes("groq.com")) {
      return new Response(JSON.stringify({ error: { message: "rate limited" } }), {
        status: 429,
        headers: { "retry-after": "0", "Content-Type": "application/json" },
      });
    }
    return sseResponse(["Fallback answer"]);
  });
  let text = "";
  for await (const chunk of streamRoutedChat({ ...baseParams, fetchImpl })) text += chunk;
  assert.equal(text, "Fallback answer");
  assert.ok(calls[0].url.includes("groq.com"));
  assert.ok(calls.at(-1)!.url.includes("integrate.api.nvidia.com"));
  assert.equal(calls.filter((c) => c.url.includes("nvidia.com")).length, 1);
});

function brokenStream(): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(
        encoder.encode(
          `data: ${JSON.stringify({ choices: [{ delta: { content: "Partial " }, finish_reason: null }] })}\n\n`
        )
      );
      setTimeout(() => controller.error(new Error("socket hang up")), 20);
    },
  });
}

test("a mid-stream failure after the first token never falls back or duplicates", async () => {
  const { calls, fetchImpl } = recordingFetch((call) => {
    if (call.url.includes("groq.com")) {
      return new Response(brokenStream(), { status: 200, headers: { "Content-Type": "text/event-stream" } });
    }
    return sseResponse(["Should never run"]);
  });

  const chunks: string[] = [];
  await assert.rejects(
    (async () => {
      for await (const chunk of streamRoutedChat({ ...baseParams, fetchImpl })) chunks.push(chunk);
    })(),
    (error: unknown) => {
      assert.ok(error instanceof AiProviderError);
      assert.equal((error as InstanceType<typeof AiProviderError>).partialDelivery, true);
      return true;
    }
  );
  assert.equal(chunks.join(""), "Partial ");
  assert.equal(calls.filter((c) => c.url.includes("nvidia.com")).length, 0, "no fallback after partial output");
});

test("complex requests route primary to NVIDIA in the route plan", () => {
  const route = selectProviderRoute({ complexity: "complex" });
  assert.equal(route.primary, "nvidia");
  assert.deepEqual(route.fallback, ["groq"]);
  const normal = selectProviderRoute({});
  assert.equal(normal.primary, "groq");
  const vision = selectProviderRoute({ requiresVision: true });
  assert.equal(vision.primary, "nvidia");
  assert.deepEqual(vision.fallback, [], "Groq must never receive image content");
});

test("non-streaming generation returns tool calls from the routed provider", async () => {
  const { fetchImpl } = recordingFetch(() =>
    new Response(
      JSON.stringify({
        choices: [
          {
            finish_reason: "tool_calls",
            message: {
              content: null,
              tool_calls: [{ id: "call_1", function: { name: "save_study_note", arguments: "{\"title\":\"Loops\"}" } }],
            },
          },
        ],
        usage: { prompt_tokens: 5, completion_tokens: 2 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    )
  );
  const result = await generateRoutedChat({
    ...baseParams,
    tools: [
      {
        type: "function",
        function: { name: "save_study_note", description: "Save a note", parameters: { type: "object", properties: {} } },
      },
    ],
    fetchImpl,
  });
  assert.equal(result.provider, "groq");
  assert.equal(result.toolCalls?.[0]?.name, "save_study_note");
});

test("Exa deep search maps results and sends the key as a bearer token", async () => {
  const { calls, fetchImpl } = recordingFetch(() =>
    new Response(
      JSON.stringify({
        results: [
          {
            title: "Reciprocal Rank Fusion",
            url: "https://example.com/rrf",
            text: "RRF combines rankings.",
            highlights: ["RRF combines rankings from BM25 and vectors."],
            publishedDate: "2026-01-01",
            score: 0.9,
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    )
  );
  const results = await exaSearch({ query: "hybrid search rrf", count: 5, deep: true, fetchImpl });
  assert.equal(results.length, 1);
  assert.equal(results[0].url, "https://example.com/rrf");
  assert.equal(results[0].providerScore, 0.9);
  assert.match(results[0].snippet, /RRF/);
  assert.equal(calls[0].url, "https://api.exa.ai/search");
  assert.equal(calls[0].body.type, "deep-lite");
  assert.equal(calls[0].headers.Authorization, `Bearer ${process.env.EXA_API_KEY}`);
  assert.ok(!JSON.stringify(results).includes(process.env.EXA_API_KEY!), "key must never leak into results");
});

import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { streamTutorChat, generateTutorChat } from "@/lib/ai/groq";
import type { Part } from "@google/genai";
import { buildComegaSystemPrompt } from "@/lib/ai/system-prompt";
import { extractResourcesFromResponse } from "@/lib/ai/resource-parser";
import { isSubjectContextRelevant, selectRelevantHistoryWithReason, topicsOverlap } from "@/lib/ai/conversation-context";
import { cpie } from "@/lib/cpie";
import type { ComegaEvent, CpieUserContext } from "@/types/backend";
import type { Message } from "@/types";

const STREAM_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
};
const HISTORY_CHAR_BUDGET = 5000;
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENT_BYTES = 12 * 1024 * 1024;
const MAX_EXTRACTED_TEXT_CHARS = 120_000;
const SubjectFileSchema = z.object({
  name: z.string().trim().min(1).max(255),
  content: z.string().max(65000).optional(),   // plain text content (text/code files)
  fileUrl: z.string().max(15_000_000).optional(), // base64 DataURL (PDFs)
  mimeType: z.string().min(1).max(128),
});

const SubjectContextSchema = z.object({
  subjectId: z.string().min(1).max(128),
  subjectTitle: z.string().min(1).max(256),
  files: z.array(SubjectFileSchema).max(10).optional(),
});

const AttachmentSchema = z.object({
  name: z.string().trim().min(1).max(255),
  mimeType: z.string().min(1).max(128),
  dataUrl: z.string().min(1).max(12_000_000),
}).strict();
const RequestSchema = z.object({
  message: z.string().trim().min(1).max(12000),
  subjectId: z.string().min(1).max(128),
  conversationId: z.string().min(1).max(128).optional(),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(12000) })).max(12).optional(),
  stream: z.boolean().default(true),
  regenerateAngle: z.enum(["simpler", "detailed", "exam_focus"]).optional(),
  attachments: z.array(AttachmentSchema).max(5).optional(),
  subjectContext: SubjectContextSchema.optional(),
}).strict().superRefine((data, ctx) => {
  const encodedBytes = (data.attachments ?? []).reduce((total, attachment) => total + attachment.dataUrl.length, 0);
  if (encodedBytes > 17_000_000) {
    ctx.addIssue({ code: "custom", path: ["attachments"], message: "Attachments exceed the combined upload limit." });
  }
});

function validateHistory(history: Array<{ role: "user" | "assistant"; content: string }>) {
  if (!history.length) return true;
  if (history[history.length - 1].role !== "assistant") return false;
  return history.every((item, index) => index === 0 || item.role !== history[index - 1].role);
}

function eventFrame(payload: unknown) { return `data: ${JSON.stringify(payload)}\n\n`; }
function streamErrorResponse(message: string, status = 500) {
  return NextResponse.json({ error: message }, { status });
}

function getMemoryMetrics() {
  const mem = process.memoryUsage();
  return {
    rssMb: Math.round(mem.rss / 1024 / 1024),
    heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
    heapTotalMb: Math.round(mem.heapTotal / 1024 / 1024),
    externalMb: Math.round(mem.external / 1024 / 1024),
  };
}

let cachedServerAuthClient: ReturnType<typeof createClient> | null = null;
function getServerSupabaseClient() {
  if (!cachedServerAuthClient && process.env.NEXT_PUBLIC_SUPABASE_URL) {
    cachedServerAuthClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
  }
  return cachedServerAuthClient;
}

export async function POST(req: Request) {
  const requestStartedAt = performance.now();
  const timingId = randomUUID();
  console.info("[tutor-memory]", JSON.stringify({ requestId: timingId, phase: "request_start", ...getMemoryMetrics() }));

  const parsed = RequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request payload", details: parsed.error.issues }, { status: 400 });
  const { message, subjectId, stream, regenerateAngle } = parsed.data;
  const attachmentResult = parseTutorAttachments(parsed.data.attachments ?? []);
  if (!attachmentResult.ok) return NextResponse.json({ error: attachmentResult.error }, { status: 400 });
  const attachmentParts = attachmentResult.parts;
  let useGemini = attachmentResult.requiresGemini;

  // ── Subject Knowledge Base (from client-side localStorage documents) ──
  const incomingSubjectCtx = parsed.data.subjectContext;
  let documentContent: string | undefined;
  const subjectPdfParts: import("@google/genai").Part[] = [];
  const subjectPdfNames: string[] = [];

  if (incomingSubjectCtx?.files?.length) {
    // Groq's free tier caps a minute at 8k tokens, and the system prompt alone
    // is ~3.2k. Whole-file context pushes every turn into a 429, so the combined
    // document text is capped hard here as a backstop to the client's excerpts.
    const MAX_COMBINED_CHARS = 24_000;
    let combinedChars = 0;
    const textBlocks: string[] = [];

    for (const f of incomingSubjectCtx.files) {
      if (f.content) {
        const truncated = f.content.slice(0, Math.min(f.content.length, MAX_COMBINED_CHARS - combinedChars));
        textBlocks.push(`--- [File: ${f.name}] ---\n${truncated}`);
        combinedChars += truncated.length;
        if (combinedChars >= MAX_COMBINED_CHARS) break;
      } else if (f.fileUrl && f.mimeType === "application/pdf") {
        // PDF → inject as Gemini inline part. Guests send a base64 data URL;
        // signed-in users send a short-lived signed URL from private storage.
        const match = f.fileUrl.match(/^data:([^;,]+);base64,([A-Za-z0-9+/=\r\n]+)$/i);
        let base64: string | null = match ? match[2].replace(/\s/g, "") : null;
        if (!base64 && /^https?:\/\//i.test(f.fileUrl)) {
          try {
            const response = await fetch(f.fileUrl);
            if (response.ok) {
              base64 = Buffer.from(await response.arrayBuffer()).toString("base64");
            }
          } catch (error) {
            console.warn("[tutor] could not fetch signed subject PDF:", error);
          }
        }
        if (base64) {
          subjectPdfParts.push({ text: `Attached subject file (PDF): ${f.name}` });
          subjectPdfParts.push({ inlineData: { mimeType: "application/pdf", data: base64 } });
          subjectPdfNames.push(f.name);
          useGemini = true;
        }
      }
    }

    if (textBlocks.length > 0) {
      documentContent = textBlocks.join("\n\n");
    }
  }
  if (useGemini && !process.env.GEMINI_API_KEY) {
    return NextResponse.json({ error: "Image and PDF analysis is not configured on this server yet." }, { status: 503 });
  }
  const rawHistory = parsed.data.history ?? [];
  const historySelection = selectRelevantHistoryWithReason(rawHistory, message, HISTORY_CHAR_BUDGET);
  const history = historySelection.messages;
  if (!validateHistory(history)) return NextResponse.json({ error: "Conversation history is not in a valid user/assistant order" }, { status: 400 });
  if (!useGemini && !process.env.GROQ_API_KEY) return streamErrorResponse("Tutor generation is unavailable because the model is not configured.", 503);

  const conversationId = parsed.data.conversationId || randomUUID();
  const timeout = AbortSignal.timeout(45000);
  const signal = AbortSignal.any([req.signal, timeout]);
  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  let subjectTitle: string | undefined;
  let subjectDescription: string | undefined;
  let learningContext = "";
  const preflightStartedAt = performance.now();
  let cpiePromise: Promise<void> = Promise.resolve();

  if (bearer && process.env.NEXT_PUBLIC_SUPABASE_URL) {
    try {
      const authClient = getServerSupabaseClient();
      if (authClient) {
        const { data: { user } } = await authClient.auth.getUser(bearer);
        if (user) {
          const subjectPromise = authClient.from("subjects").select("title,description")
            .eq("id", subjectId).eq("user_id", user.id).maybeSingle();

          cpiePromise = (async () => {
            if (message.split(/\s+/).length < 3) return;
            const context: CpieUserContext = { userId: user.id, requestId: timingId, signal, section: "ai_tutor", subjectId };
            const event: ComegaEvent = {
              id: randomUUID(),
              userId: user.id,
              section: "ai_tutor",
              type: "topic_studied",
              subjectId,
              resourceId: conversationId,
              occurredAt: new Date().toISOString(),
              idempotencyKey: `${conversationId}:${randomUUID()}`,
              metadata: {
                topic: message.slice(0, 160),
                conversationId,
                // CPIE signal: how much real subject material grounded this turn.
                subjectFiles: incomingSubjectCtx?.files?.length ?? 0,
              },
            };
            try {
              const intelligence = await cpie.orchestrate({ context: { ...context, topic: message.slice(0, 160) }, event });
              if (!intelligence.ok) return;

              // Only include past topics if they directly match the CURRENT user prompt (prevents OS context bleeding into new topics)
              const topics = [...intelligence.data.context.relevantTopics,
                ...intelligence.data.decisions.filter((decision) => decision.targetSection === "ai_tutor").map((decision) => decision.topic).filter((topic): topic is string => Boolean(topic))]
                .filter((topic) => topicsOverlap(topic, message) && !message.toLowerCase().includes(topic.toLowerCase())).slice(0, 3);
              if (topics.length) {
                learningContext = `\n\nRelevant past learning signals (use ONLY if directly applicable to the current prompt): ${topics.join(", ")}.`;
              }
            } catch (error) { console.warn("Tutor CPIE context unavailable:", error); }
          })();

          const { data: subjectData } = await subjectPromise;
          const subject = subjectData as { title: string; description?: string | null } | null;
          // A signed-in user must not receive files from a subject they do not
          // own, even if a client sends a crafted subjectContext.
          if (!subject && subjectId !== "chat-only" && incomingSubjectCtx?.files?.length) {
            documentContent = undefined;
            subjectPdfParts.length = 0;
            subjectPdfNames.length = 0;
            useGemini = attachmentResult.requiresGemini;
          }
          // Only associate subjectTitle if the current user prompt actually relates to that subject
          // and the conversation is not an intentional topic change
          if (subject && historySelection.reason !== "topic_change" && isSubjectContextRelevant(subject.title, subject.description || undefined, message)) {
            subjectTitle = subject.title;
            subjectDescription = subject.description || undefined;
          }
        }
      }
    } catch { /* Auth/context lookup is optional for guest and offline previews. */ }
  }

  // CPIE adds optional learning context. Cap the wait so a slow orchestration
  // can never delay the first token; if it beats the deadline we still use it.
  await Promise.race([
    cpiePromise,
    new Promise<void>((resolve) => setTimeout(resolve, 600)),
  ]);
  const preflightMs = Math.round(performance.now() - preflightStartedAt);
  console.info("[tutor-timing]", JSON.stringify({
    requestId: timingId,
    phase: "preflight_complete",
    elapsedMs: preflightMs,
    historyMessagesReceived: rawHistory.length,
    historyMessagesUsed: history.length,
    historyChars: history.reduce((total, item) => total + item.content.length, 0),
    historySelectionReason: historySelection.reason,
  }));
  console.info("[tutor-memory]", JSON.stringify({ requestId: timingId, phase: "preflight_complete", ...getMemoryMetrics() }));

  if (!subjectTitle && incomingSubjectCtx?.subjectTitle) {
    subjectTitle = incomingSubjectCtx.subjectTitle;
  }
  const documentTitles = incomingSubjectCtx?.files?.map((f) => f.name);
  const documentAttachmentsNote = subjectPdfNames.length
    ? `These PDF files from the student's subject library are attached to this message: ${subjectPdfNames.join(", ")}. Read them directly and treat them as the primary source for this subject.`
    : undefined;

  const systemInstruction = `${buildComegaSystemPrompt({ subjectTitle, subjectDescription, documentTitles, documentContent, documentAttachmentsNote, angle: regenerateAngle })}${learningContext}

CRITICAL PEDAGOGICAL BOUNDARIES:
1. The student's latest prompt is the primary, authoritative question. Answer it directly and comprehensively.
2. A topic change is intentional: if the student asks about a different field (e.g. Machine Learning, Photosynthesis, Literature, Chemistry), address that topic fully. Never force or mention unrelated previous topics (such as Operating Systems or Virtual Memory).
3. Any subject label or past context is purely supplementary: it must NEVER override, constrain, or divert the student's latest question.
4. Do NOT invent references to documents that were not explicitly provided.
5. The subject knowledge base and attached subject files belong to ONE subject only. Never imply the existence of, or refer to, files from any other subject in the library.
6. When the knowledge base does not contain the answer, say so plainly before supplementing with general academic knowledge.`;

  const messages = [
    ...history.map(({ role, content }) => ({ role, content })),
    {
      role: "user" as const,
      content: `${message}${attachmentResult.textContent ? `\n\n${attachmentResult.textContent}` : ""}`,
      ...((attachmentParts.length || subjectPdfParts.length) ? { parts: [...subjectPdfParts, ...attachmentParts] } : {}),
    },
  ];

  if (!stream) {
    try {
      const raw = useGemini
        ? await (await import("@/lib/ai/gemini")).generateTutorChat({ messages, systemInstruction, abortSignal: signal })
        : await generateTutorChat({ messages, systemInstruction, abortSignal: signal });
      console.info("[tutor-timing]", JSON.stringify({ requestId: timingId, phase: "response_complete", preflightMs, generationMs: Math.round(performance.now() - requestStartedAt - preflightMs), totalMs: Math.round(performance.now() - requestStartedAt) }));
      if (!raw.trim()) return NextResponse.json({ error: "The tutor returned an empty response. Please try again." }, { status: 502 });
      const { cleanText, resources } = extractResourcesFromResponse(raw, subjectId, conversationId);
      const result: Message = { id: randomUUID(), conversationId, role: "assistant", body: cleanText, resources: resources.length ? resources : undefined, createdAt: new Date().toISOString() };
      return NextResponse.json({ message: result });
    } catch (error) { return NextResponse.json({ error: safeError(error, signal) }, { status: signal.aborted ? 504 : 502 }); }
  }

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let completed = false;
      let streamOutcome = "in_progress";
      const close = () => {
        if (completed) return;
        completed = true;
        try { controller.close(); } catch { /* consumer disconnected */ }
        console.info("[tutor-timing]", JSON.stringify({ requestId: timingId, phase: "sse_closed", elapsedMs: Math.round(performance.now() - requestStartedAt), outcome: streamOutcome }));
        console.info("[tutor-memory]", JSON.stringify({ requestId: timingId, phase: "sse_closed", ...getMemoryMetrics() }));
      };
      try {
        let chunks: string[] | null = [];
        let firstTokenLogged = false;
        let tokenCount = 0;
        const streamStartedAt = performance.now();
        console.info("[tutor-timing]", JSON.stringify({ requestId: timingId, phase: `${useGemini ? "gemini" : "groq"}_stream_start`, elapsedMs: Math.round(streamStartedAt - requestStartedAt), attachmentCount: attachmentResult.count }));
        const stream = useGemini ? (await import("@/lib/ai/gemini")).streamTutorChat : streamTutorChat;
        for await (const token of stream({
          messages,
          systemInstruction,
          abortSignal: signal,
          onTrace: (event) => console.info("[tutor-timing]", JSON.stringify({ requestId: timingId, ...event })),
        })) {
          if (signal.aborted) break;
          tokenCount += 1;
          if (!firstTokenLogged) {
            firstTokenLogged = true;
            console.info("[tutor-timing]", JSON.stringify({ requestId: timingId, phase: "first_token", elapsedMs: Math.round(performance.now() - requestStartedAt), preflightMs }));
          }
          chunks.push(token);
          controller.enqueue(encoder.encode(eventFrame({ type: "token", text: token })));
        }
        if (tokenCount) {
          console.info("[tutor-timing]", JSON.stringify({ requestId: timingId, phase: "last_token", elapsedMs: Math.round(performance.now() - streamStartedAt), tokenCount }));
        }
        if (signal.aborted) {
          chunks = null;
          streamOutcome = req.signal.aborted ? "client_cancelled" : "timeout";
          if (!req.signal.aborted) controller.enqueue(encoder.encode(eventFrame({ type: "error", error: "Tutor response timed out. Please try again." })));
          return close();
        }
        const raw = chunks ? chunks.join("") : "";
        chunks = null; // Immediately release token chunks array to free memory

        if (!raw.trim()) {
          streamOutcome = "empty_response";
          controller.enqueue(encoder.encode(eventFrame({ type: "error", error: "The tutor returned an empty response. Please try again." })));
          return close();
        }
        const { cleanText, resources } = extractResourcesFromResponse(raw, subjectId, conversationId);
        controller.enqueue(encoder.encode(eventFrame({ type: "done", cleanText, resources })));
        streamOutcome = "complete";
        console.info("[tutor-timing]", JSON.stringify({ requestId: timingId, phase: "sse_done_sent", elapsedMs: Math.round(performance.now() - requestStartedAt) }));
        console.info("[tutor-timing]", JSON.stringify({ requestId: timingId, phase: "response_complete", preflightMs, totalMs: Math.round(performance.now() - requestStartedAt), outputChars: raw.length }));
        console.info("[tutor-memory]", JSON.stringify({ requestId: timingId, phase: "sse_done_sent", ...getMemoryMetrics() }));
      } catch (error) {
        streamOutcome = signal.aborted ? (req.signal.aborted ? "client_cancelled" : "timeout") : "controlled_error";
        console.error("[tutor-timing]", JSON.stringify({ requestId: timingId, phase: "response_error", elapsedMs: Math.round(performance.now() - requestStartedAt), outcome: streamOutcome }));
        if (!req.signal.aborted) controller.enqueue(encoder.encode(eventFrame({ type: "error", error: safeError(error, signal) })));
      } finally {
        console.info("[tutor-timing]", JSON.stringify({ requestId: timingId, phase: "sse_closing", elapsedMs: Math.round(performance.now() - requestStartedAt), outcome: streamOutcome }));
        close();
      }
    },
    cancel() {
      console.info("[tutor-timing]", JSON.stringify({ requestId: timingId, phase: "sse_cancelled", elapsedMs: Math.round(performance.now() - requestStartedAt), outcome: "client_cancelled" }));
    },
  });
  return new Response(body, { headers: STREAM_HEADERS });
}

function safeError(error: unknown, signal: AbortSignal) {
  if (signal.aborted) return "Tutor request timed out or was cancelled. Please try again.";
  const message = error instanceof Error ? error.message : "Tutor generation failed";

  // Rate limits are the common failure on the free tier. Tell the student how
  // long to wait instead of leaking the provider's JSON.
  if (/429|rate.?limit|tokens per minute|\bTPM\b/i.test(message)) {
    const match = message.match(/(?:try again|retry) in ([\d.]+)\s*s/i);
    const seconds = match ? Math.max(1, Math.ceil(Number(match[1]))) : null;
    return seconds
      ? `Comega is at its AI-provider rate limit for this minute. Try again in about ${seconds}s.`
      : "Comega is at its AI-provider rate limit for this minute. Please try again shortly.";
  }
  if (/UNAVAILABLE|high demand|overloaded/i.test(message)) {
    return "The AI provider is at capacity right now. Please try again in a moment.";
  }
  console.error("[tutor] generation failed:", message.slice(0, 400));
  return "The tutor could not complete this response. Please try again.";
}

function parseTutorAttachments(attachments: Array<z.infer<typeof AttachmentSchema>>):
  | { ok: true; parts: Part[]; textContent: string; requiresGemini: boolean; count: number }
  | { ok: false; error: string } {
  const parts: Part[] = [];
  const textContents: string[] = [];
  let totalBytes = 0;
  let extractedTextChars = 0;
  let requiresGemini = false;
  const supportedTextTypes = new Set(["text/plain", "text/markdown", "text/csv", "application/json"]);
  const supportedImageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);

  for (const attachment of attachments) {
    const match = attachment.dataUrl.match(/^data:([^;,]+);base64,([A-Za-z0-9+/=\r\n]+)$/i);
    if (!match || match[1].toLowerCase() !== attachment.mimeType.toLowerCase()) {
      return { ok: false, error: `“${attachment.name}” could not be read. Please remove it and attach it again.` };
    }

    const mimeType = attachment.mimeType.toLowerCase();
    const base64 = match[2].replace(/\s/g, "");
    const byteLength = Math.floor(base64.length * 3 / 4) - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
    totalBytes += byteLength;
    if (byteLength <= 0 || byteLength > MAX_ATTACHMENT_BYTES || totalBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
      return { ok: false, error: "Attachments must be 8 MB or smaller each and 12 MB or smaller in total." };
    }

    if (mimeType === "application/pdf" || supportedImageTypes.has(mimeType)) {
      requiresGemini = true;
      parts.push({ text: `Attached file: ${attachment.name}` });
      parts.push({ inlineData: { mimeType, data: base64 } });
      continue;
    }

    const isCodeOrText =
      supportedTextTypes.has(mimeType) ||
      mimeType.startsWith("text/") ||
      /\.(c|cpp|h|hpp|py|java|js|jsx|ts|tsx|html|css|json|csv|md|txt|sql|sh|xml|yaml|yml|rs|go|rb|php)$/i.test(attachment.name);

    if (isCodeOrText) {
      const text = Buffer.from(base64, "base64").toString("utf8");
      if (text.includes("\u0000")) return { ok: false, error: `“${attachment.name}” is not a readable text file.` };
      extractedTextChars += text.length;
      if (extractedTextChars > MAX_EXTRACTED_TEXT_CHARS) {
        return { ok: false, error: "The combined text attachments are too large to analyze in one message." };
      }
      textContents.push(`Contents of attached file “${attachment.name}”:\n${text}`);
      continue;
    }

    return {
      ok: false,
      error: `“${attachment.name}” can be attached, but AI analysis currently supports PDF, code files, common image files, TXT, Markdown, CSV, and JSON.`,
    };
  }

  return { ok: true, parts, textContent: textContents.join("\n\n"), requiresGemini, count: attachments.length };
}

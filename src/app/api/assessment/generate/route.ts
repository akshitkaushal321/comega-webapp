import { NextResponse } from "next/server";
import { z } from "zod";
import { generateTutorChat } from "@/lib/ai/groq";
import { isAnyProviderConfigured } from "@/lib/ai/provider-router";
import { EFFORT_PROFILES } from "@/lib/ai/effort";
import { detectLanguage, languageDirective } from "@/lib/ai/nlp";
import { extractPdfTextFromBase64, selectRelevantExtraction } from "@/lib/ai/pdf-extract";
import type { QuizQuestion, QuizDifficulty } from "@/types/assessment";
import { authorizeApiRequest, consumeRateLimit, getClientIp } from "@/lib/api-auth";

/**
 * Source-Based Intelligent Assessment generation.
 *
 * Hard rule: questions are generated ONLY from the student's own uploaded
 * material (notes/PDF/DOCX text supplied in subjectContext). There is no
 * general-knowledge fallback and no web-research questions — when usable
 * source material is unavailable the route refuses with SOURCE_REQUIRED so
 * the client can ask the student for files instead of fabricating a quiz.
 */

const MAX_NOTES_CHARS = 20_000;
const MIN_USABLE_SOURCE_CHARS = 400;

const RequestSchema = z.object({
  subjectId: z.string().min(1).max(128),
  subjectTitle: z.string().min(1).max(256),
  difficulty: z.enum(["easy", "medium", "hard"]).default("medium"),
  questionCount: z.number().int().min(1).max(15).default(5),
  targetTopics: z.array(z.string().trim().min(1).max(160)).max(10).optional(),
  /** Previous question prompts for this subject — never repeat them. */
  excludePrompts: z.array(z.string().trim().min(1).max(300)).max(30).optional(),
  /** Recent accuracy (%) from verified attempts, for adaptive calibration. */
  recentAccuracy: z.number().min(0).max(100).optional(),
  adaptive: z.boolean().optional().default(false),
  /** Student's language setting; "auto" still honours explicit source language. */
  responseLanguage: z.enum(["auto", "en", "hi", "hinglish"]).optional().default("auto"),
  subjectContext: z.object({
    subjectId: z.string().optional(),
    subjectTitle: z.string().optional(),
    files: z.array(z.object({
      name: z.string().max(255),
      content: z.string().max(65_000).optional(),
      fileUrl: z.string().optional(),
      mimeType: z.string().optional(),
    })).max(10).optional(),
  }).optional(),
});

function normalizePromptKey(prompt: string): string {
  return prompt.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function parseQuestions(raw: string): QuizQuestion[] {
  const cleaned = raw
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start < 0 || end <= start) return [];
  const parsed: unknown = JSON.parse(cleaned.slice(start, end + 1));
  if (!Array.isArray(parsed)) return [];
  return parsed as QuizQuestion[];
}

type NormalizedType = "mcq" | "true_false" | "application" | "short_answer" | "long_form";

/** Builds a clean, renderable, source-grounded question set from model output. */
function normalizeQuestions(
  items: QuizQuestion[],
  difficulty: QuizDifficulty,
  count: number,
  excludeKeys: Set<string>
): QuizQuestion[] {
  const out: QuizQuestion[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    if (out.length >= count) break;
    const prompt = String(item.prompt || "").trim();
    const topic = String(item.topic || "General").trim();
    const rationale = String(item.rationale || "").trim();
    if (!prompt || !rationale) continue;

    const promptKey = normalizePromptKey(prompt);
    if (!promptKey || seen.has(promptKey) || excludeKeys.has(promptKey)) continue;

    const rawType = String(item.questionType || "mcq").toLowerCase();
    const type: NormalizedType =
      rawType === "true_false"
        ? "true_false"
        : rawType === "application"
          ? "application"
          : rawType === "short_answer" || rawType === "long_form" || rawType === "explain_it_back"
            ? rawType === "explain_it_back"
              ? "long_form"
              : (rawType as "short_answer" | "long_form")
            : "mcq";

    const evidence = String(item.evidence || "").trim().slice(0, 240) || undefined;
    const sourcePageLocator =
      item.sourcePageLocator === undefined || item.sourcePageLocator === null || String(item.sourcePageLocator).trim() === ""
        ? undefined
        : item.sourcePageLocator;

    if (type === "short_answer" || type === "long_form") {
      const keyPoints = Array.isArray(item.keyPoints)
        ? item.keyPoints.map((p) => String(p).trim()).filter(Boolean).slice(0, 5)
        : [];
      const sampleAnswer = String(item.sampleAnswer || "").trim();
      if (keyPoints.length === 0 || !sampleAnswer) continue;
      seen.add(promptKey);
      out.push({
        id: "",
        assessmentId: "",
        version: 1,
        topic,
        prompt,
        choices: [],
        answerKey: -1,
        rationale,
        difficulty,
        questionType: type,
        keyPoints,
        sampleAnswer,
        evidence,
        sourceDocumentId: item.sourceDocumentId ? String(item.sourceDocumentId) : undefined,
        sourcePageLocator,
      });
      continue;
    }

    if (type === "true_false") {
      // Normalise to canonical True/False choices regardless of model phrasing.
      const rawChoices = Array.isArray(item.choices) ? item.choices.map((c) => String(c).trim()) : [];
      let answerKey = Number(item.answerKey);
      const trueIndex = rawChoices.findIndex((c) => /^true\b/i.test(c));
      const falseIndex = rawChoices.findIndex((c) => /^false\b/i.test(c));
      if (trueIndex >= 0 && falseIndex >= 0) {
        const picked = rawChoices[Number(item.answerKey)];
        answerKey = picked !== undefined && /^false\b/i.test(picked) ? 1 : 0;
      }
      if (answerKey !== 0 && answerKey !== 1) continue;
      seen.add(promptKey);
      out.push({
        id: "",
        assessmentId: "",
        version: 1,
        topic,
        prompt,
        choices: ["True", "False"],
        answerKey,
        rationale,
        difficulty,
        questionType: "true_false",
        evidence,
        sourceDocumentId: item.sourceDocumentId ? String(item.sourceDocumentId) : undefined,
        sourcePageLocator,
      });
      continue;
    }

    // mcq / application share choice validation.
    const choices = Array.isArray(item.choices)
      ? item.choices.map((c) => String(c).trim()).filter(Boolean).slice(0, 4)
      : [];
    const rawKey = Number(item.answerKey);
    if (choices.length < 2 || !Number.isInteger(rawKey) || rawKey < 0 || rawKey >= choices.length) continue;
    seen.add(promptKey);
    out.push({
      id: "",
      assessmentId: "",
      version: 1,
      topic,
      prompt,
      choices,
      answerKey: rawKey,
      rationale,
      difficulty,
      questionType: type,
      evidence,
      sourceDocumentId: item.sourceDocumentId ? String(item.sourceDocumentId) : undefined,
      sourcePageLocator,
    });
  }
  return out;
}

/** Extracts text for PDF files in subjectContext (inline data URL or signed URL). */
async function extractPdfFiles(
  files: Array<{ name: string; fileUrl?: string; mimeType?: string }>,
  signal: AbortSignal
): Promise<string[]> {
  const blocks: string[] = [];
  for (const file of files) {
    if (!file.fileUrl) continue;
    const isPdf = (file.mimeType || "").toLowerCase() === "application/pdf" || /\.pdf$/i.test(file.name);
    if (!isPdf) continue;
    try {
      const match = file.fileUrl.match(/^data:([^;,]+);base64,([A-Za-z0-9+/=\r\n]+)$/i);
      let base64: string | null = match ? match[2].replace(/\s/g, "") : null;
      if (!base64 && /^https?:\/\//i.test(file.fileUrl)) {
        const response = await fetch(file.fileUrl, { signal });
        if (response.ok) {
          base64 = Buffer.from(await response.arrayBuffer()).toString("base64");
        }
      }
      if (!base64) continue;
      const { text } = await extractPdfTextFromBase64(base64, file.name, { signal });
      if (text.trim()) blocks.push(`--- [File: ${file.name}] ---\n${text.trim()}`);
    } catch (error) {
      console.warn("Assessment PDF extraction failed for", file.name, error instanceof Error ? error.message : error);
    }
  }
  return blocks;
}

export async function POST(req: Request) {
  // Signed-in users validate their session; guests (session-only data by
  // design) may generate from their in-session material under the same
  // per-IP rate limit the tutor route applies. Invalid tokens still 401.
  const hasBearer = Boolean(req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]);
  if (hasBearer) {
    const auth = await authorizeApiRequest(req, { scope: "assessment-generate", limit: 10 });
    if (!auth.ok) return auth.response;
  } else {
    const { allowed, retryAfter } = consumeRateLimit(`assessment-generate:ip:${getClientIp(req)}`, 10, 60_000);
    if (!allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded. Please wait a moment and try again." },
        { status: 429, headers: { "Retry-After": String(retryAfter) } }
      );
    }
  }

  const parsed = RequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request payload", details: parsed.error.issues }, { status: 400 });
  }
  if (!isAnyProviderConfigured()) {
    return NextResponse.json({ error: "Assessment generation is not configured on this server.", code: "NOT_CONFIGURED" }, { status: 503 });
  }

  const { subjectTitle, difficulty, questionCount } = parsed.data;
  const targetTopics = parsed.data.targetTopics ?? [];
  const files = parsed.data.subjectContext?.files ?? [];

  // Source material: text content files + PDFs extracted server-side.
  const textBlocks = files
    .filter((file) => file.content?.trim())
    .map((file) => `--- [File: ${file.name}] ---\n${file.content!.trim()}`);
  const pdfBlocks = await extractPdfFiles(files, req.signal);
  const allBlocks = [...textBlocks, ...pdfBlocks];

  // Relevant-passage selection over the FULL source (not a first-N slice):
  // opening pages plus question/topic-relevant pages from anywhere.
  const selectionQuery = [...targetTopics, subjectTitle].join(" ");
  const notes = selectRelevantExtraction(allBlocks.join("\n\n"), selectionQuery, MAX_NOTES_CHARS).trim();

  if (notes.length < MIN_USABLE_SOURCE_CHARS) {
    return NextResponse.json(
      {
        error: `No usable study material is available for “${subjectTitle}” yet. Upload notes, a PDF or a DOCX to this subject first — questions are generated only from your own material.`,
        code: "SOURCE_REQUIRED",
      },
      { status: 422 }
    );
  }

  const language =
    parsed.data.responseLanguage === "auto"
      ? detectLanguage([subjectTitle, ...targetTopics].join(" "))
      : parsed.data.responseLanguage;

  const shortCount = Math.max(1, Math.round(questionCount * 0.25));
  const trueFalseCount = questionCount >= 5 ? Math.max(1, Math.round(questionCount * 0.15)) : 0;
  const applicationCount = Math.max(1, Math.round(questionCount * 0.2));
  const mcqCount = Math.max(0, questionCount - shortCount - trueFalseCount - applicationCount);

  const excludeKeys = new Set((parsed.data.excludePrompts ?? []).map(normalizePromptKey).filter(Boolean));
  const excludeList = (parsed.data.excludePrompts ?? []).slice(0, 30);

  const adaptiveLine =
    parsed.data.adaptive && typeof parsed.data.recentAccuracy === "number"
      ? parsed.data.recentAccuracy >= 80
        ? `\nADAPTIVE CALIBRATION: the student's recent accuracy is ${Math.round(parsed.data.recentAccuracy)}% (strong). Pitch application and short-answer questions one level harder; keep recall questions precise.`
        : parsed.data.recentAccuracy < 55
          ? `\nADAPTIVE CALIBRATION: the student's recent accuracy is ${Math.round(parsed.data.recentAccuracy)}% (struggling). Focus on core definitions and guided application; avoid tricky edge-case traps.`
          : `\nADAPTIVE CALIBRATION: the student's recent accuracy is ${Math.round(parsed.data.recentAccuracy)}%. Keep the requested difficulty.`
      : "";

  const systemInstruction = `You are Comega's assessment engine. Write ${questionCount} original study questions for the subject "${subjectTitle}", grounded EXCLUSIVELY in the student's study material below.

${languageDirective(language, { json: true })}

STUDY MATERIALS (the only permitted source — every question must be answerable from this text):
${notes}
${adaptiveLine}

STRICT RULES:
1. Create exactly this mix (any order): ${mcqCount} "mcq", ${applicationCount} "application", ${trueFalseCount} "true_false", ${shortCount} "short_answer" questions.
2. mcq: 4 plausible choices, zero-based "answerKey", short "rationale".
3. application: a short real-world scenario in the prompt followed by an mcq (4 choices, zero-based "answerKey", "rationale").
4. true_false: one clear statement; choices exactly ["True","False"]; "answerKey" 0 for True, 1 for False; "rationale" citing the material.
5. short_answer: "choices" [], "answerKey" -1, 3-5 "keyPoints" a complete answer must cover, a 2-4 sentence "sampleAnswer" from the material, and a "rationale".
6. EVERY question needs a non-empty "rationale" and an "evidence" field: a short quote or close paraphrase (max 200 characters) from the study material that supports the correct answer. Never invent evidence.
7. "topic" must name the chapter/topic from the material the question tests.
8. "sourcePageLocator": copy the exact [Page N] marker from the material where the evidence appears (for text files without page markers, leave empty). NEVER invent a page number.
9. ${targetTopics.length ? `PRIORITISE these topics the student is weak on (cover them first): ${targetTopics.join("; ")}.` : "Cover the important concepts in the material."}
10. Difficulty: ${difficulty === "easy" ? "core definitions and straightforward recall." : difficulty === "hard" ? "analysis, comparison, and application of concepts." : "solid understanding with some application."}
${excludeList.length ? `11. Do NOT repeat or closely paraphrase any of these previous questions:\n${excludeList.map((p) => `- ${p}`).join("\n")}` : ""}
12. Return ONLY a JSON array — no markdown fences, no commentary, no object wrapper.

JSON SHAPE:
[
  {"topic":"Topic","prompt":"Question?","choices":["A","B","C","D"],"answerKey":0,"rationale":"Why","questionType":"mcq","evidence":"Quote from notes","sourcePageLocator":"[Page 3]"},
  {"topic":"Topic","prompt":"Scenario... What happens?","choices":["A","B","C","D"],"answerKey":1,"rationale":"Why","questionType":"application","evidence":"Quote from notes","sourcePageLocator":""},
  {"topic":"Topic","prompt":"Statement.","choices":["True","False"],"answerKey":0,"rationale":"Why","questionType":"true_false","evidence":"Quote from notes","sourcePageLocator":""},
  {"topic":"Topic","prompt":"Explain ...","choices":[],"answerKey":-1,"rationale":"Summary","questionType":"short_answer","keyPoints":["point 1","point 2"],"sampleAnswer":"Model answer","evidence":"Quote from notes","sourcePageLocator":""}
]`;

  try {
    const raw = await generateTutorChat({
      messages: [{ role: "user", content: `Generate the ${questionCount} questions now for ${subjectTitle} from the study material.` }],
      systemInstruction,
      effort: { ...EFFORT_PROFILES.medium, maxTokens: 4096, temperature: 0.3 },
    });
    const questions = normalizeQuestions(parseQuestions(raw), difficulty, questionCount, excludeKeys);
    if (questions.length === 0) {
      return NextResponse.json({ error: "The generator returned no usable questions from your material.", code: "EMPTY" }, { status: 502 });
    }
    if (questions.length < Math.ceil(questionCount * 0.5)) {
      return NextResponse.json(
        {
          error: `Your material for “${subjectTitle}” only supported ${questions.length} grounded question(s). Add more notes or a fuller PDF/DOCX and try again.`,
          code: "INSUFFICIENT_SOURCE",
        },
        { status: 422 }
      );
    }
    return NextResponse.json({ questions, grounded: true });
  } catch (error) {
    // Provider messages can contain account ids, quotas and raw JSON; keep
    // them in server logs and return a stable, safe message to the client.
    console.error("Assessment generation failed:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: "Question generation failed. Please try again.", code: "PROVIDER_ERROR" },
      { status: 502 }
    );
  }
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { generateTutorChat } from "@/lib/ai/groq";
import { isAnyProviderConfigured } from "@/lib/ai/provider-router";
import { EFFORT_PROFILES } from "@/lib/ai/effort";
import { researchExternal } from "@/lib/ai/external-search";
import { detectLanguage, languageDirective } from "@/lib/ai/nlp";
import type { QuizQuestion, QuizDifficulty } from "@/types/assessment";
import { authorizeApiRequest } from "@/lib/api-auth";

const MAX_NOTES_CHARS = 20_000;

const RequestSchema = z.object({
  subjectId: z.string().min(1).max(128),
  subjectTitle: z.string().min(1).max(256),
  difficulty: z.enum(["easy", "medium", "hard"]).default("medium"),
  questionCount: z.number().int().min(1).max(15).default(5),
  targetTopics: z.array(z.string().trim().min(1).max(160)).max(10).optional(),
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

function topicFallback(subjectTitle: string): string {
  return `${subjectTitle} core concepts`;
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

/** Builds a clean, renderable question set from the model output. */
function normalizeQuestions(
  items: QuizQuestion[],
  subjectId: string,
  difficulty: QuizDifficulty,
  count: number,
  primarySourceUrl?: string
): QuizQuestion[] {
  const out: QuizQuestion[] = [];
  for (const item of items) {
    if (out.length >= count) break;
    const prompt = String(item.prompt || "").trim();
    const topic = String(item.topic || "General").trim();
    if (!prompt) continue;

    const isLong = item.questionType === "long_form";
    if (isLong) {
      const keyPoints = Array.isArray(item.keyPoints)
        ? item.keyPoints.map((p) => String(p).trim()).filter(Boolean).slice(0, 5)
        : [];
      if (keyPoints.length === 0) continue;
      out.push({
        id: "",
        assessmentId: "",
        version: 1,
        topic,
        prompt,
        choices: [],
        answerKey: -1,
        rationale: String(item.rationale || "").trim(),
        difficulty,
        questionType: "long_form",
        keyPoints,
        sampleAnswer: String(item.sampleAnswer || item.rationale || "").trim(),
        sourceDocumentId: item.sourceDocumentId ? String(item.sourceDocumentId) : undefined,
        sourcePageLocator: item.sourcePageLocator,
        sourceUrl: item.sourceUrl ? String(item.sourceUrl) : primarySourceUrl,
      });
      continue;
    }

    const choices = Array.isArray(item.choices)
      ? item.choices.map((c) => String(c).trim()).filter(Boolean).slice(0, 4)
      : [];
    const rawKey = Number(item.answerKey);
    if (choices.length < 2 || !Number.isInteger(rawKey) || rawKey < 0 || rawKey >= choices.length) continue;
    out.push({
      id: "",
      assessmentId: "",
      version: 1,
      topic,
      prompt,
      choices,
      answerKey: rawKey,
      rationale: String(item.rationale || "").trim(),
      difficulty,
      questionType: "mcq",
      sourceDocumentId: item.sourceDocumentId ? String(item.sourceDocumentId) : undefined,
      sourcePageLocator: item.sourcePageLocator,
      sourceUrl: item.sourceUrl ? String(item.sourceUrl) : primarySourceUrl,
    });
  }
  return out;
}

export async function POST(req: Request) {
  const auth = await authorizeApiRequest(req, { scope: "assessment-generate", limit: 10 });
  if (!auth.ok) return auth.response;

  const parsed = RequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request payload", details: parsed.error.issues }, { status: 400 });
  }
  if (!isAnyProviderConfigured()) {
    return NextResponse.json({ error: "Assessment generation is not configured on this server.", code: "NOT_CONFIGURED" }, { status: 503 });
  }

  const { subjectId, subjectTitle, difficulty, questionCount } = parsed.data;
  const targetTopics = parsed.data.targetTopics ?? [];
  const files = parsed.data.subjectContext?.files ?? [];
  const noteBlocks = files
    .filter((file) => file.content?.trim())
    .map((file) => `--- [File: ${file.name}] ---\n${file.content!.trim()}`);
  let notes = noteBlocks.join("\n\n");
  if (notes.length > MAX_NOTES_CHARS) notes = notes.slice(0, MAX_NOTES_CHARS);
  const grounded = notes.length > 0;

  const research = await researchExternal({
    question: targetTopics.join(" ") || topicFallback(subjectTitle),
    subjectTitle,
    subjectId,
    effort: difficulty === "hard" ? "high" : difficulty === "easy" ? "low" : "medium",
  });
  const primarySourceUrl = research.sources[0]?.url;
  const externalContext = research.sources.length
    ? `\n\nEXTERNAL RESEARCH (supplement the notes; do not invent URLs):\n${research.formattedContext}`
    : "";

  const longFormCount = Math.max(1, Math.round(questionCount * (difficulty === "hard" ? 0.5 : 0.4)));
  const mcqCount = questionCount - longFormCount;

  // Language matching: an explicit setting wins; "auto" follows the language of
  // the study material/subject the questions are drawn from.
  const language =
    parsed.data.responseLanguage === "auto"
      ? detectLanguage([subjectTitle, ...targetTopics].join(" "))
      : parsed.data.responseLanguage;

  const systemInstruction = `You are Comega's assessment engine. Write ${questionCount} original study questions for the subject "${subjectTitle}".

${languageDirective(language, { json: true })}

${grounded ? `STUDY MATERIALS (primary source — ground every question in these notes):
${notes}` : `No study files are available. Use well-established academic knowledge for "${subjectTitle}" only.`}${externalContext}

STRICT RULES:
1. Create exactly ${mcqCount} multiple-choice questions and ${longFormCount} long-form questions, mixed in any order.
2. Multiple-choice: provide 4 plausible choices, a zero-based "answerKey" index, and a short "rationale" explaining why it is correct.
3. Long-form: set "questionType" to "long_form", "choices" to [] and "answerKey" to -1. Provide 3-5 "keyPoints" that a complete answer must cover, a model "sampleAnswer" of 3-5 sentences, and a "rationale" summarizing the concept.
4. Every question must test understanding of ideas from the supplied notes (when available), not trivia. Set "topic" to a short topic name from the material.
${targetTopics.length ? `5. PRIORITISE these weak topics identified by the CPIE intelligence engine (cover them first): ${targetTopics.join("; ")}.` : ""}
6. ${difficulty === "easy" ? "Test core definitions and straightforward recall." : difficulty === "hard" ? "Test analysis, comparison, and application of concepts." : "Test solid understanding with some application."}
7. ${grounded ? "If the notes do not cover a topic, do not invent source references. Leave sourcePageLocator empty." : "Do not invent textbook page numbers."}
8. If a question is based on an external source, set "sourceUrl" to that exact URL. Never invent a URL.
9. Return ONLY a JSON array — no markdown fences, no commentary, no object wrapper.

JSON SHAPE:
[
  {"topic":"Topic","prompt":"Question?","choices":["A","B","C","D"],"answerKey":0,"rationale":"Why","questionType":"mcq","sourcePageLocator":"","sourceUrl":""},
  {"topic":"Topic","prompt":"Explain ...","choices":[],"answerKey":-1,"rationale":"Summary","questionType":"long_form","keyPoints":["point 1","point 2","point 3"],"sampleAnswer":"Model answer","sourcePageLocator":"","sourceUrl":""}
]`;

  try {
    const raw = await generateTutorChat({
      messages: [{ role: "user", content: `Generate the ${questionCount} questions now for ${subjectTitle}.` }],
      systemInstruction,
      effort: { ...EFFORT_PROFILES.medium, maxTokens: 4096, temperature: 0.3 },
    });
    const questions = normalizeQuestions(parseQuestions(raw), subjectId, difficulty, questionCount, primarySourceUrl);
    if (questions.length === 0) {
      return NextResponse.json({ error: "The generator returned no usable questions.", code: "EMPTY" }, { status: 502 });
    }
    return NextResponse.json({ questions, grounded });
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

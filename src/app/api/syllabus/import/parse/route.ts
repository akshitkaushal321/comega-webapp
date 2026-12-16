import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeApiRequest } from "@/lib/api-auth";
import { extractPdfTextFromBase64 } from "@/lib/ai/pdf-extract";
import { generateRoutedChat, isAnyProviderConfigured } from "@/lib/ai/provider-router";
import {
  createEmptySubtopic,
  createEmptyTopic,
  createEmptyUnit,
  parseSyllabus,
} from "@/lib/syllabus/parse-syllabus";
import type { ParsedSubject, SyllabusUnit } from "@/types";

export const runtime = "nodejs";
export const maxDuration = 120;

const RequestSchema = z
  .object({
    filename: z.string().trim().max(200).optional(),
    mimeType: z.string().trim().max(120).optional(),
    /** Base64 (no data-URL prefix) for PDFs. */
    base64: z.string().min(1).max(20_000_000).optional(),
    /** Plain text for pasted syllabi and DOC/DOCX/TXT extracted client-side. */
    text: z.string().min(1).max(400_000).optional(),
  })
  .refine((value) => Boolean(value.base64 || value.text), {
    message: "Provide either a document or pasted text.",
  });

const MAX_TEXT_CHARS = 60_000;
const MAX_AI_INPUT_CHARS = 24_000;

/**
 * Student-initiated syllabus parsing.
 *
 * - PDFs: text is extracted server-side (providers reject raw PDF parts).
 * - Text/DOCX/paste: the client already extracted plain text.
 * - Structuring uses the routed LLM when configured, with a deterministic
 *   parser as fallback so the import always works.
 *
 * This route never writes to the database, never contacts CUIMS and never
 * receives CUIMS credentials.
 */
export async function POST(request: Request) {
  const auth = await authorizeApiRequest(request, {
    scope: "syllabus-import-parse",
    limit: 10,
    windowMs: 60_000,
  });
  if (!auth.ok) return auth.response;

  const parsed = RequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Provide a syllabus document or pasted text." }, { status: 400 });
  }

  const { filename, mimeType, base64, text } = parsed.data;
  const warnings: string[] = [];
  let extractedText = (text || "").trim();

  if (!extractedText && base64) {
    const isPdf = mimeType === "application/pdf" || /\.pdf$/i.test(filename || "");
    if (!isPdf) {
      return NextResponse.json(
        { error: "Only PDFs can be processed here. Please paste the text or upload a PDF/DOCX." },
        { status: 415 }
      );
    }
    try {
      const cleaned = base64.replace(/^data:[^;]+;base64,/, "").replace(/\s/g, "");
      const extraction = await extractPdfTextFromBase64(cleaned, filename || "syllabus.pdf", {
        signal: request.signal,
      });
      extractedText = extraction.text.trim();
      if (extraction.truncated) {
        warnings.push("The document was long; only the readable portion was imported.");
      }
    } catch (error) {
      console.warn("[syllabus-import] PDF extraction failed:", error instanceof Error ? error.message : error);
      return NextResponse.json(
        { error: "The PDF could not be read. Try a text-based PDF, or paste the syllabus text." },
        { status: 502 }
      );
    }
  }

  if (!extractedText) {
    return NextResponse.json(
      { error: "No readable text was found. Try a different file or paste the syllabus." },
      { status: 422 }
    );
  }

  const fallbackTitle = (filename || "Imported Subject").replace(/\.[a-z0-9]+$/i, "").slice(0, 100);
  let subjects: ParsedSubject[] = [];
  let usedAi = false;

  if (isAnyProviderConfigured()) {
    try {
      const aiSubjects = await structureWithAi(extractedText, fallbackTitle, request.signal);
      if (aiSubjects.length) {
        subjects = aiSubjects;
        usedAi = true;
      }
    } catch (error) {
      warnings.push("Automatic structuring was unavailable; a basic outline was used.");
      console.warn("[syllabus-import] AI structuring failed:", error instanceof Error ? error.message : error);
    }
  }

  if (!subjects.length) {
    subjects = parseSyllabus(extractedText, fallbackTitle);
  }

  return NextResponse.json({
    text: extractedText.slice(0, MAX_TEXT_CHARS),
    subjects,
    usedAi,
    warnings,
  });
}

const STRUCTURING_PROMPT = `You extract syllabus structure from university documents.

Return ONLY a valid JSON object (no markdown, no commentary) with this exact shape:
{
  "subjects": [
    {
      "title": "Subject name",
      "code": "SUBJECT CODE or empty string",
      "semester": "semester number/name or empty string",
      "description": "one short line",
      "units": [
        {
          "title": "Unit 1: ...",
          "topics": [
            { "title": "Topic", "subtopics": ["Subtopic", "..."] }
          ]
        }
      ]
    }
  ]
}

Rules:
- One entry per distinct subject/course found in the document.
- Use the document's own unit/module/chapter titles and numbering.
- Put every listed topic under its unit; nest sub-points as subtopics.
- Never invent content that is not in the document. Use empty arrays when unknown.`;

interface AiUnitShape {
  title?: unknown;
  topics?: unknown;
}

function toUnits(raw: unknown): SyllabusUnit[] {
  if (!Array.isArray(raw)) return [];
  const units: SyllabusUnit[] = [];
  for (const unit of raw as AiUnitShape[]) {
    const title = typeof unit?.title === "string" ? unit.title.trim() : "";
    const topics = Array.isArray(unit?.topics) ? unit.topics : [];
    const built = createEmptyUnit(title || "Unit");
    for (const topic of topics as Array<{ title?: unknown; subtopics?: unknown }>) {
      const topicTitle = typeof topic?.title === "string" ? topic.title.trim() : "";
      const builtTopic = createEmptyTopic(topicTitle || "Topic");
      if (Array.isArray(topic?.subtopics)) {
        for (const sub of topic.subtopics) {
          const value = typeof sub === "string" ? sub.trim() : "";
          if (value) builtTopic.subtopics.push(createEmptySubtopic(value));
        }
      }
      if (builtTopic.title.length > 0) built.topics.push(builtTopic);
    }
    if (built.title.length > 0 || built.topics.length > 0) units.push(built);
  }
  return units;
}

function toSubjects(raw: unknown): ParsedSubject[] {
  if (!Array.isArray(raw)) return [];
  const subjects: ParsedSubject[] = [];
  for (const entry of raw as Array<Record<string, unknown>>) {
    const title = typeof entry?.title === "string" ? entry.title.trim() : "";
    if (!title) continue;
    subjects.push({
      title,
      code: typeof entry.code === "string" && entry.code.trim() ? entry.code.trim() : undefined,
      semester: typeof entry.semester === "string" && entry.semester.trim() ? entry.semester.trim() : undefined,
      description:
        typeof entry.description === "string" && entry.description.trim() ? entry.description.trim() : undefined,
      units: toUnits(entry.units),
    });
  }
  return subjects;
}

async function structureWithAi(
  text: string,
  fallbackTitle: string,
  signal: AbortSignal
): Promise<ParsedSubject[]> {
  const result = await generateRoutedChat({
    messages: [
      {
        role: "user",
        content: `Document name: ${fallbackTitle}\n\nSyllabus text:\n${text.slice(0, MAX_AI_INPUT_CHARS)}`,
      },
    ],
    systemInstruction: STRUCTURING_PROMPT,
    effort: { temperature: 0.1, maxTokens: 4096 },
    effortLevel: "medium",
    responseFormat: { type: "json_object" },
    abortSignal: signal,
  });

  const cleaned = result.text.replace(/```json/gi, "").replace(/```/g, "").trim();
  if (!cleaned) return [];
  let payload: unknown;
  try {
    payload = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start < 0 || end <= start) return [];
    payload = JSON.parse(cleaned.slice(start, end + 1));
  }
  const subjects = toSubjects((payload as { subjects?: unknown })?.subjects);
  return subjects.slice(0, 40);
}

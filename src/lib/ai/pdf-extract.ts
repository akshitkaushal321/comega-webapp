/**
 * PDF text extraction for document understanding.
 *
 * Live capability probes (2026-12-12) showed NVIDIA Nemotron 3.5 Super VL
 * rejects every raw-PDF part format (`image_url`, `file`, `input_file`)
 * with HTTP 422, and Groq GPT-OSS rejects non-string message content.
 * Documents therefore follow an extract-then-reason pipeline:
 *  1. Extract readable text from the PDF (this helper, Gemini OCR — works for
 *     both text-based and scanned PDFs).
 *  2. Answer over the extracted text through the provider router
 *     (Groq normally, NVIDIA for complex/high-effort requests).
 *
 * Large PDFs no longer fail at the provider output limit: extraction resumes
 * with continuation rounds until the document ends or the round budget is
 * exhausted, in which case the readable portion is returned with
 * `truncated: true` so callers can index/answer from it while reporting the
 * gap explicitly instead of silently losing content.
 *
 * Images do NOT go through this helper — they are sent to NVIDIA vision
 * directly by the provider router.
 */

import { getGeminiClient } from "./gemini.ts";

export interface PdfPageText {
  pageNumber: number;
  text: string;
}

export interface PdfExtractionResult {
  text: string;
  truncated: boolean;
  pages: PdfPageText[];
  pageCount: number;
}

export interface PdfExtractOptions {
  maxOutputTokens?: number;
  /** Continuation rounds after an output-limit stop (default 6). */
  maxRounds?: number;
  signal?: AbortSignal;
}

const EXTRACTION_RULES = [
  "Begin each PDF page with its own line containing only `[Page N]` (the real PDF page number).",
  "Use markdown headings (#, ##, ###) for section and chapter titles.",
  "Reproduce tables as markdown tables with the same rows and cells.",
  "Transcribe equations and formulas faithfully (plain text or LaTeX-style).",
  "For diagrams/figures/charts, write one line `[Diagram: <what it shows>]` instead of skipping them.",
  "Preserve reading order and return ONLY the extracted text.",
].join("\n");

/**
 * Splits `[Page N]`-marked extraction text back into per-page segments.
 * Text without markers is returned as a single page-1 segment.
 */
export function splitExtractionPages(text: string): PdfPageText[] {
  const parts: PdfPageText[] = [];
  const marker = /^\[Page (\d+)\][^\n]*$/gm;
  let match: RegExpExecArray | null;
  let lastIndex = 0;
  let lastPage = 0;
  let sawMarker = false;
  while ((match = marker.exec(text)) !== null) {
    sawMarker = true;
    const before = text.slice(lastIndex, match.index).trim();
    if (before) parts.push({ pageNumber: lastPage || 1, text: before });
    lastPage = Number(match[1]) || 1;
    lastIndex = match.index + match[0].length;
  }
  if (!sawMarker) return text.trim() ? [{ pageNumber: 1, text: text.trim() }] : [];
  const tail = text.slice(lastIndex).trim();
  if (tail) parts.push({ pageNumber: lastPage || 1, text: tail });
  return parts;
}

/**
 * Appends a continuation round to the text extracted so far, removing any
 * repeated overlap where the model restated the tail of the previous round.
 */
export function mergeExtractionContinuation(current: string, next: string): string {
  const incoming = next.trim();
  if (!incoming) return current;
  if (!current) return incoming;
  // Find the longest prefix of `incoming` that already ends `current`
  // (the model restating the previous round's tail), down to a short
  // 12-char overlap, and cut the restated part.
  for (const len of [240, 160, 120, 80, 40, 20, 14, 12]) {
    if (len > incoming.length) continue;
    const probe = incoming.slice(0, len);
    const at = current.lastIndexOf(probe);
    if (at >= 0 && at + len >= current.length - 2) {
      return `${current.slice(0, at + len).trimEnd()}\n${incoming.slice(len).trimStart()}`.trimEnd();
    }
  }
  return `${current.trimEnd()}\n${incoming}`;
}

/**
 * Extracts educational text from a base64-encoded PDF.
 *
 * Continues across provider output-limit stops (up to `maxRounds` extra
 * rounds) so large scanned/text PDFs are extracted in full where possible.
 * Returns the readable portion with `truncated: true` only when the round
 * budget is exhausted — callers must surface that state, never drop it
 * silently. Throws only on provider/request failure.
 */
export async function extractPdfTextFromBase64(
  base64: string,
  filename: string,
  options: PdfExtractOptions = {}
): Promise<PdfExtractionResult> {
  const ai = getGeminiClient();
  const maxOutputTokens = options.maxOutputTokens ?? 8192;
  const maxRounds = Math.max(0, options.maxRounds ?? 6);

  const initialPrompt = `Extract ALL readable educational text from ${filename} — including scanned/image pages (OCR them). ${EXTRACTION_RULES}`;
  let combined = "";
  let truncated = false;

  for (let round = 0; round <= maxRounds; round++) {
    const prompt =
      round === 0
        ? initialPrompt
        : [
            `Continuing extraction of ${filename}. The previous output ended with the text below.`,
            "Continue the extraction from EXACTLY where that text stopped, without repeating any of it.",
            EXTRACTION_RULES,
            "",
            "--- PREVIOUS OUTPUT TAIL ---",
            combined.slice(-1500),
          ].join("\n");

    const result = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
      contents: [
        {
          role: "user",
          parts: [
            { text: prompt },
            { inlineData: { mimeType: "application/pdf", data: base64 } },
          ],
        },
      ],
      config: {
        maxOutputTokens,
        ...(options.signal ? { abortSignal: options.signal } : {}),
      },
    });

    const finishReason = String(result.candidates?.[0]?.finishReason || "").toUpperCase();
    const roundText = result.text?.trim() || "";
    combined = mergeExtractionContinuation(combined, roundText);

    if (finishReason !== "MAX_TOKENS") {
      truncated = false;
      break;
    }
    truncated = true;
    if (!roundText) break;
  }

  const text = combined.trim();
  const pages = splitExtractionPages(text);
  return { text, truncated, pages, pageCount: pages.length };
}

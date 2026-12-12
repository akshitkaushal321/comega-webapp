/**
 * PDF text extraction for document understanding.
 *
 * Live capability probes (2026-12-12) showed NVIDIA Nemotron 3.5 Super VL
 * rejects every raw-PDF part format (`image_url`, `file`, `input_file`)
 * with HTTP 422, and Groq GPT-OSS rejects non-string message content.
 * Documents therefore follow an extract-then-reason pipeline:
 *  1. Extract readable text from the PDF (this helper, Gemini OCR).
 *  2. Answer over the extracted text through the provider router
 *     (Groq normally, NVIDIA for complex/high-effort requests).
 *
 * Images do NOT go through this helper — they are sent to NVIDIA vision
 * directly by the provider router.
 */

import { getGeminiClient } from "./gemini.ts";

export interface PdfExtractionResult {
  text: string;
  truncated: boolean;
}

/**
 * Extracts educational text from a base64-encoded PDF.
 * On output-limit truncation the partial text is returned with
 * `truncated: true` so callers can index/answer from the readable portion
 * instead of failing the whole document.
 */
export async function extractPdfTextFromBase64(
  base64: string,
  filename: string,
  options: { maxOutputTokens?: number; signal?: AbortSignal } = {}
): Promise<PdfExtractionResult> {
  const ai = getGeminiClient();
  const result = await ai.models.generateContent({
    model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Extract the readable educational text from ${filename}. Preserve headings, equations and section order. Return only the extracted text.`,
          },
          { inlineData: { mimeType: "application/pdf", data: base64 } },
        ],
      },
    ],
    config: {
      maxOutputTokens: options.maxOutputTokens ?? 8192,
      ...(options.signal ? { abortSignal: options.signal } : {}),
    },
  });

  const finishReason = result.candidates?.[0]?.finishReason;
  const text = result.text?.trim() || "";
  if (String(finishReason || "").toUpperCase() === "MAX_TOKENS") {
    console.warn(`[pdf-extract] Truncated at provider output limit for ${filename} (${text.length} chars retained).`);
    return { text, truncated: true };
  }
  return { text, truncated: false };
}

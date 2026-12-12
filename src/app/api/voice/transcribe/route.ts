import { NextRequest, NextResponse } from "next/server";
import { getGeminiClient } from "@/lib/ai/gemini";
import { authorizeApiRequest } from "@/lib/api-auth";

/**
 * Multilingual Speech-to-Text API Route
 * Powered by Google Gemini Audio Understanding.
 * Accepts audio data and returns exact verbatim transcription in the original language & script.
 */
export async function POST(req: NextRequest) {
  const auth = await authorizeApiRequest(req, { scope: "voice-transcribe", limit: 20 });
  if (!auth.ok) return auth.response;

  try {
    const formData = await req.formData();
    const audioFile = formData.get("audio") as Blob | null;

    if (!audioFile) {
      return NextResponse.json(
        { error: "Audio file is required" },
        { status: 400 }
      );
    }

    const arrayBuffer = await audioFile.arrayBuffer();
    const base64Audio = Buffer.from(arrayBuffer).toString("base64");
    const mimeType = audioFile.type || "audio/webm";

    const ai = getGeminiClient();

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: [
        {
          role: "user",
          parts: [
            {
              inlineData: {
                mimeType,
                data: base64Audio,
              },
            },
            {
              text: `You are an accurate multilingual speech-to-text transcriber for student academic queries.
TASK:
- Listen to this audio recording and transcribe what was spoken verbatim.
- Detect the spoken language automatically.
- If spoken in Hinglish (Hindi words spoken and commonly written in Roman/English alphabet, e.g. "Mujhe Internet Ethics ke notes de do"), transcribe it in accurate Roman Hinglish script.
- If spoken in pure Hindi, transcribe in Devanagari script.
- If spoken in English, transcribe in English.
- Do NOT translate, summarize, or answer the question.
- Do NOT add timestamps, markdown formatting, or quotes.
- Return ONLY the exact transcribed text.`,
            },
          ],
        },
      ],
      config: {
        temperature: 0.1,
      },
    });

    const transcription = response.text?.trim() || "";

    return NextResponse.json({
      text: transcription,
      success: true,
    });
  } catch (error: unknown) {
    console.error("Audio transcription error:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      {
        error: "Could not transcribe audio right now.",
        success: false,
      },
      { status: 500 }
    );
  }
}

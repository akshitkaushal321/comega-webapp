import { NextRequest, NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";

export const runtime = "nodejs";
export const maxDuration = 20;

const GROQ_API_KEY = process.env.GROQ_API_KEY ?? "";

/** Strip markdown so TTS reads naturally */
function cleanForTTS(text: string): string {
  if (!text) return "";
  let t = text;
  t = t.replace(/```resource[\s\S]*?```/gi, "");
  t = t.replace(/```[\s\S]*?```/g, "code block.");
  t = t.replace(/`([^`]+)`/g, "$1");
  t = t
    .split("\n")
    .filter((l) => !(l.trim().startsWith("|") && l.trim().endsWith("|")))
    .join("\n");
  t = t.replace(/^#{1,6}\s+/gm, "");
  t = t.replace(/\*\*([^*]+)\*\*/g, "$1");
  t = t.replace(/\*([^*]+)\*/g, "$1");
  t = t.replace(/\$\$([\s\S]*?)\$\$/g, "$1");
  t = t.replace(/\$([^$]+)\$/g, "$1");
  t = t.replace(/^>\s+/gm, "");
  t = t.replace(/^[\s•*\-–]+\s*/gm, "");
  t = t.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  t = t.replace(/\n{2,}/g, ". ");
  t = t.replace(/\n/g, " ");
  t = t.replace(/\s{2,}/g, " ").trim();
  return t;
}

/**
 * Groq Orpheus — English Indian-accent male voice.
 * Already on your Groq account, no extra cost.
 */
async function callGroqOrpheus(text: string): Promise<ArrayBuffer> {
  const res = await fetch("https://api.groq.com/openai/v1/audio/speech", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${GROQ_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "canopylabs/orpheus-v1-english",
      input: text.slice(0, 2000),
      voice: "dan",           // natural warm male voice
      response_format: "wav",
    }),
  });

  if (!res.ok) {
    const err = await res.text().catch(() => res.statusText);
    throw new Error(`Groq Orpheus ${res.status}: ${err}`);
  }
  return res.arrayBuffer();
}

export async function POST(req: NextRequest) {
  const auth = await authorizeApiRequest(req, { scope: "voice-speak", limit: 30 });
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as { text?: string };
    const rawText = body?.text;

    if (!rawText || typeof rawText !== "string" || !rawText.trim()) {
      return NextResponse.json({ error: "Missing text" }, { status: 400 });
    }

    const cleanText = cleanForTTS(rawText).slice(0, 2000);
    if (!cleanText) {
      return NextResponse.json({ error: "Text empty after cleanup" }, { status: 400 });
    }

    if (!GROQ_API_KEY) {
      return NextResponse.json({ error: "GROQ_API_KEY not set" }, { status: 503 });
    }

    const audioBuffer = await callGroqOrpheus(cleanText);

    return new NextResponse(audioBuffer, {
      status: 200,
      headers: {
        "Content-Type": "audio/wav",
        "Content-Length": String(audioBuffer.byteLength),
        "X-TTS-Engine": "groq-orpheus",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[/api/voice/speak]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not generate audio right now." }, { status: 500 });
  }
}

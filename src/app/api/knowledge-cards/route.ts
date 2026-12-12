import { NextResponse } from "next/server";
import { z } from "zod";
import { generateKnowledgeCards } from "@/lib/ai/knowledge-cards";
import { authorizeApiRequest } from "@/lib/api-auth";

const CardRequestSchema = z.object({
  question: z.string().trim().min(2).max(4000),
  answer: z.string().trim().min(2).max(40000),
  subjectTitle: z.string().trim().max(200).optional(),
  language: z.enum(["en", "hi", "hinglish"]).default("en"),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(10000),
      })
    )
    .max(16)
    .optional(),
});

/**
 * Contextual follow-up cards for a completed tutor answer.
 * Combines NLP + Context Awareness with AI gap analysis and deterministic scoring.
 */
export async function POST(req: Request) {
  const auth = await authorizeApiRequest(req, { scope: "knowledge-cards", limit: 20 });
  if (!auth.ok) return auth.response;

  const parsed = CardRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid knowledge-card request" }, { status: 400 });
  }

  try {
    const cards = await generateKnowledgeCards(parsed.data);
    return NextResponse.json(
      { cards },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Knowledge card generation failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Could not build knowledge cards right now." }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { createImageRetrievalSystem } from "@/lib/sism/image-search";
import { authorizeApiRequest } from "@/lib/api-auth";

const ImageRequestSchema = z.object({
  query: z.string().trim().min(2).max(300),
  count: z.number().int().min(1).max(2).default(2),
});

/**
 * Standalone real-web image lookup. No LLM generation and no text RAG.
 * Returns at most two source-linked images for the chat UI.
 */
export async function POST(req: Request) {
  const auth = await authorizeApiRequest(req, { scope: "images-search", limit: 20 });
  if (!auth.ok) return auth.response;

  const parsed = ImageRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid image request" }, { status: 400 });
  }

  try {
    const result = await createImageRetrievalSystem().search({
      query: parsed.data.query,
      count: parsed.data.count,
      abortSignal: AbortSignal.timeout(8_000),
    });
    return NextResponse.json(
      { images: result.images, degraded: result.degraded ?? null },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Image search failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Image search failed. Please try again." }, { status: 502 });
  }
}

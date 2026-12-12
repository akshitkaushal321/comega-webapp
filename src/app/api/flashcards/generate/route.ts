import { NextResponse } from "next/server";
import type { Flashcard, FlashcardDeck } from "@/types/flashcard";
import { researchExternal } from "@/lib/ai/external-search";
import { detectLanguage, languageDirective } from "@/lib/ai/nlp";
import { authorizeApiRequest } from "@/lib/api-auth";
import { generateRoutedChat, isAnyProviderConfigured } from "@/lib/ai/provider-router";

export async function POST(req: Request) {
  const auth = await authorizeApiRequest(req, { scope: "flashcards-generate", limit: 10 });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const {
      subjectId = "general",
      subjectTitle = "General Study",
      topic = "",
      count = 5,
      source = "subject_notes",
      responseLanguage = "auto",
    } = body;

    // Language matching: explicit setting wins; "auto" follows the topic text.
    const language =
      responseLanguage === "en" || responseLanguage === "hi" || responseLanguage === "hinglish"
        ? responseLanguage
        : detectLanguage(`${topic} ${subjectTitle}`);

    if (!isAnyProviderConfigured()) {
      // No silent placeholder decks: either real cards are generated or the
      // caller is told the service is not configured.
      return NextResponse.json(
        { error: "Flashcard generation is not configured on this server.", code: "NOT_CONFIGURED" },
        { status: 503 }
      );
    }

    const research = await researchExternal({
      question: topic || `${subjectTitle} revision`,
      subjectTitle,
      subjectId,
      effort: "medium",
    });
    const primarySourceUrl = research.sources[0]?.url;
    const externalContext = research.sources.length
      ? `\n\nEXTERNAL RESEARCH (supplement general knowledge; never invent URLs):\n${research.formattedContext}`
      : "";

    const systemPrompt = `You are Comega AI Study Engine. Create ${count} high-yield, academically rigorous flashcards for the student.
Target subject: "${subjectTitle}"
${topic ? `Specific focus/topic: "${topic}"` : ""}${externalContext}

${languageDirective(language, { json: true })}

RULES:
1. "front" must be a crisp conceptual question, key term, or code prompt that tests understanding (not trivial trivia).
2. "back" must be the core definition, solution, or mechanism in 1-2 clear sentences.
3. "explanation" must provide deeper context, why it matters, or a memory hook.
4. "sourceNote" should be a realistic textbook/notes section locator (e.g., "${subjectTitle} Core Notes, Section 2").
5. If a card is based on an external source, set "sourceUrl" to that exact URL. Never invent a URL.
6. Return ONLY a valid JSON array of objects with no markdown backticks, no preamble, and no commentary.

OUTPUT FORMAT (JSON ARRAY ONLY):
[
  {
    "topic": "Topic Name",
    "front": "Question/Prompt here",
    "back": "Direct answer here",
    "explanation": "Why this mechanism works",
    "sourceNote": "Page/Section reference",
    "sourceUrl": ""
  }
]`;

    let content = "";
    try {
      const result = await generateRoutedChat({
        messages: [
          {
            role: "user",
            content: `Generate ${count} flashcards for ${subjectTitle}${topic ? ` covering ${topic}` : ""}.`,
          },
        ],
        systemInstruction: systemPrompt,
        effort: { temperature: 0.4, maxTokens: 2048 },
        effortLevel: "medium",
      });
      content = result.text;
    } catch (e) {
      console.warn("Flashcard generation failed on routed provider:", e instanceof Error ? e.message : e);
    }

    // Parse the JSON array from response
    let parsedCards: Array<{
      topic?: string;
      front?: string;
      back?: string;
      explanation?: string;
      sourceNote?: string;
      sourceUrl?: string;
    }> = [];

    try {
      const cleaned = content.replace(/```json/gi, "").replace(/```/g, "").trim();
      parsedCards = JSON.parse(cleaned);
    } catch {
      return NextResponse.json(
        { error: "The generator returned an unreadable response. Please try again.", code: "UNPARSEABLE" },
        { status: 502 }
      );
    }

    if (!Array.isArray(parsedCards)) {
      return NextResponse.json(
        { error: "The generator returned no usable flashcards.", code: "EMPTY" },
        { status: 502 }
      );
    }

    const deckId = `deck-${Date.now()}`;
    const cards: Flashcard[] = parsedCards
      .filter((item) => item && typeof item.front === "string" && item.front.trim() && typeof item.back === "string" && item.back.trim())
      .slice(0, Math.max(1, Math.min(20, count)))
      .map((item, idx) => ({
        id: `card-${deckId}-${idx + 1}`,
        deckId,
        topic: item.topic || topic || subjectTitle,
        front: item.front!.trim(),
        back: item.back!.trim(),
        explanation: item.explanation,
        sourceNote: item.sourceNote || `${subjectTitle} Notes`,
        sourceUrl: item.sourceUrl || primarySourceUrl,
      }));

    if (cards.length === 0) {
      return NextResponse.json(
        { error: "The generator returned no usable flashcards.", code: "EMPTY" },
        { status: 502 }
      );
    }

    const deck: FlashcardDeck = {
      id: deckId,
      title: topic ? `${topic} Flashcards` : `${subjectTitle} Revision Deck`,
      description: topic
        ? `Targeted active recall deck covering ${topic}.`
        : `AI-curated revision flashcards for ${subjectTitle}.`,
      subjectId,
      subjectTitle,
      cardCount: cards.length,
      cards,
      source,
      createdAt: new Date().toISOString(),
      masteryScore: 0,
    };

    return NextResponse.json({ deck, generatedLocally: false });
  } catch (err) {
    console.error("Flashcard generation error:", err);
    return NextResponse.json({ error: "Failed to generate flashcards" }, { status: 500 });
  }
}

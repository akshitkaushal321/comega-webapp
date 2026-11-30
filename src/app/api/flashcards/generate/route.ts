import { NextResponse } from "next/server";
import Groq from "groq-sdk";
import type { Flashcard, FlashcardDeck } from "@/types/flashcard";
import { generateLocalDeck } from "@/lib/flashcards/flashcard-store";
import { researchExternal } from "@/lib/ai/external-search";
import { detectLanguage, languageDirective } from "@/lib/ai/nlp";

const PRIMARY_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
const FALLBACK_MODEL = "openai/gpt-oss-20b";

export async function POST(req: Request) {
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

    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
      // Graceful fallback to local generation
      const fallbackDeck = generateLocalDeck({
        subjectId,
        subjectTitle,
        topic,
        count,
        source,
      });
      return NextResponse.json({ deck: fallbackDeck, generatedLocally: true });
    }

    const groq = new Groq({ apiKey });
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
    const models = [PRIMARY_MODEL, FALLBACK_MODEL];

    for (const model of models) {
      try {
        const completion = await groq.chat.completions.create({
          model,
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: `Generate ${count} flashcards for ${subjectTitle}${topic ? ` covering ${topic}` : ""}.`,
            },
          ],
          temperature: 0.4,
          max_tokens: 2048,
        });

        content = completion.choices[0]?.message?.content || "";
        if (content.trim()) break;
      } catch (e) {
        console.warn(`Groq flashcard generation failed on ${model}:`, e);
      }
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
      // If parsing fails, fall back locally
      const fallback = generateLocalDeck({ subjectId, subjectTitle, topic, count, source });
      return NextResponse.json({ deck: fallback, generatedLocally: true });
    }

    const deckId = `deck-${Date.now()}`;
    const cards: Flashcard[] = parsedCards.map((item, idx) => ({
      id: `card-${deckId}-${idx + 1}`,
      deckId,
      topic: item.topic || topic || subjectTitle,
      front: item.front || `Explain ${item.topic || subjectTitle}`,
      back: item.back || "Fundamental concept explanation.",
      explanation: item.explanation,
      sourceNote: item.sourceNote || `${subjectTitle} Notes`,
      sourceUrl: item.sourceUrl || primarySourceUrl,
    }));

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

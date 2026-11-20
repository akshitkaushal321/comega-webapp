import { GeneratedResource, GeneratedResourceType } from "@/types";

interface ParsedResourceBlock {
  type: GeneratedResourceType;
  title: string;
  description: string;
  itemCount?: number;
  pageCount?: number;
}

/**
 * Extracts embedded ```resource blocks from LLM output,
 * strips the raw block from the user-facing text, and constructs
 * first-class Comega GeneratedResource objects.
 */
export function extractResourcesFromResponse(
  rawText: string,
  subjectId: string,
  conversationId: string
): { cleanText: string; resources: GeneratedResource[] } {
  const resources: GeneratedResource[] = [];
  const resourceBlockRegex = /```resource\s*([\s\S]*?)\s*```/g;

  // Strip resource blocks once to get clean user-facing text
  const cleanText = rawText.replace(resourceBlockRegex, "").trim();

  // Extract all resource definitions without mutating stateful regex during iteration
  const matches = [...rawText.matchAll(/```resource\s*([\s\S]*?)\s*```/g)];
  for (const match of matches) {
    try {
      const parsed: ParsedResourceBlock = JSON.parse(match[1]);
      const validTypes: GeneratedResourceType[] = [
        "note",
        "quiz",
        "flashcard",
        "diagram",
        "summary",
      ];

      const resourceType = validTypes.includes(parsed.type) ? parsed.type : "note";

      resources.push({
        id: `res-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        type: resourceType,
        title: parsed.title || "Study Material",
        description: parsed.description || "Generated study resource",
        subjectId,
        conversationId,
        content: cleanText,
        itemCount: parsed.itemCount,
        pageCount: parsed.pageCount,
        createdAt: new Date().toISOString(),
      });
    } catch {
      // If parsing fails, ignore the block
    }
  }

  return { cleanText, resources };
}

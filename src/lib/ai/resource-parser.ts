import type { GeneratedResource, GeneratedResourceType } from "@/types";
import type { ReasoningEffort } from "@/lib/ai/effort";

interface ParsedResourceBlock {
  type: GeneratedResourceType;
  title: string;
  description: string;
  itemCount?: number;
  pageCount?: number;
  /** Self-contained Markdown note body — keeps the resource useful on its own. */
  content?: string;
  topics?: string[];
  level?: string;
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

      // Prefer a self-contained note body supplied inside the block. Some models
      // double-escape newlines, so normalise literal "\n" into real line breaks.
      const content = (parsed.content?.trim() || cleanText)
        .replace(/\\+n/g, "\n")
        .replace(/\\\n/g, "\n");
      const topics = Array.isArray(parsed.topics)
        ? parsed.topics.filter((topic): topic is string => typeof topic === "string" && topic.trim().length > 0).slice(0, 4).map((topic) => topic.trim().slice(0, 40))
        : undefined;
      resources.push({
        id: `res-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        type: resourceType,
        title: parsed.title || "Study Material",
        description: parsed.description || "Generated study resource",
        subjectId,
        conversationId,
        content,
        itemCount: parsed.itemCount,
        pageCount: parsed.pageCount,
        topics: topics?.length ? topics : undefined,
        level: typeof parsed.level === "string" ? parsed.level.trim().slice(0, 40) : undefined,
        readMinutes: Math.max(1, Math.ceil(content.length / 900)),
        createdAt: new Date().toISOString(),
      });
    } catch {
      // If parsing fails, ignore the block
    }
  }

  return { cleanText, resources };
}

export interface EnsureStudyNoteOptions {
  /** The student's chosen reasoning effort. */
  effort: ReasoningEffort;
  /** Conversation / casual-chat mode — study material is suppressed there. */
  compact: boolean;
  /** The student's message, used to title a generated note. */
  message?: string;
}

/**
 * Guarantees the study-material bar for substantive Medium/High study answers.
 *
 * The model is asked to emit a ```resource fence, but providers occasionally
 * skip it (or emit a malformed one). Rather than leaving the card missing, we
 * deterministically build a self-contained `note` from the answer itself.
 * Low effort and normal conversation keep the original, card-free behaviour.
 */
export function ensureStudyNoteResource(
  cleanText: string,
  resources: GeneratedResource[],
  subjectId: string,
  conversationId: string,
  options: EnsureStudyNoteOptions
): GeneratedResource[] {
  if (options.compact || options.effort === "low" || resources.length > 0) {
    return resources;
  }

  const body = cleanText.trim();
  // Only substantive study answers get a note — one-line replies stay clean.
  if (body.length < 240) return resources;

  const headings = body.match(/^#{2,3}\s+(.+)$/gm)?.map((line) =>
    line.replace(/^#{2,3}\s+/, "").trim()
  ) ?? [];
  const firstHeading = body.match(/^#{1,3}\s+(.+)$/m)?.[1]?.trim();
  const fromMessage = (options.message || "")
    .replace(/[#*_`]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 64);
  const title = firstHeading || fromMessage || "Study Notes";

  const descriptionLine = body
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line && !/^#{1,6}\s/.test(line) && !/^[>|`-]/.test(line));
  const description = descriptionLine
    ? descriptionLine.slice(0, 140) + (descriptionLine.length > 140 ? "…" : "")
    : "A concise study note generated from this answer.";
  const topics = headings
    .filter((heading) => heading !== firstHeading)
    .slice(0, 4)
    .map((heading) => heading.slice(0, 40));

  return [
    ...resources,
    {
      id: `res-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      type: "note",
      title,
      description,
      subjectId,
      conversationId,
      content: body,
      topics: topics.length ? topics : undefined,
      level: "Student",
      readMinutes: Math.max(1, Math.ceil(body.length / 900)),
      createdAt: new Date().toISOString(),
    },
  ];
}

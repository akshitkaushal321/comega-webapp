/**
 * Language detection and speech text sanitization utilities
 * for Comega's Multilingual Voice System.
 */

export type DetectedLanguage = "hi-IN" | "en-IN" | "en-US";

/**
 * Common Roman Hindi (Hinglish) keyword markers.
 */
const HINGLISH_MARKERS = new Set([
  "kya", "hai", "hain", "kaise", "kyun", "samjhao", "batao", "de", "do",
  "hota", "hoti", "hote", "karna", "karte", "sakte", "chahiye", "aur",
  "lekin", "islye", "iski", "iska", "iske", "mein", "par", "se", "ko",
  "ye", "yeh", "woh", "voh", "sabse", "kuch", "bahut", "accha", "thik",
  "samajh", "aasan", "tareeka", "banao", "likho", "padho", "karein",
]);

/**
 * Detects the dominant language and script of a given text.
 * - Devanagari script -> "hi-IN" (Hindi)
 * - Roman script with Hinglish markers -> "en-IN" (Indian English / Hinglish voice)
 * - Default -> "en-US"
 */
export function detectLanguage(text: string): DetectedLanguage {
  if (!text || !text.trim()) return "en-US";

  // 1. Check for Devanagari Unicode range: \u0900 - \u097F
  const devanagariCount = (text.match(/[\u0900-\u097F]/g) || []).length;
  if (devanagariCount > 3) {
    return "hi-IN";
  }

  // 2. Check for Hinglish (Roman Hindi) keywords
  const words = text
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1);

  if (words.length > 0) {
    let hinglishCount = 0;
    for (const word of words) {
      if (HINGLISH_MARKERS.has(word)) {
        hinglishCount++;
      }
    }

    // If 10% or at least 2 words match common Hinglish markers, treat as Hinglish (en-IN)
    if (hinglishCount >= 2 || (words.length <= 5 && hinglishCount >= 1)) {
      return "en-IN";
    }
  }

  return "en-US";
}

/**
 * Sanitizes markdown content for natural Text-To-Speech playback:
 * - Strips ```resource ... ``` JSON blocks
 * - Strips code fences and technical raw blocks
 * - Strips all emojis and pictographs completely so TTS never reads emoji names
 * - Strips markdown table rows (| ... |)
 * - Strips markdown headers, bullet stars, LaTeX delimiters ($)
 * - Normalizes whitespace, removes awkward symbols and citations
 */
export function prepareTextForSpeech(rawContent: string): string {
  if (!rawContent) return "";

  let cleaned = rawContent;

  // 1. Remove ```resource ... ``` JSON blocks
  cleaned = cleaned.replace(/```resource[\s\S]*?```/gi, "");

  // 2. Remove code blocks ```...```
  cleaned = cleaned.replace(/```[\s\S]*?```/g, "Code block omitted.");

  // 3. Remove inline code `...`
  cleaned = cleaned.replace(/`([^`]+)`/g, "$1");

  // 4. Remove all Emojis and Pictographs (crucial: avoids speech synthesis reading emoji descriptions)
  cleaned = cleaned.replace(/\p{Extended_Pictographic}/gu, "");
  cleaned = cleaned.replace(
    /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{FE00}-\u{FE0F}\u{1F900}-\u{1F9FF}\u{1FA70}-\u{1FAFF}]/gu,
    ""
  );

  // 5. Remove markdown tables (lines starting and ending with |)
  cleaned = cleaned
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      return !(trimmed.startsWith("|") && trimmed.endsWith("|"));
    })
    .join("\n");

  // 6. Remove headers (#, ##, ###)
  cleaned = cleaned.replace(/^#{1,6}\s+/gm, "");

  // 7. Remove bold/italic markers (**text**, *text*)
  cleaned = cleaned.replace(/\*\*([^*]+)\*\*/g, "$1");
  cleaned = cleaned.replace(/\*([^*]+)\*/g, "$1");
  cleaned = cleaned.replace(/__([^_]+)__/g, "$1");
  cleaned = cleaned.replace(/_([^_]+)_/g, "$1");

  // 8. Remove LaTeX math delimiters ($...$ or $$...$$)
  cleaned = cleaned.replace(/\$\$([\s\S]*?)\$\$/g, "$1");
  cleaned = cleaned.replace(/\$([^$]+)\$/g, "$1");

  // 9. Remove blockquotes (> )
  cleaned = cleaned.replace(/^>\s+/gm, "");

  // 10. Clean bullet characters (-, *, •, ~) at line beginnings
  cleaned = cleaned.replace(/^[\s•*\-–~]+\s*/gm, "");

  // 11. Clean markdown links [text](url) -> text
  cleaned = cleaned.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");

  // 12. Strip leftover tech characters that TTS reads out awkwardly
  cleaned = cleaned.replace(/[{}[\]<>~=|\\]/g, " ");

  // 13. Normalize multiple spaces / newlines
  cleaned = cleaned.replace(/\n{2,}/g, ". ");
  cleaned = cleaned.replace(/\n/g, " ");
  cleaned = cleaned.replace(/\s{2,}/g, " ").trim();

  return cleaned;
}

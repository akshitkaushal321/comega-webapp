/**
 * SISM · System 6 — Personality Adaptation
 *
 * Decides HOW to communicate. It never decides what facts to generate.
 *
 * Architecture:
 * - Stable preferences (from Memory) outrank a single casual message.
 * - Explicit temporary requests ("make it shorter") outrank stable defaults
 *   for that turn only.
 * - Task/format hard constraints (compact chat, exam structure) are applied
 *   on top, so a preference cannot break the response contract.
 * - NLP owns tone/language/emotion detection; this module only maps those
 *   signals into style directives.
 */

import type {
  PersonalityAdaptationSystem,
  SISMStyleDirectives,
  SISMTone,
} from "@/types/sism";
import { isCasualConversation } from "./conversation-mode.ts";

type PreferenceValue = string | number | boolean;
type Preferences = Record<string, PreferenceValue>;

interface StablePreferences {
  verbosity?: SISMStyleDirectives["verbosity"];
  emoji?: SISMStyleDirectives["emojiLevel"];
  tone?: NonNullable<SISMStyleDirectives["communicationStyle"]>;
  formatting?: NonNullable<SISMStyleDirectives["formatting"]>;
  explanation?: NonNullable<SISMStyleDirectives["explanationStyle"]>;
}

function pick(preferences: Preferences, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = preferences[key];
    if (typeof value === "string" && value.trim()) return value.trim().toLowerCase();
    if (typeof value === "number") return String(value);
    if (typeof value === "boolean") return value ? "on" : "off";
  }
  return undefined;
}

function verbosityOf(value?: string): StablePreferences["verbosity"] {
  if (!value) return undefined;
  if (["concise", "short", "brief", "small", "1", "false"].includes(value)) return "concise";
  if (["detailed", "long", "thorough", "full", "3"].includes(value)) return "detailed";
  if (["balanced", "medium", "normal", "2"].includes(value)) return "balanced";
  return undefined;
}

function emojiOf(value?: string): StablePreferences["emoji"] {
  if (!value) return undefined;
  if (["none", "off", "no", "never", "false"].includes(value)) return "none";
  if (["expressive", "many", "lots", "playful"].includes(value)) return "expressive";
  if (["light", "some", "on", "yes", "true"].includes(value)) return "light";
  return undefined;
}

function toneOf(value?: string): StablePreferences["tone"] {
  if (!value) return undefined;
  if (["formal", "professional", "precise"].includes(value)) return "professional";
  if (["friendly", "warm", "casual", "relaxed"].includes(value)) return "friendly";
  if (value === "neutral") return "neutral";
  return undefined;
}

function formattingOf(value?: string): StablePreferences["formatting"] {
  if (!value) return undefined;
  if (["structured", "bullets", "lists", "headings"].includes(value)) return "structured";
  if (["compact", "short", "plain", "prose", "oneparagraph"].includes(value)) return "compact";
  if (["plain", "nomarkdown", "text"].includes(value)) return "plain";
  return undefined;
}

function explanationOf(value?: string): StablePreferences["explanation"] {
  if (!value) return undefined;
  if (["stepwise", "steps", "step-by-step"].includes(value)) return "stepwise";
  if (["examples", "example", "worked"].includes(value)) return "examples";
  if (["brief", "short", "direct"].includes(value)) return "brief";
  return undefined;
}

function readStablePreferences(preferences: Preferences): StablePreferences {
  return {
    verbosity: verbosityOf(pick(preferences, ["verbosity", "responseLength", "length"])),
    emoji: emojiOf(pick(preferences, ["emojiLevel", "emoji", "emojis"])),
    tone: toneOf(
      pick(preferences, ["communicationStyle", "preferredTone", "style", "formality"])
    ),
    formatting: formattingOf(pick(preferences, ["formatting", "format", "responseFormat"])),
    explanation: explanationOf(
      pick(preferences, ["explanationStyle", "explainWith", "answerStyle"])
    ),
  };
}

export function createPersonalityAdaptationSystem(): PersonalityAdaptationSystem {
  return {
    adapt({ analysis, plan, preferences }) {
      const stable = readStablePreferences(preferences || {});
      const emotion = analysis.emotion || "neutral";
      // A real study question can be phrased casually ("okk ... kya hai"). Casual
      // delivery must not strip the structure from an academic answer, so compact
      // chat is reserved for genuinely conversational turns.
      const isConversation = isCasualConversation({
        requestKind: analysis.requestKind,
        intent: analysis.intent,
        resolvedQuestion: analysis.resolvedQuestion,
      });
      const requestedLength = analysis.verbosityRequest;
      // 1. Verbosity: explicit current request, then stable preference, then task.
      let verbosity: SISMStyleDirectives["verbosity"];
      if (requestedLength === "shorter") verbosity = "concise";
      else if (requestedLength === "longer") verbosity = "detailed";
      else if (isConversation) verbosity = "concise";
      else if (stable.verbosity) verbosity = stable.verbosity;
      else if (analysis.adaptiveProfile?.verbosity) verbosity = analysis.adaptiveProfile.verbosity;
      else if (plan.depth === "brief") verbosity = "concise";
      else if (plan.depth === "thorough") verbosity = "detailed";
      else verbosity = "balanced";

      // 2. Tone: a persistent style preference wins over one casual message.
      // NLP still owns `tone`; Personality adds the communication style.
      const tone: SISMTone =
        stable.tone === "professional"
          ? "formal"
          : stable.tone === "friendly"
            ? "casual"
            : stable.tone === "neutral"
              ? "neutral"
              : analysis.tone;
      let communicationStyle: NonNullable<SISMStyleDirectives["communicationStyle"]> =
        stable.tone || analysis.adaptiveProfile?.style ||
        (analysis.tone === "formal"
          ? "professional"
          : analysis.tone === "casual"
            ? "friendly"
            : "neutral");
      if (emotion === "negative" || emotion === "supportive" || emotion === "confusion") {
        communicationStyle =
          communicationStyle === "professional" ? "professional" : "friendly";
      }

      // 3. Emoji: only a stable preference may authorise expressive use. Study
      // answers stay clean so emojis never compete with the content.
      let emojiLevel: SISMStyleDirectives["emojiLevel"];
      if (stable.emoji) emojiLevel = stable.emoji;
      else if (analysis.adaptiveProfile?.emoji) emojiLevel = analysis.adaptiveProfile.emoji;
      else if (stable.tone !== "professional" && analysis.tone !== "formal" && ["sadness", "anxiety", "disappointment"].includes(analysis.emotionalSignal?.state || "")) emojiLevel = "light";
      else if (stable.tone !== "professional" && analysis.tone !== "formal" && analysis.emotionalSignal?.state === "confusion") emojiLevel = "light";
      else if (
        communicationStyle === "professional" ||
        emotion === "negative" ||
        emotion === "supportive" ||
        emotion === "confusion"
      ) emojiLevel = "none";
      else emojiLevel = "light";

      // 4. Formatting and explanation shape — style, not content.
      let formatting: NonNullable<SISMStyleDirectives["formatting"]>;
      if (requestedLength === "shorter") formatting = "compact";
      else if (stable.formatting) formatting = stable.formatting;
      else if (isConversation) formatting = "compact";
      else formatting = "structured";

      const explanationStyle: NonNullable<SISMStyleDirectives["explanationStyle"]> | undefined =
        stable.explanation ||
        (analysis.intent === "procedure" || analysis.intent === "causal"
          ? "stepwise"
          : analysis.intent === "comparison"
            ? "examples"
            : isConversation
              ? "brief"
              : undefined);

      const restrictions: string[] = [];
      const add = (rule: string) => {
        if (!restrictions.includes(rule)) restrictions.push(rule);
      };

      // Personality wording is emitted by the shared policy. This adapter
      // keeps only format and explanation preferences here.
      if (formatting === "structured")
        add("Use a `##` headline, short `###` subheadings and bullet or numbered lists so the answer is scannable at a glance; never return one dense paragraph.");
      if (formatting === "compact")
        add("Keep to a compact answer, but still structure explanatory content with a short heading and bullets or numbered steps — never one dense paragraph.");
      if (formatting === "plain") add("Use plain prose without markdown headings, tables or code fences.");

      if (verbosity === "concise") add("Keep to the essential answer; avoid extended tangents.");
      if (verbosity === "detailed") add("Give a complete, well-developed answer with the necessary depth.");

      if (explanationStyle === "stepwise") add("Explain step by step.");
      if (explanationStyle === "examples") add("Include one concrete worked example.");
      if (explanationStyle === "brief") add("Prefer a short direct explanation.");

      if (isConversation) add("Casual turn: keep it brief, but structure any explanatory answer with a short heading and bullets/steps instead of one dense paragraph.");

      return {
        tone,
        communicationStyle,
        register: analysis.language,
        emojiLevel,
        verbosity,
        formatting,
        explanationStyle,
        restrictions,
      };
    },
  };
}

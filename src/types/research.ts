import type { ReasoningEffort } from "../lib/ai/effort.ts";

export type AuthorityTier = 1 | 2 | 3;

export type EmotionalState = "neutral" | "happiness" | "sadness" | "frustration" | "anger" | "anxiety" | "confusion" | "excitement" | "disappointment" | "confidence";
/** Heuristic, request-scoped affect signal. Never persist this as a user trait. */
export interface EmotionalSignal {
  state: EmotionalState;
  intensity: number;
  confidence: number;
  secondaryState?: EmotionalState;
  mixed: boolean;
  sarcasm: boolean;
  inherited: boolean;
  shift?: { from: EmotionalState; to: EmotionalState };
  forgetRequested?: boolean;
}

/** Lightweight, recent-turn communication signals; request scoped, not a permanent personality profile. */
export interface AdaptiveCommunicationProfile {
  style?: "friendly" | "professional";
  humor?: "playful" | "subtle" | "avoid";
  emoji?: "light" | "expressive" | "none";
  verbosity?: "concise" | "detailed";
  confidence: number;
}

export type SourceType =
  | "primary_official"
  | "academic_paper"
  | "company_docs"
  | "secondary_press"
  | "opinion_blog"
  | "promotional";

export interface ExternalSource {
  id: number;
  title: string;
  url: string;
  domain: string;
  snippet: string;
  favicon: string;
  publishedDate?: string;
  score: number;
  authorityTier?: AuthorityTier;
  sourceType?: SourceType;
}

export interface QueryAnalysis {
  intent: "definition" | "comparison" | "procedure" | "exam_prep" | "current_info" | "calculation" | "causal" | "general";
  keyphrases: string[];
  language: "en" | "hi" | "hinglish";
  /** 0–1 certainty of the resolved language, after conversation fallback. */
  languageConfidence?: number;
  /** The message deliberately blends languages or scripts. */
  mixedLanguage?: boolean;
  /** The student asked for a specific language in this message. */
  languageExplicit?: boolean;
  /** Register detected from the user's own wording: casual, neutral or formal. */
  tone: "casual" | "neutral" | "formal";
  /** Emotional signal detected from the user's wording (NLP responsibility). */
  emotion?: "neutral" | "supportive" | "positive" | "negative" | "confusion";
  emotionalSignal?: EmotionalSignal;
  adaptiveProfile?: AdaptiveCommunicationProfile;
  /** Explicit temporary length request in the current message. */
  verbosityRequest?: "shorter" | "longer" | "simpler";
  /** The message refers back to an earlier turn ("it", "aur", "ye", etc.). */
  isFollowUp: boolean;
  /** What kind of continuation this is, so callers can react without re-searching. */
  followUpKind?: "reference" | "reaction" | "continuation" | "correction" | "elaboration" | "new";
  /** True when several antecedents are plausible and a short clarification is safer. */
  ambiguousFollowUp?: boolean;
  resolvedQuestion: string;
  /** Typo-tolerant, normalized copy of the message used for intent detection
   * and retrieval. Original `message` is always preserved for display. */
  normalizedQuery?: string;
  /** 0–1 certainty of the resolved intent, computed from pattern match strength. */
  intentConfidence?: number;
  queries: string[];
  /** Effort used for this analysis — shared by all downstream systems. */
  effort?: ReasoningEffort;
  /** Deterministic complexity of the question within the chosen effort. */
  complexity?: "simple" | "moderate" | "complex";
  /** Additional intents detected in multi-part requests (medium/high only). */
  secondaryIntents?: QueryAnalysis["intent"][];
  /** Response depth target, derived from effort plus complexity. */
  responseDepth?: "brief" | "structured" | "comprehensive";
  /** Deterministically extracted user constraints (mandatory vs. preferences). */
  constraints?: { mandatory: string[]; preferences: string[] };
  /** Topic change detection: whether this message starts a genuinely new topic. */
  topicChange?: { isNewTopic: boolean; confidence: number };
}

export interface ResearchResult {
  sources: ExternalSource[];
  formattedContext: string;
  analysis: QueryAnalysis;
}

/** A real image found on the web, with its source page — never AI-generated. */
export interface WebImage {
  id: string;
  /** Direct image URL served by the source website. */
  url: string;
  /** Title from the source page. */
  title: string;
  /** Human-readable source/domain name. */
  source: string;
  /** Original page the image came from. */
  pageUrl: string;
  /** Publication date when the provider supplies one, used to reject stale results. */
  publishedDate?: string;
  width?: number;
  height?: number;
}

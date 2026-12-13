import { analyseQuestion, summarizeSnippet } from "../ai/nlp.ts";
import { getGeminiClient, SUPPORTED_MODELS } from "../ai/gemini.ts";
import { exaSearch } from "../ai/exa.ts";
import type { AuthorityTier, ExternalSource, QueryAnalysis, ResearchResult, SourceType } from "@/types/research";

type Provider = "exa" | "tavily" | "brave" | "serper" | "gemini";

interface RawResult {
  title: string;
  url: string;
  snippet: string;
  rawContent?: string;
  publishedDate?: string;
  providerScore?: number;
}

const TIER1_DOMAINS = [
  "pib.gov.in", "meity.gov.in", "indiaai.gov.in", "ism.gov.in", "cdac.in",
  "hai.stanford.edu", "oecd.org", "arxiv.org", "mit.edu", "stanford.edu",
  "springer.com", "sciencedirect.com", "ieee.org", "nature.com", "science.org",
  "acm.org", "pubmed.ncbi.nlm.nih.gov", "semanticscholar.org", "nasa.gov", "europa.eu",
  "docs.nvidia.com", "docs.python.org", "developer.mozilla.org", "learn.microsoft.com",
  "docs.aws.amazon.com", "developer.apple.com", "pytorch.org", "tensorflow.org",
  "huggingface.co", "rfc-editor.org", "w3.org", "khanacademy.org", "wikipedia.org",
  "nist.gov", "nvidia.com", "openai.com", "anthropic.com", "deepmind.google",
  "ai.google", "research.google", "tata.com", "tatagroup.com", "tataelectronics.com",
];

const TIER2_DOMAINS = [
  "reuters.com", "apnews.com", "bloomberg.com", "ft.com", "economist.com",
  "wsj.com", "techcrunch.com", "arstechnica.com", "theverge.com", "wired.com",
  "thehindu.com", "indianexpress.com", "livemint.com", "economictimes.indiatimes.com",
  "business-standard.com", "tomshardware.com", "anandtech.com", "semianalysis.com",
  "geeksforgeeks.org", "github.com", "stackoverflow.com",
];

/**
 * Classifies a domain into authority tiers:
 * - Tier 1: Official gov / academic / research papers / official company & technical docs
 * - Tier 2: Credible industry, tech, & financial publications
 * - Tier 3: Blogs / unverified sources
 */
export function classifyAuthorityTier(domain: string): AuthorityTier {
  const lower = domain.toLowerCase();
  if (
    TIER1_DOMAINS.some((d) => lower === d || lower.endsWith(`.${d}`)) ||
    /^(docs|developer|developers|research|spec|specs)\./.test(lower) ||
    /\.(gov|edu|gov\.[a-z]{2}|ac\.[a-z]{2})$/.test(lower)
  ) {
    return 1;
  }
  if (TIER2_DOMAINS.some((d) => lower === d || lower.endsWith(`.${d}`))) {
    return 2;
  }
  return 3;
}

/**
 * Extracts 2–3 high-signal paragraphs from raw article/page text so exact
 * figures (budgets, dates, node sizes, GPU counts) survive into context.
 */
export function extractDeepExcerpt(
  rawText: string,
  keyphrases: string[],
  maxChars = 900
): string {
  const cleaned = rawText
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\r\n/g, "\n");

  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p.length >= 60);

  if (!paragraphs.length) return summarizeSnippet(cleaned, maxChars);

  const terms = keyphrases.map((k) => k.toLowerCase()).filter((k) => k.length >= 2);
  const scored = paragraphs.map((p, idx) => {
    const lower = p.toLowerCase();
    const hits = terms.filter((t) => lower.includes(t)).length;
    const hasNumbers = /\b\d+(?:\.\d+)?%|\b\d{4}\b|\$\d+|\b(?:crore|billion|million|nm|gpu|tf|mw)\b/i.test(p) ? 2 : 0;
    return { p, idx, score: hits * 3 + hasNumbers };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const picked: Array<{ p: string; idx: number }> = [];
  let used = 0;
  for (const item of scored) {
    if (used + item.p.length > maxChars && picked.length > 0) continue;
    picked.push({ p: item.p, idx: item.idx });
    used += item.p.length + 2;
    if (used >= maxChars || picked.length >= 3) break;
  }

  picked.sort((a, b) => a.idx - b.idx);
  const joined = picked.map((x) => x.p).join("\n\n");
  return joined.length > maxChars ? `${joined.slice(0, maxChars - 1).trim()}…` : joined;
}

const TIME_SENSITIVE_PATTERN =
  /\b(latest|recent|recently|today|current|currently|now|newest|updated?|202[4-9]|203\d|as\s+of|so\s+far|to\s+date|onboarded|deployed|commissioned|price|release|released|version|breaking|news|winner|champion|ceo|president|legislation|regulation|stats|statistics)\b/i;

/** Returns true when a query asks for post-cutoff, current, or time-sensitive facts. */
export function isTimeSensitiveQuery(question: string): boolean {
  return TIME_SENSITIVE_PATTERN.test(question);
}

/**
 * Questions that explicitly point at the student's own material are answered
 * from internal hybrid RAG — fetching the web for "my notes" adds noise.
 */
const INTERNAL_DOCUMENT_PATTERN =
  /\b(?:my|our|uploaded|attached|provided)\b[^.]{0,30}\b(?:notes?|documents?|files?|pdfs?|slides?|syllabus|textbook|material|resources?)\b/i;

/**
 * Deterministic research policy for both tutor apps (web + mobile).
 *
 * Casual conversation never searches the web. Knowledge questions search only
 * at medium/high effort; low effort stays fast. Internal-document questions
 * stay on internal hybrid RAG. Image/PDF attachments force fast semantic
 * research on, regardless of the text classification, because those turns need
 * verified factual context — but they never use the slower deep-lite pass.
 */
export type ResearchMode = "off" | "auto" | "deep-lite";

export interface ResearchDecision {
  mode: ResearchMode;
  reason:
    | "user_disabled"
    | "attachments_forced"
    | "casual_conversation"
    | "internal_document"
    | "low_effort"
    | "medium_effort_knowledge"
    | "high_effort_knowledge";
}

export function resolveResearchPolicy(params: {
  useExternalResearch: boolean;
  requestKind: "research" | "conversation";
  intent?: string;
  question: string;
  /** Defaults to medium so legacy callers keep their behaviour. */
  effort?: "low" | "medium" | "high" | "max";
  /** Defaults to requestKind !== "research". */
  isCasual?: boolean;
  hasAttachments?: boolean;
}): ResearchDecision {
  if (!params.useExternalResearch) return { mode: "off", reason: "user_disabled" };

  // Attachments require verified web context even if the text alone looks
  // casual ("what is this?"). Use the fast semantic path, never deep-lite.
  if (params.hasAttachments) return { mode: "auto", reason: "attachments_forced" };

  const casual = params.isCasual ?? params.requestKind !== "research";
  if (casual || params.requestKind !== "research") {
    return { mode: "off", reason: "casual_conversation" };
  }
  if (INTERNAL_DOCUMENT_PATTERN.test(params.question)) {
    return { mode: "off", reason: "internal_document" };
  }

  const effort = params.effort ?? "medium";
  if (effort === "low") return { mode: "off", reason: "low_effort" };
  if (effort === "high" || effort === "max") {
    return { mode: "deep-lite", reason: "high_effort_knowledge" };
  }
  return { mode: "auto", reason: "medium_effort_knowledge" };
}

/**
 * Boolean compatibility wrapper used by older tests/callers.
 */
export function shouldTriggerExternalResearch(params: {
  useExternalResearch: boolean;
  requestKind: "research" | "conversation";
  intent: string;
  question: string;
  effort?: "low" | "medium" | "high" | "max";
  isCasual?: boolean;
  hasAttachments?: boolean;
}): boolean {
  return resolveResearchPolicy(params).mode !== "off";
}

/**
 * Zero-LLM deterministic query expansion using extracted entities/keyphrases,
 * subject tags, and current-date injection for time-sensitive queries.
 */
export function expandSearchQueries(
  question: string,
  analysis: QueryAnalysis,
  subjectTitle: string,
  now: Date = new Date()
): string[] {
  const candidates: string[] = [];
  const pushUnique = (q: string) => {
    const trimmed = q.trim().replace(/\s+/g, " ");
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (!candidates.some((existing) => existing.toLowerCase() === key)) {
      candidates.push(trimmed);
    }
  };

  for (const baseQuery of analysis.queries) {
    pushUnique(baseQuery);
  }

  const topEntities = analysis.keyphrases.slice(0, 4).join(" ");
  if (topEntities) {
    pushUnique(
      subjectTitle && !topEntities.toLowerCase().includes(subjectTitle.toLowerCase())
        ? `${topEntities} ${subjectTitle}`
        : topEntities
    );
  }

  if (isTimeSensitiveQuery(question)) {
    const year = String(now.getUTCFullYear());
    const base = analysis.resolvedQuestion || question;
    if (!base.includes(year)) {
      pushUnique(`${base} ${year}`);
    }
  }

  if (!candidates.length) {
    pushUnique(analysis.resolvedQuestion || question);
  }

  return candidates.slice(0, 4);
}

function providerConfig(): { provider: Provider; key: string | null } {
  const requested = (process.env.COMEGA_SEARCH_PROVIDER || "exa").toLowerCase();
  const keyMap: Record<Exclude<Provider, "gemini">, string | undefined> = {
    exa: process.env.EXA_API_KEY,
    tavily: process.env.TAVILY_API_KEY,
    brave: process.env.BRAVE_API_KEY,
    serper: process.env.SERPER_API_KEY,
  };
  if (isDedicatedProvider(requested)) {
    const key = keyMap[requested];
    if (key) return { provider: requested, key };
  }
  // Free fallback: Gemini's built-in Google Search grounding uses the
  // GEMINI_API_KEY that is already configured in this project.
  if (process.env.GEMINI_API_KEY) return { provider: "gemini", key: process.env.GEMINI_API_KEY };
  return { provider: isDedicatedProvider(requested) ? requested : "exa", key: null };
}

function isDedicatedProvider(provider: string): provider is Exclude<Provider, "gemini"> {
  return provider === "exa" || provider === "tavily" || provider === "brave" || provider === "serper";
}

function safeUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "source";
  }
}

function faviconFor(domain: string): string {
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;
}

/**
 * Exa semantic search is the primary research provider. `deep` is reserved for
 * the single primary high-effort query: it runs Exa's agentic deep-lite pass.
 */
async function fetchExa(
  query: string,
  count: number,
  key: string,
  deep = false
): Promise<RawResult[]> {
  if (!key) return [];
  const results = await exaSearch({ query, count: Math.max(count, 8), deep });
  return results.map((item) => ({
    title: item.title,
    url: item.url,
    snippet: item.snippet,
    rawContent: item.rawContent,
    publishedDate: item.publishedDate,
    providerScore: item.providerScore,
  }));
}

async function fetchTavily(
  query: string,
  key: string,
  count: number,
  searchDepth: "basic" | "advanced" = "basic"
): Promise<RawResult[]> {
  const runRequest = async (depth: "basic" | "advanced", includeRaw: boolean) => {
    const response = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        api_key: key,
        query,
        topic: "general",
        search_depth: depth,
        max_results: Math.max(count, 8),
        include_answer: false,
        include_raw_content: includeRaw,
      }),
    });
    if (!response.ok) throw new Error(`Tavily returned ${response.status}`);
    const data = (await response.json()) as {
      results?: Array<{
        title?: string;
        url?: string;
        content?: string;
        raw_content?: string;
        published_date?: string;
        score?: number;
      }>;
    };
    return (data.results || []).map((item) => ({
      title: item.title || "Untitled source",
      url: item.url || "",
      snippet: item.content || "",
      rawContent: item.raw_content,
      publishedDate: item.published_date,
      providerScore: item.score,
    }));
  };

  try {
    return await runRequest(searchDepth, true);
  } catch (err) {
    if (searchDepth === "advanced") {
      return await runRequest("basic", false);
    }
    throw err;
  }
}

async function fetchBrave(query: string, key: string, count: number): Promise<RawResult[]> {
  const url = new URL("https://api.search.brave.com/res/v1/web/search");
  url.searchParams.set("q", query);
  url.searchParams.set("count", String(Math.max(count, 5)));
  const response = await fetch(url.toString(), {
    headers: { "Accept": "application/json", "X-Subscription-Token": key },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Brave returned ${response.status}`);
  const data = (await response.json()) as {
    web?: { results?: Array<{ title?: string; url?: string; description?: string; page_age?: string }> };
  };
  return (data.web?.results || []).map((item) => ({
    title: item.title || "Untitled source",
    url: item.url || "",
    snippet: item.description || "",
    publishedDate: item.page_age,
  }));
}

async function fetchSerper(query: string, key: string, count: number): Promise<RawResult[]> {
  const response = await fetch("https://google.serper.dev/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-KEY": key },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ q: query, num: Math.max(count, 5) }),
  });
  if (!response.ok) throw new Error(`Serper returned ${response.status}`);
  const data = (await response.json()) as {
    organic?: Array<{ title?: string; link?: string; snippet?: string; date?: string }>;
  };
  return (data.organic || []).map((item) => ({
    title: item.title || "Untitled source",
    url: item.link || "",
    snippet: item.snippet || "",
    publishedDate: item.date,
  }));
}

async function fetchGeminiGrounding(query: string): Promise<RawResult[]> {
  const ai = getGeminiClient();
  let lastError: unknown = null;
  for (const model of [...new Set(SUPPORTED_MODELS)].filter(Boolean)) {
    try {
      const response = await ai.models.generateContent({
        model: model.startsWith("models/") ? model : `models/${model}`,
        contents: `Research this study question and return concise, factual findings: ${query}`,
        config: {
          tools: [{ googleSearch: {} }],
          maxOutputTokens: 1024,
          abortSignal: AbortSignal.timeout(15000),
        },
      });
      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const summary = summarizeSnippet(response.text || "", 260);
      const results = chunks
        .map((chunk) => chunk.web)
        .filter((web): web is { title?: string; uri?: string } => Boolean(web?.uri))
        .map((web) => ({
          title: web.title?.trim() || "Untitled source",
          url: web.uri || "",
          snippet: summary,
        }));
      if (results.length) return results;
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError) console.warn("Gemini grounding failed:", lastError instanceof Error ? lastError.message : lastError);
  return [];
}

function configuredProviders(): Array<{ provider: Provider; key: string }> {
  const requested = (process.env.COMEGA_SEARCH_PROVIDER || "exa").toLowerCase();
  const candidates: Array<{ provider: Provider; key: string | undefined }> = [
    { provider: "exa", key: process.env.EXA_API_KEY },
    { provider: "tavily", key: process.env.TAVILY_API_KEY },
    { provider: "serper", key: process.env.SERPER_API_KEY },
    { provider: "brave", key: process.env.BRAVE_API_KEY },
    { provider: "gemini", key: process.env.GEMINI_API_KEY },
  ];

  // Align with sism/image-search.ts: put the configured provider first, then
  // cascade through Exa -> Tavily -> Serper -> Brave -> Gemini grounding on
  // failure/empty.
  const ordered = [
    ...candidates.filter((c) => c.provider === requested),
    ...candidates.filter((c) => c.provider !== requested),
  ];
  return ordered.filter((c): c is { provider: Provider; key: string } => Boolean(c.key));
}

async function searchProvider(
  query: string,
  count: number,
  effort: "low" | "medium" | "high" = "medium",
  deep = false
): Promise<RawResult[]> {
  const providers = configuredProviders();
  for (const { provider, key } of providers) {
    try {
      let results: RawResult[] = [];
      if (provider === "exa") {
        results = await fetchExa(query, count, key, deep);
      } else if (provider === "tavily") {
        results = await fetchTavily(query, key, count, effort === "high" ? "advanced" : "basic");
      } else if (provider === "serper") {
        results = await fetchSerper(query, key, count);
      } else if (provider === "brave") {
        results = await fetchBrave(query, key, count);
      } else {
        results = await fetchGeminiGrounding(query);
      }
      if (results.length > 0) return results;
    } catch (error) {
      console.warn(`[external-search] ${provider} failed, trying fallback:`, error instanceof Error ? error.message : error);
    }
  }
  return [];
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Normalized source-quality weights across the four evidence axes. */
const SOURCE_QUALITY_WEIGHTS = {
  authority: 0.3,
  reliability: 0.25,
  relevance: 0.3,
  recency: 0.15,
} as const;

/**
 * Normalized authority score (0..1; higher means more authoritative).
 * Tier 1 (official / government / academic / technical documentation) maps to 1,
 * Tier 2 to 2/3 and Tier 3 to 1/3, adjusted by source type so official
 * publications, academic papers and technical docs rank above ordinary coverage.
 */
export function normalizeAuthorityScore(tier: AuthorityTier, sourceType: SourceType): number {
  const tierScore = tier === 1 ? 1 : tier === 2 ? 2 / 3 : 1 / 3;
  let score = tierScore;
  if (sourceType === "academic_paper") score = Math.min(1, score + 0.1);
  else if (sourceType === "primary_official") score = Math.min(1, score + 0.08);
  else if (sourceType === "company_docs") score = Math.min(1, score + 0.04);
  if (sourceType === "promotional") return 0;
  if (sourceType === "opinion_blog") return score * 0.6;
  return score;
}

/** Base credibility per source type before claim-level adjustments. */
const SOURCE_RELIABILITY_BASE: Record<SourceType, number> = {
  primary_official: 1,
  academic_paper: 0.9,
  company_docs: 0.85,
  secondary_press: 0.6,
  opinion_blog: 0.35,
  promotional: 0,
};

/** Normalized reliability score (0..1): source-type credibility plus claim signals. */
export function normalizeReliabilityScore(sourceType: SourceType, title: string, snippet: string): number {
  return clamp01(SOURCE_RELIABILITY_BASE[sourceType] + claimReliabilityBoost(title, snippet, sourceType));
}

/**
 * Normalized recency score (0..1, higher = fresher). Missing/unparseable dates
 * degrade to a neutral value instead of being treated as authoritative.
 */
export function normalizeRecencyScore(
  publishedDate: string | undefined,
  timeSensitive: boolean,
  now: Date = new Date()
): number {
  if (!publishedDate) return 0.5;
  const parsed = new Date(publishedDate);
  if (Number.isNaN(parsed.getTime())) return 0.5;
  const years = (now.getTime() - parsed.getTime()) / (365 * 24 * 60 * 60 * 1000);
  if (years < 1) return timeSensitive ? 0.75 : 1;
  if (years < 3) return 0.65;
  if (years < 7) return 0.35;
  // Staleness penalty modeled after sism/image-search.ts
  return timeSensitive ? 0.05 : 0.12;
}

/** Normalized per-source quality vector across authority, relevance, reliability and recency. */
export interface SourceQualityVector {
  authority: number;
  relevance: number;
  reliability: number;
  recency: number;
  qualityScore: number;
}

/**
 * Evaluates a candidate source into a normalized quality vector. Each axis is
 * scored in [0, 1] so source-quality dimensions can be combined without mixing
 * incompatible scoring scales; the weighted composite is the final source score.
 */
export function evaluateSourceQuality(params: {
  authorityTier: AuthorityTier;
  sourceType: SourceType;
  title: string;
  snippet: string;
  publishedDate?: string;
  keyphrases?: string[];
  providerScore?: number;
  timeSensitive?: boolean;
  now?: Date;
}): SourceQualityVector {
  const {
    authorityTier,
    sourceType,
    title,
    snippet,
    publishedDate,
    keyphrases = [],
    providerScore,
    timeSensitive = false,
    now = new Date(),
  } = params;

  const authority = normalizeAuthorityScore(authorityTier, sourceType);
  const reliability = normalizeReliabilityScore(sourceType, title, snippet);
  const recency = normalizeRecencyScore(publishedDate, timeSensitive, now);
  const providerNorm = clamp01(providerScore ?? 1);
  const relevanceScore = keyphrases.length > 0 ? clamp01(relevance(`${title} ${snippet}`, keyphrases) * providerNorm) : 0.5;

  const qualityScore =
    SOURCE_QUALITY_WEIGHTS.authority * authority +
    SOURCE_QUALITY_WEIGHTS.reliability * reliability +
    SOURCE_QUALITY_WEIGHTS.relevance * relevanceScore +
    SOURCE_QUALITY_WEIGHTS.recency * recency;

  return {
    authority,
    relevance: relevanceScore,
    reliability,
    recency,
    qualityScore: Math.round(qualityScore * 100) / 100,
  };
}

const PROMOTIONAL_PATTERN =
  /\b(buy now|limited[- ]time offer|pricing plan|sign up free|book a demo|sponsored|partner content|affiliate)\b/i;
const PROMOTIONAL_DOMAINS = ["prnewswire.com", "businesswire.com", "globenewswire.com"];
const OPINION_DOMAINS = ["medium.com", "substack.com", "dev.to", "wordpress.com", "blogspot.com", "quora.com"];
const ACADEMIC_DOMAINS = [
  "arxiv.org", "springer.com", "sciencedirect.com", "ieee.org", "nature.com",
  "science.org", "acm.org", "pubmed.ncbi.nlm.nih.gov", "semanticscholar.org",
  "hai.stanford.edu", "mit.edu", "stanford.edu",
];
const OFFICIAL_COMPANY_DOCS_DOMAINS = [
  "cdac.in", "developer.mozilla.org", "khanacademy.org", "nvidia.com",
  "tata.com", "tatagroup.com", "tataelectronics.com", "openai.com",
  "anthropic.com", "deepmind.google", "ai.google", "research.google",
  "learn.microsoft.com", "docs.aws.amazon.com", "developer.apple.com",
  "pytorch.org", "tensorflow.org", "huggingface.co", "rfc-editor.org", "w3.org",
];

export function classifySourceType(
  domain: string,
  url: string,
  title: string,
  snippet: string
): SourceType {
  const lowerDomain = domain.toLowerCase();
  const lowerUrl = url.toLowerCase();
  const text = `${title} ${snippet}`;

  if (
    PROMOTIONAL_DOMAINS.some((d) => lowerDomain.endsWith(d)) ||
    /\/(sponsored|promo|partner-content)\b/.test(lowerUrl) ||
    PROMOTIONAL_PATTERN.test(text)
  ) {
    return "promotional";
  }

  if (
    /\.(gov|gov\.[a-z]{2})$/.test(lowerDomain) ||
    ["pib.gov.in", "meity.gov.in", "indiaai.gov.in", "ism.gov.in", "oecd.org", "nist.gov"].some(
      (d) => lowerDomain === d || lowerDomain.endsWith(`.${d}`)
    )
  ) {
    return "primary_official";
  }

  if (
    ACADEMIC_DOMAINS.some((d) => lowerDomain === d || lowerDomain.endsWith(`.${d}`)) ||
    /\.(edu|ac\.[a-z]{2})$/.test(lowerDomain) ||
    /\/(papers?|doi|pdf|preprint)\b/.test(lowerUrl)
  ) {
    return "academic_paper";
  }

  if (
    /^(docs|developer|developers|spec|specs)\./.test(lowerDomain) ||
    OFFICIAL_COMPANY_DOCS_DOMAINS.some(
      (d) => lowerDomain === d || lowerDomain.endsWith(`.${d}`)
    ) ||
    /\/(docs|documentation|reference|specification|whitepaper|press-release|newsroom)\b/.test(lowerUrl)
  ) {
    return "company_docs";
  }

  if (
    OPINION_DOMAINS.some((d) => lowerDomain === d || lowerDomain.endsWith(`.${d}`)) ||
    /\/(opinion|blog|editorial)\b/.test(lowerUrl)
  ) {
    return "opinion_blog";
  }

  return "secondary_press";
}

function snippetTokenSet(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 4)
  );
}

/** Jaccard similarity between two snippets to detect syndicated duplicates across domains. */
export function snippetJaccard(a: string, b: string): number {
  const setA = snippetTokenSet(a);
  const setB = snippetTokenSet(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function canonicalUrlKey(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname.replace(/^www\./, "")}${parsed.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return url.split("?")[0].split("#")[0].replace(/\/+$/, "").toLowerCase();
  }
}

const VERIFIABLE_CLAIM_SIGNAL =
  /\b(\d+(?:,\d{3})*(?:\.\d+)?\s*(?:%|nm|mm|gb|tb|mw|gw|gpus?|crore|lakh|million|billion|trillion|wspm|ms|hz|ghz)|according to|published|specification|release notes|v\d+\.\d+|doi:|arxiv:|table\s+\d+)\b/i;
const SPECULATIVE_CLAIM_SIGNAL =
  /\b(rumor|rumored|allegedly|unconfirmed|leak|leaked|click here|top \d+ best|everything you need to know)\b/i;

/**
 * Claim-level reliability boost: rewards snippets anchored in concrete,
 * verifiable figures/specifications and penalizes speculative or SEO filler.
 */
export function claimReliabilityBoost(
  title: string,
  snippet: string,
  sourceType: SourceType
): number {
  const combined = `${title} ${snippet}`;
  let boost = 0;
  if (VERIFIABLE_CLAIM_SIGNAL.test(combined)) boost += 0.08;
  if (SPECULATIVE_CLAIM_SIGNAL.test(combined)) boost -= 0.14;
  if (snippet.trim().length < 50) boost -= 0.06;
  if (sourceType === "promotional") boost -= 0.1;
  return boost;
}

function relevance(text: string, keyphrases: string[]): number {
  const lower = text.toLowerCase();
  const compact = lower.replace(/[^a-z0-9]/g, "");
  const meaningful = keyphrases
    .flatMap((phrase) => phrase.toLowerCase().split(/\s+/))
    .filter((token) => token.length >= 3 && !/^(the|and|for|with|from|late|how|many|has|have|been)$/.test(token));
  const unique = [...new Set(meaningful)];
  if (unique.length === 0) return 0.25;
  const hits = unique.filter((token) => lower.includes(token) || compact.includes(token.replace(/[^a-z0-9]/g, ""))).length;
  return hits / unique.length;
}

export function normalizeWebResults(
  raw: RawResult[],
  analysis: QueryAnalysis,
  limit: number,
  timeSensitive = false,
  now: Date = new Date()
): ExternalSource[] {
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();
  const scored = raw
    .map((item) => {
      const url = safeUrl(item.url);
      if (!url) return null;
      const pageKey = canonicalUrlKey(url);
      if (seenUrls.has(pageKey)) return null;
      const domain = domainOf(url);
      const titleKey = `${domain}|${item.title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 60)}`;
      if (seenTitles.has(titleKey)) return null;
      seenUrls.add(pageKey);
      seenTitles.add(titleKey);

      const authorityTier = classifyAuthorityTier(domain);
      const deepText = item.rawContent
        ? extractDeepExcerpt(item.rawContent, analysis.keyphrases, 900)
        : summarizeSnippet(item.snippet, 900);
      const sourceType = classifySourceType(domain, url, item.title, deepText);
      const text = `${item.title} ${deepText}`;
      const rel = relevance(text, analysis.keyphrases);
      // Drop results with zero topical overlap when we have keyphrases — this
      // removes false positives like "ATP rankings" for a mitochondria question.
      if (analysis.keyphrases.length > 0 && rel === 0) return null;
      const quality = evaluateSourceQuality({
        authorityTier,
        sourceType,
        title: item.title,
        snippet: deepText,
        publishedDate: item.publishedDate,
        keyphrases: analysis.keyphrases,
        providerScore: item.providerScore,
        timeSensitive,
        now,
      });
      // Promotional content carries no usable educational evidence.
      if (sourceType === "promotional" || quality.qualityScore <= 0) return null;
      return {
        id: 0,
        title: item.title.slice(0, 180),
        url,
        domain,
        snippet: deepText,
        favicon: faviconFor(domain),
        publishedDate: item.publishedDate,
        score: quality.qualityScore,
        authorityTier,
        sourceType,
      } as ExternalSource;
    })
    .filter((item): item is ExternalSource => item !== null)
    .sort((a, b) => b.score - a.score);

  const isOfficialOrPrimarySource = (source: ExternalSource): boolean =>
    source.authorityTier === 1 ||
    source.sourceType === "primary_official" ||
    source.sourceType === "academic_paper" ||
    source.sourceType === "company_docs";

  // Enforce single-domain diversity cap, drop syndicated near-duplicates,
  // exclude Tier-3 third-party blogs when verified sources exist, and enforce
  // >=50% official/primary sources among relevant candidates.
  const maxPerDomain = limit <= 3 ? 1 : 2;
  const domainCounts = new Map<string, number>();
  const dedupedPool: ExternalSource[] = [];
  for (const candidate of scored) {
    const count = domainCounts.get(candidate.domain) ?? 0;
    if (count >= maxPerDomain) continue;
    const isSyndicated = dedupedPool.some(
      (kept) => snippetJaccard(kept.snippet, candidate.snippet) >= 0.72
    );
    if (isSyndicated) continue;
    domainCounts.set(candidate.domain, count + 1);
    dedupedPool.push(candidate);
  }

  const targetCount = Math.min(limit, dedupedPool.length);
  const minPrimaryQuota = Math.ceil(targetCount / 2);
  const primaryCandidates = dedupedPool.filter(isOfficialOrPrimarySource);
  const selected: ExternalSource[] = [];
  const selectedUrls = new Set<string>();

  for (const src of primaryCandidates) {
    if (selected.length >= minPrimaryQuota || selected.length >= targetCount) break;
    selected.push(src);
    selectedUrls.add(src.url);
  }

  for (const src of dedupedPool) {
    if (selected.length >= targetCount) break;
    if (selectedUrls.has(src.url)) continue;
    selected.push(src);
    selectedUrls.add(src.url);
  }

  selected.sort((a, b) => b.score - a.score);
  return selected.map((source, index) => ({ ...source, id: index + 1 }));
}

async function enrichTopSourceExcerpts(
  sources: ExternalSource[],
  keyphrases: string[]
): Promise<ExternalSource[]> {
  const candidates = sources.filter(
    (s) => (s.authorityTier === 1 || s.authorityTier === 2) && s.snippet.length < 260
  ).slice(0, 3);
  if (!candidates.length) return sources;

  const enriched = new Map<string, string>();
  await Promise.allSettled(
    candidates.map(async (source) => {
      try {
        const res = await fetch(source.url, {
          headers: { "User-Agent": "ComegaTutorBot/1.0" },
          signal: AbortSignal.timeout(1800),
        });
        if (!res.ok) return;
        const contentType = res.headers.get("content-type") || "";
        if (!contentType.includes("text/html") && !contentType.includes("text/plain")) return;
        const html = (await res.text()).slice(0, 60_000);
        const deep = extractDeepExcerpt(html, keyphrases, 900);
        if (deep.length > source.snippet.length) {
          enriched.set(source.url, deep);
        }
      } catch {
        // Non-blocking enrichment; keep original snippet
      }
    })
  );

  return sources.map((source) =>
    enriched.has(source.url) ? { ...source, snippet: enriched.get(source.url)! } : source
  );
}

/**
 * Selection result for eight-source retrieval with an authoritative-source priority.
 */
interface SourceSelection {
  sources: ExternalSource[];
  officialCount: number;
  unofficialCount: number;
  insufficient: boolean;
  missingOfficial: number;
  missingUnofficial: number;
}

/**
 * Selects up to 8 sources (5 authoritative + 3 secondary) when available,
 * with graceful degradation when search cannot find enough relevant evidence.
 */
function selectSources(
  candidates: ExternalSource[],
  limit: number
): SourceSelection {
  // Use the classified source type, not the broad authority tier: tier 1 also
  // contains useful secondary references such as Wikipedia and Hugging Face.
  const isOfficial = (src: ExternalSource): boolean =>
    src.sourceType === "primary_official" ||
    src.sourceType === "academic_paper" ||
    src.sourceType === "company_docs";

  const official = candidates.filter(isOfficial);
  const unofficial = candidates.filter((s) => !isOfficial(s));

  // Prefer five authoritative sources, then include three independent
  // secondary sources for corroboration when those candidates are available.
  const targetOfficial = Math.min(5, Math.ceil(limit * 0.625));
  const targetUnofficial = Math.min(3, limit - targetOfficial);

  const chosen: ExternalSource[] = [];
  const usedUrls = new Set<string>();
  const take = (list: ExternalSource[]) => {
    for (const source of list) {
      if (chosen.length >= limit) break;
      if (usedUrls.has(source.url)) continue;
      chosen.push(source);
      usedUrls.add(source.url);
    }
  };

  take(official.slice(0, targetOfficial));
  take(unofficial.slice(0, targetUnofficial));
  // Fill any shortfall from whichever bucket still has real candidates. Never
  // fabricate or force irrelevant sources just to reach six.
  if (chosen.length < limit) take(official);
  if (chosen.length < limit) take(unofficial);

  const officialCount = chosen.filter(isOfficial).length;
  const unofficialCount = chosen.length - officialCount;

  const sources = chosen
    .sort((a, b) => b.score - a.score)
    .map((source, index) => ({ ...source, id: index + 1 }));

  return {
    sources,
    officialCount,
    unofficialCount,
    insufficient: sources.length < limit,
    missingOfficial: Math.max(0, targetOfficial - officialCount),
    missingUnofficial: Math.max(0, targetUnofficial - unofficialCount),
  };
}

export async function researchExternal(params: {
  question: string;
  subjectTitle: string;
  subjectId: string;
  effort: "low" | "medium" | "high";
  recentQuestions?: string[];
  /** Pre-computed analysis, supplied by callers that already classified the request. */
  analysis?: QueryAnalysis;
  /** Optional decomposed parallel sub-queries. */
  queries?: string[];
  /** Enrich shallow Tier-1/2 snippets by fetching page paragraphs (default true on medium/high). */
  fetchFullExcerpts?: boolean;
  /** Explicit deep-lite pass from resolveResearchPolicy; overrides the effort heuristic. */
  deepResearch?: boolean;
  /** Cap on parallel sub-queries (attachments use a smaller budget for speed). */
  queryBudget?: number;
}): Promise<ResearchResult & { sourceSelection?: SourceSelection }> {
  const analysis =
    params.analysis ??
    analyseQuestion(params.question, params.subjectTitle, params.recentQuestions || [], [], params.effort);
  // Gather enough evidence for answers to cite at least five independent
  // sources, with a larger share reserved for primary/authoritative material.
  const limit = 8;
  const maxQueries = Math.max(
    1,
    Math.min(
      params.queryBudget ?? Infinity,
      params.effort === "low" ? 4 : params.effort === "medium" ? 6 : 8
    )
  );
  const expandedQueries = params.queries?.length
    ? params.queries
    : expandSearchQueries(params.question, analysis, params.subjectTitle);
  const baseQuestion = analysis.resolvedQuestion || params.question;
  const searchQueries = [...new Set([
    ...expandedQueries,
    `${baseQuestion} official documentation research`,
    `${baseQuestion} government university primary source`,
  ])];
  const timeSensitive = isTimeSensitiveQuery(params.question) || analysis.intent === "current_info";

  const settled = await Promise.allSettled(
    searchQueries
      .slice(0, maxQueries)
      .map((query, index) =>
        // Deep-lite only when the policy explicitly asks for it (high-effort
        // knowledge). Attachment turns stay on fast semantic search.
        searchProvider(
          query,
          limit,
          params.effort,
          index === 0 && (params.deepResearch ?? params.effort === "high")
        )
      )
  );
  const raw: RawResult[] = [];
  for (const outcome of settled) {
    if (outcome.status === "fulfilled") {
      raw.push(...outcome.value);
    } else {
      console.warn("External research sub-query failed:", outcome.reason instanceof Error ? outcome.reason.message : outcome.reason);
    }
  }

  // Normalize with higher candidate limit to allow better selection
  let sources = normalizeWebResults(raw, analysis, limit * 3, timeSensitive);
  if ((params.fetchFullExcerpts ?? params.effort !== "low") && sources.length > 0) {
    sources = await enrichTopSourceExcerpts(sources, analysis.keyphrases);
  }

  // Prioritize five authoritative sources, then add secondary corroboration.
  const selection = selectSources(sources, limit);
  sources = selection.sources;

  const formattedContext = sources
    .map((source) =>
      `[${source.id}] ${source.title} (${source.domain}, Tier ${source.authorityTier ?? 3}${source.publishedDate ? `, ${source.publishedDate}` : ""})\nURL: ${source.url}\n${source.snippet}`
    )
    .join("\n\n");

  return { sources, formattedContext, analysis, sourceSelection: selection };
}

import { analyseQuestion, summarizeSnippet } from "../ai/nlp.ts";
import { getGeminiClient, SUPPORTED_MODELS } from "../ai/gemini.ts";
import type { AuthorityTier, ExternalSource, QueryAnalysis, ResearchResult } from "@/types/research";

type Provider = "tavily" | "brave" | "serper" | "gemini";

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
  "springer.com", "sciencedirect.com", "docs.nvidia.com", "docs.python.org",
  "developer.mozilla.org", "khanacademy.org", "wikipedia.org", "nist.gov",
];

const TIER2_DOMAINS = [
  "reuters.com", "bloomberg.com", "ft.com", "economist.com", "techcrunch.com",
  "arstechnica.com", "thehindu.com", "indianexpress.com", "livemint.com",
  "economictimes.indiatimes.com", "business-standard.com", "ieee.org",
  "nature.com", "science.org", "tomshardware.com", "anandtech.com",
  "geeksforgeeks.org", "nvidia.com", "tata.com", "tatagroup.com",
];

/**
 * Classifies a domain into authority tiers:
 * - Tier 1: Official gov / academic / primary filings
 * - Tier 2: Reputable tech / business / research press
 * - Tier 3: Blogs / unverified sources
 */
export function classifyAuthorityTier(domain: string): AuthorityTier {
  const lower = domain.toLowerCase();
  if (
    TIER1_DOMAINS.some((d) => lower === d || lower.endsWith(`.${d}`)) ||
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

const EXPLICIT_WEB_CUE_PATTERN =
  /\b(search|web|online|internet|latest|recent|today|current|cite|sources?|verify|news)\b/i;

/** Returns true when a query asks for post-cutoff, current, or time-sensitive facts. */
export function isTimeSensitiveQuery(question: string): boolean {
  return TIME_SENSITIVE_PATTERN.test(question);
}

/**
 * Deterministic intent/freshness gate for tutor route external research.
 * Keeps static syllabus questions internal-only while dynamically enabling
 * web search for current events, post-cutoff facts, or explicit search cues.
 */
export function shouldTriggerExternalResearch(params: {
  useExternalResearch: boolean;
  requestKind: "research" | "conversation";
  intent: string;
  question: string;
}): boolean {
  if (!params.useExternalResearch || params.requestKind !== "research") return false;
  if (params.intent === "current_info") return true;
  if (isTimeSensitiveQuery(params.question)) return true;
  return EXPLICIT_WEB_CUE_PATTERN.test(params.question);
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
  const requested = (process.env.COMEGA_SEARCH_PROVIDER || "tavily").toLowerCase();
  const keyMap: Record<Exclude<Provider, "gemini">, string | undefined> = {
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
  return { provider: isDedicatedProvider(requested) ? requested : "tavily", key: null };
}

function isDedicatedProvider(provider: string): provider is Exclude<Provider, "gemini"> {
  return provider === "tavily" || provider === "brave" || provider === "serper";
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
  const requested = (process.env.COMEGA_SEARCH_PROVIDER || "tavily").toLowerCase();
  const candidates: Array<{ provider: Provider; key: string | undefined }> = [
    { provider: "tavily", key: process.env.TAVILY_API_KEY },
    { provider: "serper", key: process.env.SERPER_API_KEY },
    { provider: "brave", key: process.env.BRAVE_API_KEY },
    { provider: "gemini", key: process.env.GEMINI_API_KEY },
  ];

  // Align with sism/image-search.ts: put the configured provider first, then
  // cascade through Tavily -> Serper -> Brave -> Gemini grounding on failure/empty.
  const ordered = [
    ...candidates.filter((c) => c.provider === requested),
    ...candidates.filter((c) => c.provider !== requested),
  ];
  return ordered.filter((c): c is { provider: Provider; key: string } => Boolean(c.key));
}

async function searchProvider(
  query: string,
  count: number,
  effort: "low" | "medium" | "high" = "medium"
): Promise<RawResult[]> {
  const providers = configuredProviders();
  for (const { provider, key } of providers) {
    try {
      let results: RawResult[] = [];
      if (provider === "tavily") {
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

function trustBoost(tier: AuthorityTier): number {
  if (tier === 1) return 0.32;
  if (tier === 2) return 0.18;
  return 0;
}

function canonicalUrlKey(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname.replace(/^www\./, "")}${parsed.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return url.split("?")[0].split("#")[0].replace(/\/+$/, "").toLowerCase();
  }
}

function recencyBoost(date: string | undefined, timeSensitive: boolean, now: Date = new Date()): number {
  if (!date) return 0;
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return 0;
  const years = (now.getTime() - parsed.getTime()) / (365 * 24 * 60 * 60 * 1000);
  if (years < 1) return timeSensitive ? 0.3 : 0.2;
  if (years < 3) return 0.1;
  // Staleness penalty modeled after sism/image-search.ts
  if (timeSensitive && years >= 3) return -0.25;
  if (years >= 7) return -0.15;
  return 0;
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
      const text = `${item.title} ${deepText}`;
      const rel = relevance(text, analysis.keyphrases);
      // Drop results with zero topical overlap when we have keyphrases — this
      // removes false positives like "ATP rankings" for a mitochondria question.
      if (analysis.keyphrases.length > 0 && rel === 0) return null;
      const score =
        rel * 0.52 +
        trustBoost(authorityTier) +
        recencyBoost(item.publishedDate, timeSensitive, now) +
        Math.min(Math.max(item.providerScore || 0, 0), 1) * 0.18;
      if (score <= 0) return null;
      return {
        id: 0,
        title: item.title.slice(0, 180),
        url,
        domain,
        snippet: deepText,
        favicon: faviconFor(domain),
        publishedDate: item.publishedDate,
        score: Math.round(score * 100) / 100,
        authorityTier,
      } as ExternalSource;
    })
    .filter((item): item is ExternalSource => item !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return scored.map((source, index) => ({ ...source, id: index + 1 }));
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
}): Promise<ResearchResult> {
  const analysis =
    params.analysis ??
    analyseQuestion(params.question, params.subjectTitle, params.recentQuestions || [], [], params.effort);
  const limit = params.effort === "low" ? 2 : params.effort === "medium" ? 5 : 6;
  const maxQueries = params.effort === "low" ? 2 : 4;
  const expandedQueries = params.queries?.length
    ? params.queries
    : expandSearchQueries(params.question, analysis, params.subjectTitle);
  const timeSensitive = isTimeSensitiveQuery(params.question) || analysis.intent === "current_info";

  const settled = await Promise.allSettled(
    expandedQueries.slice(0, maxQueries).map((query) => searchProvider(query, limit, params.effort))
  );
  const raw: RawResult[] = [];
  for (const outcome of settled) {
    if (outcome.status === "fulfilled") {
      raw.push(...outcome.value);
    } else {
      console.warn("External research sub-query failed:", outcome.reason instanceof Error ? outcome.reason.message : outcome.reason);
    }
  }

  let sources = normalizeWebResults(raw, analysis, limit, timeSensitive);
  if ((params.fetchFullExcerpts ?? params.effort !== "low") && sources.length > 0) {
    sources = await enrichTopSourceExcerpts(sources, analysis.keyphrases);
  }
  const formattedContext = sources
    .map((source) =>
      `[${source.id}] ${source.title} (${source.domain}, Tier ${source.authorityTier ?? 3}${source.publishedDate ? `, ${source.publishedDate}` : ""})\nURL: ${source.url}\n${source.snippet}`
    )
    .join("\n\n");

  return { sources, formattedContext, analysis };
}

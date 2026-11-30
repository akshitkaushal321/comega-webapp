import { analyseQuestion, summarizeSnippet } from "../ai/nlp.ts";
import { getGeminiClient, SUPPORTED_MODELS } from "../ai/gemini.ts";
import type { ExternalSource, QueryAnalysis, ResearchResult } from "@/types/research";

type Provider = "tavily" | "brave" | "serper" | "gemini";

interface RawResult {
  title: string;
  url: string;
  snippet: string;
  publishedDate?: string;
  providerScore?: number;
}

const TRUSTED_DOMAINS = [
  "edu", "gov", "ac.in", "org", "wikipedia.org", "khanacademy.org", "mit.edu", "springer.com",
  "sciencedirect.com", "arxiv.org", "developer.mozilla.org", "docs.python.org", "geeksforgeeks.org",
];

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

async function fetchTavily(query: string, key: string, count: number): Promise<RawResult[]> {
  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: key,
      query,
      topic: "general",
      search_depth: "basic",
      max_results: Math.max(count, 5),
      include_answer: false,
      include_raw_content: false,
    }),
  });
  if (!response.ok) throw new Error(`Tavily returned ${response.status}`);
  const data = (await response.json()) as {
    results?: Array<{ title?: string; url?: string; content?: string; published_date?: string; score?: number }>;
  };
  return (data.results || []).map((item) => ({
    title: item.title || "Untitled source",
    url: item.url || "",
    snippet: item.content || "",
    publishedDate: item.published_date,
    providerScore: item.score,
  }));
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

async function searchProvider(query: string, count: number): Promise<RawResult[]> {
  const { provider, key } = providerConfig();
  if (!key) return [];
  if (provider === "gemini") return fetchGeminiGrounding(query);
  if (provider === "brave") return fetchBrave(query, key, count);
  if (provider === "serper") return fetchSerper(query, key, count);
  return fetchTavily(query, key, count);
}

function trustBoost(domain: string): number {
  if (TRUSTED_DOMAINS.some((trusted) => domain.endsWith(trusted) || domain.includes(trusted))) return 0.25;
  if (/\.(edu|gov|ac\.[a-z]{2})$/.test(domain)) return 0.3;
  return 0;
}

function recencyBoost(date?: string): number {
  if (!date) return 0;
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return 0;
  const years = (Date.now() - parsed.getTime()) / (365 * 24 * 60 * 60 * 1000);
  if (years < 1) return 0.2;
  if (years < 3) return 0.1;
  return 0;
}

function relevance(text: string, keyphrases: string[]): number {
  const lower = text.toLowerCase();
  if (keyphrases.length === 0) return 0.2;
  const hits = keyphrases.filter((phrase) => lower.includes(phrase.toLowerCase())).length;
  return hits / keyphrases.length;
}

function normalize(
  raw: RawResult[],
  analysis: QueryAnalysis,
  limit: number
): ExternalSource[] {
  const seen = new Set<string>();
  const scored = raw
    .map((item) => {
      const url = safeUrl(item.url);
      if (!url) return null;
      const domain = domainOf(url);
      const key = `${domain}|${item.title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 60)}`;
      if (seen.has(key)) return null;
      seen.add(key);
      const text = `${item.title} ${item.snippet}`;
      const rel = relevance(text, analysis.keyphrases);
      // Drop results with zero topical overlap when we have keyphrases — this
      // removes false positives like "ATP rankings" for a mitochondria question.
      if (analysis.keyphrases.length > 0 && rel === 0) return null;
      const score =
        rel * 0.55 +
        trustBoost(domain) +
        recencyBoost(item.publishedDate) +
        Math.min(Math.max(item.providerScore || 0, 0), 1) * 0.2;
      return {
        id: 0,
        title: item.title.slice(0, 180),
        url,
        domain,
        snippet: summarizeSnippet(item.snippet),
        favicon: faviconFor(domain),
        publishedDate: item.publishedDate,
        score: Math.round(score * 100) / 100,
      } as ExternalSource;
    })
    .filter((item): item is ExternalSource => item !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return scored.map((source, index) => ({ ...source, id: index + 1 }));
}

export async function researchExternal(params: {
  question: string;
  subjectTitle: string;
  subjectId: string;
  effort: "low" | "medium" | "high";
  recentQuestions?: string[];
  /** Pre-computed analysis, supplied by callers that already classified the request. */
  analysis?: QueryAnalysis;
}): Promise<ResearchResult> {
  const analysis =
    params.analysis ??
    analyseQuestion(params.question, params.subjectTitle, params.recentQuestions || [], [], params.effort);
  const limit = params.effort === "low" ? 2 : params.effort === "medium" ? 4 : 6;
  const raw: RawResult[] = [];

  for (const query of analysis.queries.slice(0, 2)) {
    try {
      raw.push(...(await searchProvider(query, limit)));
    } catch (error) {
      console.warn("External research failed:", error instanceof Error ? error.message : error);
    }
    if (raw.length >= limit * 2) break;
  }

  const sources = normalize(raw, analysis, limit);
  const formattedContext = sources
    .map((source) =>
      `[${source.id}] ${source.title} (${source.domain}${source.publishedDate ? `, ${source.publishedDate}` : ""})\nURL: ${source.url}\n${source.snippet}`
    )
    .join("\n\n");

  return { sources, formattedContext, analysis };
}

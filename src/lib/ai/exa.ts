/**
 * Exa semantic web search.
 *
 * Exa replaces Tavily as Comega's research provider:
 *  - `type: "auto"` for the normal parallel sub-query fanout (semantic
 *    relevance, ~0.3–1.3 s in probe runs).
 *  - `type: "deep-lite"` for the single primary high-effort research query
 *    (neural + agentic synthesis, ~5.6 s in probe runs).
 *
 * Results keep the shape the RAG/research pipeline already expects
 * (title/url/snippet/rawContent/publishedDate/providerScore), so authority
 * scoring, dedupe, citation numbering and the >=50% primary-source quota are
 * untouched.
 *
 * The API key is read from the environment only and never logged, echoed or
 * returned. Failures throw a short status message so the caller can cascade to
 * the next provider.
 */

export interface ExaResult {
  title: string;
  url: string;
  snippet: string;
  rawContent?: string;
  publishedDate?: string;
  providerScore?: number;
  image?: string;
}

export interface ExaImageResult {
  url: string;
  title: string;
  pageUrl: string;
  publishedDate?: string;
}

export interface ExaSearchParams {
  query: string;
  count?: number;
  /** Rich single-query research pass instead of the normal semantic search. */
  deep?: boolean;
  signal?: AbortSignal;
  /** Milliseconds before the request is abandoned. */
  timeoutMs?: number;
  /** Test seam. Never set from request input. */
  fetchImpl?: typeof fetch;
}

const EXA_ENDPOINT = "https://api.exa.ai/search";
const DEFAULT_TIMEOUT_MS = 9_000;
const DEEP_TIMEOUT_MS = 20_000;

export function isExaConfigured(): boolean {
  return Boolean(process.env.EXA_API_KEY?.trim());
}

function authKey(): string {
  const key = process.env.EXA_API_KEY?.trim();
  if (!key) throw new Error("EXA_API_KEY is not configured");
  return key;
}

function clampResults(count: number): number {
  return Math.max(1, Math.min(Math.round(count) || 5, 20));
}

function combinedSignal(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeout;
  return AbortSignal.any([signal, timeout]);
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(finish, ms);
    function finish() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      resolve();
    }
    signal?.addEventListener("abort", finish, { once: true });
  });
}

function retryAfterSeconds(response: Response): number | null {
  const header = response.headers.get("retry-after");
  if (header && Number.isFinite(Number(header))) return Math.ceil(Number(header));
  return null;
}

function joinHighlights(value: unknown): string {
  if (!Array.isArray(value)) return "";
  return value
    .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .map((item) => item.trim())
    .join(" … ");
}

function toSnippet(item: {
  text?: string;
  summary?: string;
  highlights?: unknown;
}): string {
  const highlights = joinHighlights(item.highlights);
  if (highlights.length >= 80) return highlights;
  const text = (item.text || "").replace(/\s+/g, " ").trim();
  if (text) return text.slice(0, 1400);
  const summary = (item.summary || "").replace(/\s+/g, " ").trim();
  if (summary) return summary.slice(0, 900);
  return highlights;
}

interface ExaApiResult {
  title?: string | null;
  url?: string | null;
  text?: string;
  summary?: string;
  highlights?: unknown;
  publishedDate?: string | null;
  score?: number;
  image?: string | null;
}

interface ExaApiResponse {
  results?: ExaApiResult[];
  error?: string;
  costDollars?: { total?: number };
}

async function requestExa(
  body: Record<string, unknown>,
  params: { signal?: AbortSignal; timeoutMs?: number; fetchImpl?: typeof fetch }
): Promise<ExaApiResult[]> {
  const key = authKey();
  const fetchImpl = params.fetchImpl ?? fetch;
  const timeoutMs = params.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetchImpl(EXA_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: combinedSignal(params.signal, timeoutMs),
      cache: "no-store",
    });

    if (response.ok) {
      const data = (await response.json()) as ExaApiResponse;
      return Array.isArray(data.results) ? data.results : [];
    }

    const text = await response.text().catch(() => "");
    const message = text.replace(/\s+/g, " ").slice(0, 200) || `Exa returned ${response.status}`;
    if (attempt === 0 && (response.status === 429 || response.status >= 500)) {
      await wait(Math.min((retryAfterSeconds(response) ?? 1) * 1000, 2500), params.signal);
      continue;
    }
    throw new Error(`Exa ${response.status}: ${message}`);
  }

  return [];
}

export async function exaSearch(params: ExaSearchParams): Promise<ExaResult[]> {
  const query = params.query.trim();
  if (!query) return [];

  const count = clampResults(params.count ?? 8);
  const deep = Boolean(params.deep);
  const body = {
    query,
    type: deep ? "deep-lite" : "auto",
    numResults: count,
    contents: {
      text: { maxCharacters: deep ? 2200 : 1400 },
      highlights: { numSentences: 2, highlightsPerUrl: 2 },
    },
  };

  const results = await requestExa(body, {
    signal: params.signal,
    timeoutMs: params.timeoutMs ?? (deep ? DEEP_TIMEOUT_MS : DEFAULT_TIMEOUT_MS),
    fetchImpl: params.fetchImpl,
  });

  return results
    .filter((item): item is ExaApiResult & { url: string } => typeof item.url === "string" && item.url.length > 0)
    .map((item) => {
      const snippet = toSnippet(item);
      const text = (item.text || "").trim();
      return {
        title: (item.title || "Untitled source").trim().slice(0, 200),
        url: item.url,
        snippet: snippet || text.slice(0, 600),
        rawContent: text || undefined,
        publishedDate: item.publishedDate ?? undefined,
        providerScore: typeof item.score === "number" ? item.score : undefined,
        image: item.image ?? undefined,
      };
    })
    .filter((item) => item.snippet.trim().length > 0 || Boolean(item.rawContent));
}

/**
 * Image discovery for the visual Knowledge System. Exa returns one
 * source-linked `image` per result page; the caller still scores every image
 * against the topic before it can be shown.
 */
export async function exaImageSearch(
  query: string,
  limit: number,
  signal?: AbortSignal,
  fetchImpl?: typeof fetch
): Promise<ExaImageResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const results = await requestExa(
    {
      query: trimmed,
      type: "auto",
      numResults: clampResults(Math.max(limit * 2, 8)),
      contents: { text: { maxCharacters: 400 } },
    },
    { signal, timeoutMs: 8_000, fetchImpl }
  );

  const images: ExaImageResult[] = [];
  const seen = new Set<string>();
  for (const item of results) {
    const image = typeof item.image === "string" ? item.image : "";
    if (!image || seen.has(image)) continue;
    if (!/^https?:\/\//i.test(image)) continue;
    seen.add(image);
    images.push({
      url: image,
      title: (item.title || "").trim(),
      pageUrl: typeof item.url === "string" ? item.url : "",
      publishedDate: item.publishedDate ?? undefined,
    });
    if (images.length >= limit) break;
  }
  return images;
}

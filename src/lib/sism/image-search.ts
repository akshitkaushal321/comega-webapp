/**
 * SISM web-image retrieval.
 *
 * Real images from the web only — no generation, no LLM calls. Kept separate
 * from the text Knowledge System and from the Intelligence System.
 * Tavily provides source-linked images; Serper is a fallback when configured.
 *
 * The student's question is turned into a topic-focused visual query and every
 * provider result is scored against the original topic before it can be shown.
 * Logos, favicons and unrelated "random pictures" are rejected.
 */

import type { ImageRetrievalSystem, SISMImageBundle } from "@/types/sism";
import type { WebImage } from "@/types/research";

const STOPWORDS = new Set(
  `a an the and or but if then than that this these those is are was were be been being
   do does did doing have has had having i you he she it we they me him her us them
   my your his its our their what which who whom whose when where why how can could
   should would may might will just about into onto over under for from with without
   of in on at to by as not no nor so very more most some any each every one two three
   first next please tell explain describe show give list make write simply simple
   terms meaning understand want need know basics basic overview brief briefly easy
   detail detailed way ways help me us student study studying
   today current something anything everything really very also just`.split(/\s+/).filter(Boolean)
);

/** Terms that make a result genuinely explanatory rather than decorative. */
const VISUAL_INTENT =
  /\b(diagram|infographic|process|steps|flow|chart|illustration|graph|lifecycle|explained|overview|tutorial|guide|structure|pattern|cycle|stages)\b/i;
/** Brand assets, author headshots and marketplace shots are not study visuals. */
const LOW_QUALITY =
  /\b(logo|favicon|icon|banner|homepage|brand|advert|shop|store|product page|profile|profile picture|avatar|headshot|author|contributor|staff|team photo|wallpaper|og-card|og-image|ogimage|open-graph|social card|share card|thumbnail|featured image|hero image)\b/i;
/** A relevant page can still link a totally unrelated asset — judge the file itself. */
const BAD_FILENAME =
  /\b(logo|icon|arrow|banner|spacer|pixel|tracking|social|share|background|pattern|btn|button|sprite|placeholder|blank|avatar|author|gfg_|default|emoji|divider)\b/i;
/** Watermarked marketplaces are not study diagrams. */
const STOCK_DOMAIN =
  /(dreamstime|depositphotos|shutterstock|getty|istock|pexels|unsplash|freepik|vectorstock|alamy|adobe stock|clipart)/i;
const TRUSTED_DOMAIN =
  /(wikipedia|wikimedia|khanacademy|britannica|nationalgeographic|snexplores|ibm|coursera|tutorialspoint|byjus|study\.com|science\.org|\.edu|ac\.|researchgate|geeksforgeeks|investopedia|mathworks|university)/i;
const OFFICIAL_IMAGE_DOMAIN =
  /(pib\.gov\.in|meity\.gov\.in|indiaai\.gov\.in|ism\.gov\.in|cdac\.in|nasa\.gov|nist\.gov|nih\.gov|europa\.eu|nvidia\.com|openai\.com|anthropic\.com|deepmind\.google|ai\.google|research\.google|apple\.com|microsoft\.com|aws\.amazon\.com|tata\.com|tatagroup\.com|tataelectronics\.com|arxiv\.org|ieee\.org|nature\.com|science\.org)/i;
const UNOFFICIAL_BLOG_DOMAIN =
  /(medium\.com|substack\.com|blogspot\.com|wordpress\.com|pinterest\.|quora\.com|reddit\.com)/i;

/** Short but meaningful subjects ("AI", "ML", "Space X") must survive tokenization. */
const SHORT_TOPIC_TERMS = new Set(["x", "ai", "ml", "3d", "cv", "nlp"]);

/** Split an image filename/title into clean lowercase word tokens. */
function tokenizeImageText(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/** Token-level equality with a loose plural/compound tolerance. */
function tokenMatches(token: string, term: string): boolean {
  const left = token.toLowerCase();
  const right = term.toLowerCase();
  if (!left || !right) return false;
  if (left === right) return true;
  const longer = left.length >= right.length ? left : right;
  const shorter = left.length >= right.length ? right : left;
  if (longer.length - shorter.length > 2) return false;
  if (longer.length < 3 || shorter.length < 3) return false;
  return longer.startsWith(shorter);
}

export function extractTopicTerms(question: string): string[] {
  const words = question
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((word) => (word.length > 1 || SHORT_TOPIC_TERMS.has(word)) && !STOPWORDS.has(word));
  return [...new Set(words)].slice(0, 6);
}

/**
 * Turn "explain photosynthesis in simple terms" into a query a visual search
 * engine can answer with a diagram, and "what is machine learning" into an
 * educational query covering lifecycle, basics and algorithms.
 */
const KIND_SUFFIXES: Record<string, string> = {
  photograph: "photo real image official",
  product: "product official model photo",
  diagram: "diagram explained steps process",
  illustration: "illustration explained concept",
  chart: "chart graph data visualization",
  technical: "technical diagram schematic",
  screenshot: "app website interface screenshot screen capture",
};

export function buildImageQuery(
  question: string,
  terms: string[],
  visualKind?: string,
  subject?: string
): string {
  if (!terms.length) return question.trim();

  const suffix = visualKind && KIND_SUFFIXES[visualKind]
    ? KIND_SUFFIXES[visualKind]
    : "diagram explained";
  const suffixWords = new Set(suffix.split(/\s+/));
  const subjectTokens = subject?.trim()
    ? subject.trim().split(/\s+/).filter(Boolean).filter((token) => !suffixWords.has(token.toLowerCase()))
    : [];
  const q = question.toLowerCase();
  const heuristicSuffix = /\b(machine learning|ml|artificial intelligence|ai|data science|deep learning)\b/.test(q)
    ? "lifecycle basics data science algorithms pattern infographic"
    : /\b(how|process|step|steps|work|works|working|cycle|flow|stages|photosynthesis|respiration|mitosis|meiosis|evaporation)\b/.test(q)
      ? "process diagram steps infographic"
      : "basics infographic explained";
  const resolvedSuffix = visualKind && KIND_SUFFIXES[visualKind] ? KIND_SUFFIXES[visualKind] : heuristicSuffix;
  const resolvedSuffixWords = new Set(resolvedSuffix.split(/\s+/));
  const finalTopic = (subjectTokens.length ? subjectTokens : terms)
    .flatMap((token) => token.split(/\s+/));
  const topicSet = new Set(finalTopic.map((token) => token.toLowerCase()));
  const contextualTerms = terms
    .filter((token) => !topicSet.has(token.toLowerCase()) && !resolvedSuffixWords.has(token.toLowerCase()))
    .slice(0, 3);
  const preciseTopic = [...finalTopic, ...contextualTerms]
    .filter((token) => !resolvedSuffixWords.has(token.toLowerCase()))
    .join(" ");
  const finalQuery = `${preciseTopic} ${resolvedSuffix}`.trim();
  return finalQuery.slice(0, 220);
}

/** Score a candidate against the student's topic. Zero means "not relevant". */
const KIND_MARKERS: Record<string, RegExp> = {
  photograph: /\b(photo|photograph|picture|image|real|official|portrait|landmark)\b/i,
  product: /\b(product|official|model|series|review|render|photo)\b/i,
  diagram: /\b(diagram|infographic|flow|steps|process|lifecycle|explained)\b/i,
  illustration: /\b(illustration|diagram|explained|concept|overview)\b/i,
  chart: /\b(chart|graph|plot|data|statistics|visualization)\b/i,
  technical: /\b(schematic|technical|blueprint|circuit|diagram|architecture)\b/i,
  screenshot: /\b(screenshot|screen capture|interface|ui|website|app)\b/i,
};

export function relevanceScore(
  image: WebImage,
  terms: string[],
  visualKind?: string,
  effort?: "low" | "medium" | "high"
): number {
  if (!safeImageUrl(image.url) || !safeImageUrl(image.pageUrl)) return -1;
  if (typeof image.width === "number" && typeof image.height === "number" && Math.min(image.width, image.height) < 180) return -1;
  const strictness = effort === "high" ? 2 : effort === "medium" ? 1 : 0;
  // The actual asset name is the strongest signal: a relevant article often
  // links arrows, logos and stock photos that have nothing to do with the topic.
  let filename = "";
  try {
    filename = decodeURIComponent(image.url.split("?")[0].split("/").pop() || "").toLowerCase();
  } catch {
    filename = (image.url.split("?")[0].split("/").pop() || "").toLowerCase();
  }

  const title = image.title.toLowerCase();
  const fileTokens = new Set(tokenizeImageText(filename));
  const titleTokens = new Set(tokenizeImageText(title));
  const fileMatch = terms.filter(
    (term) => term.length >= 2 && [...fileTokens].some((token) => tokenMatches(token, term))
  ).length;
  const titleMatch = terms.filter(
    (term) => term.length >= 2 && [...titleTokens].some((token) => tokenMatches(token, term))
  ).length;
  const topicalMatches = new Set([
    ...terms.filter((term) => [...fileTokens].some((token) => tokenMatches(token, term))),
    ...terms.filter((term) => [...titleTokens].some((token) => tokenMatches(token, term))),
  ]).size;
  const minimumCoverage = Math.max(1, Math.ceil(terms.length * (strictness === 2 ? 0.6 : 0.5)));
  if (topicalMatches < minimumCoverage) return -1;

  const scoreParts: number[] = [];
  scoreParts.push(Math.min(3, fileMatch) * 4); // asset itself names the topic
  scoreParts.push(Math.min(2, titleMatch) * 2);

  // Exact-subject boost: reward images whose title or filename matches the full subject phrase
  const meaningfulTerms = terms.filter((t) => t.length >= 2);
  if (meaningfulTerms.length >= 2) {
    const exactPhrase = meaningfulTerms.slice(0, 3).join(" ");
    const compactPhrase = meaningfulTerms.slice(0, 3).join("");
    const titleAndFile = `${title} ${filename}`.replace(/[^a-z0-9]+/g, " ");
    const compactTitleAndFile = titleAndFile.replace(/\s+/g, "");
    const allTermsMatched = meaningfulTerms
      .slice(0, 3)
      .every((term) => fileTokens.has(term) || titleTokens.has(term));
    if (
      titleAndFile.includes(exactPhrase) ||
      compactTitleAndFile.includes(compactPhrase) ||
      allTermsMatched
    ) {
      scoreParts.push(8 + strictness * 2);
    }
  }

  const haystack = `${image.title} ${image.source} ${image.pageUrl} ${image.url}`.toLowerCase();
  if (LOW_QUALITY.test(haystack) || BAD_FILENAME.test(filename) || STOCK_DOMAIN.test(`${image.source} ${image.pageUrl} ${image.title}`)) return -1;
  if (VISUAL_INTENT.test(haystack) || VISUAL_INTENT.test(filename)) scoreParts.push(4);
  // Commons file names are written to describe the actual diagram.
  if (image.source.includes("wikimedia")) scoreParts.push(7);
  if (UNOFFICIAL_BLOG_DOMAIN.test(`${image.source} ${image.pageUrl}`)) scoreParts.push(-8);
  // Tiny `-150x150.png` files are almost always author avatars or thumbnails.
  const tiny = image.url.match(/-(\d{2,4})x(\d{2,4})\.(?:png|jpe?g|webp)/i);
  if (tiny && Math.min(Number(tiny[1]), Number(tiny[2])) < 220) return -1;
  if (TRUSTED_DOMAIN.test(`${image.source} ${image.pageUrl}`)) scoreParts.push(2 + strictness);

  // Official company, government, research, and documentation domains get highest priority
  const domainOnly = image.source.toLowerCase();
  if (
    OFFICIAL_IMAGE_DOMAIN.test(`${domainOnly} ${image.pageUrl}`) ||
    /\.(gov|edu|gov\.[a-z]{2}|ac\.[a-z]{2})$/.test(domainOnly) ||
    /^(docs|developer|developers|research)\./.test(domainOnly)
  ) {
    scoreParts.push(7 + strictness * 2);
  }
  if (terms.some((term) => term.length >= 3 && domainOnly.includes(term))) {
    scoreParts.push(4 + strictness * 2);
  }
  if (typeof image.width === "number" && typeof image.height === "number") {
    const shortestEdge = Math.min(image.width, image.height);
    if (shortestEdge >= 600) scoreParts.push(3);
  }

  // Preferred representation: a diagram request should not be answered with a
  // stock photo, and a product request should favour product imagery.
  if (visualKind) {
    const marker = KIND_MARKERS[visualKind];
    if (marker && (marker.test(filename) || marker.test(title) || marker.test(haystack))) {
      scoreParts.push(4 + strictness);
    }
  }

  // Stale results can misrepresent current products, people and research.
  if (image.publishedDate) {
    const year = Number(image.publishedDate.slice(0, 4));
    if (Number.isFinite(year) && year < new Date().getUTCFullYear() - 7) {
      scoreParts.push(-10 - strictness * 4);
    }
  }

  return scoreParts.reduce((sum, part) => sum + part, 0);
}

function matchesEntityGroup(image: WebImage, group: string[]): boolean {
  const tokens = new Set(tokenizeImageText(`${image.title} ${image.url} ${image.pageUrl}`));
  return group.every((term) => tokens.has(term.toLowerCase()));
}

export function rankImages(
  images: WebImage[],
  terms: string[],
  requiredGroups: string[][] = [],
  visualKind?: string,
  effort?: "low" | "medium" | "high"
): WebImage[] {
  const scored = images
    .map((image) => ({ image, score: relevanceScore(image, terms, visualKind, effort) }))
    .filter((candidate) => candidate.score > 0)
    .sort((a, b) => b.score - a.score);

  const accepted: WebImage[] = [];
  const usedPages = new Set<string>();
  const usedAssets = new Set<string>();
  const accept = (image: WebImage): boolean => {
    const page = image.pageUrl.split("?")[0].replace(/\/$/, "").toLowerCase();
    const asset = image.url.split("#")[0].split("?")[0].replace(/\/$/, "").toLowerCase();
    if (usedPages.has(page) || usedAssets.has(asset)) return false;
    usedPages.add(page);
    usedAssets.add(asset);
    accepted.push(image);
    return true;
  };

  if (requiredGroups.length > 1) {
    // Multi-topic question ("compare X and Y"): pick the single best relevant
    // image per requested topic so one subject never answers for another.
    const chosen: WebImage[] = [];
    for (const group of requiredGroups) {
      const best = scored.find(
        (candidate) => matchesEntityGroup(candidate.image, group)
      );
      if (best && accept(best.image)) chosen.push(best.image);
      if (chosen.length >= 2) break;
    }
    return chosen;
  }

  for (const candidate of scored) {
    if (requiredGroups.length > 0 && !requiredGroups.some((group) => matchesEntityGroup(candidate.image, group))) {
      continue;
    }
    accept(candidate.image);
  }
  return accepted;
}

export function safeImageUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    if (
      host === "localhost" || host.endsWith(".localhost") || host === "::1" || host === "[::1]" ||
      /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function domainOf(raw: string): string {
  try {
    return new URL(raw).hostname.replace(/^www\./, "");
  } catch {
    return "Web source";
  }
}

function imageUrl(item: unknown): string | null {
  if (typeof item === "string") return safeImageUrl(item);
  if (item && typeof item === "object" && "url" in item)
    return safeImageUrl((item as { url?: unknown }).url);
  return null;
}

function makeImage(
  url: string,
  title: string,
  pageUrl: string,
  index: number,
  publishedDate?: string,
  width?: number,
  height?: number
): WebImage {
  return {
    id: `web-image-${index + 1}`,
    url,
    title: title.trim().slice(0, 140) || "Web image",
    source: domainOf(pageUrl || url),
    pageUrl: safeImageUrl(pageUrl) || new URL(url).origin,
    ...(publishedDate ? { publishedDate } : {}),
    ...(width ? { width } : {}),
    ...(height ? { height } : {}),
  };
}

/**
 * Wikimedia Commons is the primary source: its file names are human-written
 * descriptions of the actual image, so "machine learning lifecycle" returns a
 * real lifecycle diagram instead of a site logo or an unrelated photo.
 * No API key needed, and every result links back to its source page.
 */
async function fromWikimedia(
  query: string,
  limit: number,
  signal: AbortSignal
): Promise<WebImage[]> {
  try {
    const url = new URL("https://commons.wikimedia.org/w/api.php");
    url.searchParams.set("action", "query");
    url.searchParams.set("generator", "search");
    url.searchParams.set("gsrsearch", query);
    url.searchParams.set("gsrnamespace", "6"); // File namespace only
    url.searchParams.set("gsrlimit", String(Math.max(limit * 2, 8)));
    url.searchParams.set("prop", "imageinfo");
    url.searchParams.set("iiprop", "url|mime");
    url.searchParams.set("iiurlwidth", "900");
    url.searchParams.set("format", "json");
    url.searchParams.set("origin", "*");

    const response = await fetch(url, { signal });
    if (!response.ok) return [];
    const data = (await response.json()) as {
      query?: {
        pages?: Record<string, {
          title?: string;
          imageinfo?: Array<{ url?: string; thumburl?: string; mime?: string; descriptionurl?: string; width?: number; height?: number }>;
        }>;
      };
    };
    const pages = Object.values(data.query?.pages || {});
    const found: WebImage[] = [];
    for (const page of pages) {
      const info = page.imageinfo?.[0];
      const imageUrl = safeImageUrl(info?.thumburl || info?.url);
      if (!imageUrl) continue;
      if (!/^image\/(png|jpe?g|webp|svg\+xml)$/i.test(info?.mime || "")) continue;
      const title = String(page.title || "").replace(/^File:/i, "");
      found.push(
        makeImage(
          imageUrl,
          title,
          safeImageUrl(info?.descriptionurl) || "https://commons.wikimedia.org/",
          found.length,
          undefined,
          info?.width,
          info?.height
        )
      );
      if (found.length >= limit) break;
    }
    return found;
  } catch {
    return [];
  }
}

async function fromTavily(
  query: string,
  limit: number,
  signal: AbortSignal
): Promise<WebImage[]> {
  const key = process.env.TAVILY_API_KEY;
  if (!key) return [];

  try {
    const response = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({
        api_key: key,
        query,
        topic: "general",
        search_depth: "basic",
        max_results: Math.max(limit * 3, 12),
        include_images: true,
        include_answer: false,
        include_raw_content: false,
      }),
    });
    if (!response.ok) return [];
    const data = (await response.json()) as {
      results?: Array<{ title?: string; url?: string; images?: unknown[]; published_date?: string }>;
      images?: unknown[];
    };

    const found: WebImage[] = [];
    const seen = new Set<string>();
    const seenPages = new Set<string>();
    const add = (
      url: string,
      title: string,
      pageUrl: string,
      allowSamePage = false,
      publishedDate?: string
    ) => {
      if (seen.has(url) || found.length >= limit) return;
      if (!allowSamePage && pageUrl && seenPages.has(pageUrl)) return;
      seen.add(url);
      if (pageUrl) seenPages.add(pageUrl);
      found.push(makeImage(url, title, pageUrl, found.length, publishedDate));
    };

    // Prefer one visual per source page so the cards are genuinely varied.
    for (const result of data.results || []) {
      const pageUrl = safeImageUrl(result.url) || "";
      for (const item of result.images || []) {
        const url = imageUrl(item);
        if (url) add(url, result.title || "", pageUrl, false, result.published_date);
        if (found.length >= limit) break;
      }
      if (found.length >= limit) break;
    }
    if (found.length < limit) {
      for (const result of data.results || []) {
        const pageUrl = safeImageUrl(result.url) || "";
        for (const item of result.images || []) {
          const url = imageUrl(item);
          if (url) add(url, result.title || "", pageUrl, true, result.published_date);
          if (found.length >= limit) break;
        }
        if (found.length >= limit) break;
      }
    }
    // Ignore query-level images without a source page/caption: they cannot be
    // attributed reliably and are disproportionately generic or decorative.
    return found;
  } catch {
    return [];
  }
}

async function fromSerper(
  query: string,
  limit: number,
  signal: AbortSignal
): Promise<WebImage[]> {
  const key = process.env.SERPER_API_KEY;
  if (!key) return [];

  try {
    const response = await fetch("https://google.serper.dev/images", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-KEY": key },
      signal,
      body: JSON.stringify({ q: query, num: Math.max(limit * 2, 8) }),
    });
    if (!response.ok) return [];
    const data = (await response.json()) as {
      images?: Array<{ title?: string; imageUrl?: string; link?: string }>;
    };
    const found: WebImage[] = [];
    const seen = new Set<string>();
    for (const item of data.images || []) {
      const url = safeImageUrl(item.imageUrl);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      found.push(makeImage(url, item.title || `Image result for ${query}`, item.link || "", found.length));
      if (found.length >= limit) break;
    }
    return found;
  } catch {
    return [];
  }
}

export function createImageRetrievalSystem(): ImageRetrievalSystem {
  return {
    async search({
      query,
      count,
      abortSignal,
      requiredGroups = [],
      visualKind,
      effort,
    }): Promise<SISMImageBundle> {
      const target = Math.max(1, Math.min(count, 2));
      const signal = abortSignal ?? AbortSignal.timeout(8_000);
      const trimmed = query.trim();
      if (!trimmed) return { images: [], degraded: "images_unavailable" };

      const terms = extractTopicTerms(trimmed);
      const subject = requiredGroups
        .map((group) =>
          group
            .map((token) => token.toLowerCase())
            .filter((token) => token && token.length > 0 && !STOPWORDS.has(token))
            .join(" ")
        )
        .filter(Boolean)
        .join(" and ");
      const searchQuery = buildImageQuery(trimmed, terms, visualKind, subject || undefined);
      const limit = effort === "high" ? 12 : effort === "medium" ? 8 : 5;

      const seen = new Set<string>();
      const candidates: WebImage[] = [];
      const addAll = (batch: WebImage[]) => {
        for (const image of batch) {
          if (seen.has(image.url)) continue;
          seen.add(image.url);
          candidates.push(image);
        }
      };

      // Commons search is literal — a short topic query ("machine learning
      // diagram") finds diagrams where a long augmented query finds nothing.
      const commonsHint =
        visualKind === "photograph" || visualKind === "product"
          ? "photo"
          : visualKind === "chart"
            ? "chart"
            : visualKind === "technical"
              ? "schematic"
              : "diagram";
      const commonsQuery = `${terms.slice(0, 3).join(" ")} ${commonsHint}`.trim();
      const commonsBatch = await fromWikimedia(commonsQuery, limit, signal);
      console.info("[image-search]", JSON.stringify({ commonsQuery, commons: commonsBatch.length, sources: commonsBatch.map((i) => i.source) }));
      addAll(commonsBatch);
      let ranked = rankImages(candidates, terms, requiredGroups, visualKind, effort);

      if (ranked.length < target) {
        addAll(await fromTavily(searchQuery, limit, signal));
        ranked = rankImages(candidates, terms, requiredGroups, visualKind, effort);
      }
      if (ranked.length < target) {
        addAll(await fromSerper(searchQuery, limit, signal));
        ranked = rankImages(candidates, terms, requiredGroups, visualKind, effort);
      }

      const images = ranked.slice(0, target).map((image, index) => ({
        ...image,
        id: `web-image-${index + 1}`,
      }));

      return {
        images,
        degraded: images.length ? undefined : "images_unavailable",
      };
    },
  };
}

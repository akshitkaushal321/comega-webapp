import type { ChartKind, ChartPoint, ChartSpec, ChartSeries } from "@/types/chart";

const CHART_BLOCK_RE = /```chart\s*([\s\S]*?)\s*```/g;
const MAX_POINTS = 60;
const VALID_TYPES: ChartKind[] = ["line", "bar", "area", "pie", "scatter"];

function cleanText(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
}

function cleanSeries(value: unknown): ChartSeries[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const series: ChartSeries[] = [];
  for (const item of value.slice(0, 6)) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const key = cleanText(raw.key, 48);
    const name = cleanText(raw.name, 80);
    if (!key || !name) continue;
    series.push({ key, name, color: cleanText(raw.color, 32) });
  }
  return series.length ? series : undefined;
}

function cleanData(value: unknown, type: ChartKind): ChartPoint[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const data = value
    .slice(0, MAX_POINTS)
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const point: ChartPoint = {};
      for (const [key, raw] of Object.entries(item as Record<string, unknown>)) {
        if (key.length > 48) continue;
        if (typeof raw === "number" && Number.isFinite(raw)) point[key] = raw;
        else if (typeof raw === "string") point[key] = raw.slice(0, 120);
      }
      return Object.keys(point).length ? point : null;
    })
    .filter((item): item is ChartPoint => item !== null);
  if (!data.length) return undefined;

  const hasNumeric = data.some((point) =>
    type === "scatter"
      ? typeof point.x === "number" && typeof point.y === "number"
      : Object.values(point).some((value) => typeof value === "number")
  );
  return hasNumeric ? data : undefined;
}

/** Parses and validates a single chart JSON payload. Returns null when unsafe. */
export function parseChartSpec(payload: string): ChartSpec | null {
  try {
    const raw = JSON.parse(payload) as Record<string, unknown>;
    if (!raw || typeof raw !== "object") return null;
    const type = typeof raw.type === "string" ? (raw.type.toLowerCase() as ChartKind) : null;
    if (!type || !VALID_TYPES.includes(type)) return null;
    const title = cleanText(raw.title, 140);
    if (!title) return null;
    const data = cleanData(raw.data, type);
    if (!data) return null;
    const dataSource =
      raw.dataSource === "user" || raw.dataSource === "illustrative" || raw.dataSource === "computed"
        ? raw.dataSource
        : "illustrative";
    return {
      type,
      title,
      description: cleanText(raw.description, 400),
      xLabel: cleanText(raw.xLabel, 80),
      yLabel: cleanText(raw.yLabel, 80),
      data,
      series: cleanSeries(raw.series),
      dataSource,
      note: cleanText(raw.note, 240),
    };
  } catch {
    return null;
  }
}

/** All valid chart blocks in a response, in order. */
export function parseChartSpecs(text: string): ChartSpec[] {
  const specs: ChartSpec[] = [];
  for (const match of text.matchAll(CHART_BLOCK_RE)) {
    const spec = parseChartSpec(match[1]);
    if (spec) specs.push(spec);
  }
  return specs;
}

/** Removes only an UNTERMINATED trailing chart block (e.g. an interrupted stream). */
function stripTrailingChart(text: string): string {
  const index = text.lastIndexOf("```chart");
  if (index >= 0 && text.indexOf("```", index + 8) === -1) return text.slice(0, index);
  return text;
}

/** Removes chart blocks so the text can be copied or read aloud cleanly. */
export function stripChartBlocks(text: string): string {
  return stripTrailingChart(text.replace(CHART_BLOCK_RE, ""))
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** True while a chart fence is still open (used for the streaming placeholder). */
export function hasPendingChartBlock(text: string): boolean {
  const lastFence = text.lastIndexOf("```chart");
  if (lastFence < 0) return false;
  return text.indexOf("```", lastFence + 8) === -1;
}

/**
 * Server-side guard: removes broken chart blocks and any chart that claims to
 * use the student's own data when no real data snapshot was supplied. Invalid
 * charts never break the text answer.
 */
export function sanitizeChartsInResponse(text: string, hasRealUserData: boolean): string {
  return stripTrailingChart(
    text.replace(CHART_BLOCK_RE, (block, payload: string) => {
      const spec = parseChartSpec(payload);
      if (!spec) return "";
      if (spec.dataSource === "user" && !hasRealUserData) return "";
      return block;
    })
  )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

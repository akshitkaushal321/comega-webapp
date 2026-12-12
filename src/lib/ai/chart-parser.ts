import type { ChartKind, ChartPoint, ChartSpec, ChartSeries } from "@/types/chart";

const CHART_BLOCK_RE = /```(chart|comega-chart|json)\s*([\s\S]*?)\s*```/gi;
const MAX_POINTS = 60;
const VALID_TYPES: ChartKind[] = ["line", "bar", "area", "pie", "scatter"];
const TYPE_ALIASES: Record<string, ChartKind> = {
  donut: "pie",
  piechart: "pie",
  column: "bar",
  histogram: "bar",
  barchart: "bar",
  linechart: "line",
  areachart: "area",
  scatterplot: "scatter",
};
const LABEL_KEYS = ["label", "name", "category", "period", "x", "year", "month", "week", "day", "date"];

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
        else if (typeof raw === "string") {
          const trimmed = raw.trim();
          const numeric = /^-?\d+(?:\.\d+)?$/.test(trimmed) && !(type !== "scatter" && LABEL_KEYS.includes(key));
          point[key] = numeric ? Number(trimmed) : raw.slice(0, 120);
        }
      }
      // Normalise the category axis: models use name/category/x/period/year
      // interchangeably; the renderer keys off `label` first.
      if (type !== "scatter" && !("label" in point) && !("name" in point)) {
        for (const key of ["category", "x", "period", "year", "month", "week", "day", "date"]) {
          if (key in point) {
            point.label = String(point[key]);
            break;
          }
        }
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
    let raw: Record<string, unknown> | null = null;
    const trimmed = payload.trim();
    try {
      raw = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      // Tolerate prose around the JSON, trailing commas, and other near-JSON
      // slips: extract the outermost object and retry once.
      const start = trimmed.indexOf("{");
      const end = trimmed.lastIndexOf("}");
      if (start < 0 || end <= start) return null;
      const repaired = trimmed.slice(start, end + 1).replace(/,\s*([}\]])/g, "$1");
      raw = JSON.parse(repaired) as Record<string, unknown>;
    }
    if (!raw || typeof raw !== "object") return null;
    const rawType = typeof raw.type === "string" ? raw.type.toLowerCase().replace(/[^a-z]/g, "") : "";
    const type = (VALID_TYPES.includes(rawType as ChartKind) ? rawType : TYPE_ALIASES[rawType]) as ChartKind | undefined;
    if (!type) return null;
    const title = cleanText(raw.title, 140) || "Chart";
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
    const spec = parseChartSpec(match[2]);
    if (spec) specs.push(spec);
  }
  return specs;
}

const CHART_FENCE_PREFIX = "```chart";
const CHART_FENCE_RE = /```(?:chart|comega-chart)\b/gi;

/** Removes only an UNTERMINATED trailing chart block (e.g. an interrupted stream). */
function stripTrailingChart(text: string): string {
  const match = [...text.matchAll(CHART_FENCE_RE)].pop();
  if (match && text.indexOf("```", (match.index ?? 0) + 8) === -1) return text.slice(0, match.index);
  return text;
}

/** Removes chart blocks so the text can be copied or read aloud cleanly. */
export function stripChartBlocks(text: string): string {
  return stripTrailingChart(
    text.replace(CHART_BLOCK_RE, (block, lang: string, payload: string) =>
      lang.toLowerCase() === "json" && !parseChartSpec(payload) ? block : ""
    )
  )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** True while a chart fence is still open (used for the streaming placeholder). */
export function hasPendingChartBlock(text: string): boolean {
  const match = [...text.matchAll(CHART_FENCE_RE)].pop();
  if (!match) return false;
  return text.indexOf("```", (match.index ?? 0) + 8) === -1;
}

/**
 * Server-side guard: removes broken chart blocks and any chart that claims to
 * use the student's own data when no real data snapshot was supplied. Invalid
 * charts never break the text answer.
 */
export function sanitizeChartsInResponse(text: string, hasRealUserData: boolean): string {
  return stripTrailingChart(
    text.replace(CHART_BLOCK_RE, (block, lang: string, payload: string) => {
      const spec = parseChartSpec(payload);
      const isJsonFence = lang.toLowerCase() === "json";
      if (!spec) return isJsonFence ? block : "";
      if (spec.dataSource === "user" && !hasRealUserData) {
        // Never present invented numbers as the student's own data — but do
        // not silently delete the visual either: relabel as illustrative so
        // the chart card itself carries the honesty badge.
        spec.dataSource = "illustrative";
        return `${CHART_FENCE_PREFIX}\n${JSON.stringify(spec)}\n\`\`\``;
      }
      return block;
    })
  )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

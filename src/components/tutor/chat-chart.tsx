"use client";

import { Component, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { BarChart3, Download, Info, LayoutGrid, RotateCcw } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Brush,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ChartSpec } from "@/types/chart";

/** Comega pink family for every chart series/slice — model-specified colors are ignored on purpose. */
const CHART_COLORS = ["#EE217F", "#FF6B9D", "#BE185D", "#F472B6", "#E11D63", "#FDA4C8"];
/** Zoom only appears when there is enough data for a window to mean anything. */
const BRUSH_MIN_POINTS = 9;

function useReduceMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** A broken chart must never take down the chat message around it. */
export class ChartErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) return <ChartUnavailable />;
    return this.props.children;
  }
}

export function ChartPending() {
  return (
    <div className="my-4 flex items-center gap-2.5 rounded-[12px] border border-white/[0.08] bg-[#181818] px-4 py-3 text-[12px] text-[#9CA3AF] animate-fade-in">
      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/15 border-t-[#EE217F]" />
      Preparing chart…
    </div>
  );
}

export function ChartUnavailable({ note }: { note?: string }) {
  return (
    <div className="my-4 rounded-[12px] border border-dashed border-white/[0.12] bg-white/[0.02] px-4 py-3 text-[11px] text-[#8E8E9E]">
      {note ?? "A chart was requested but could not be rendered here. The written answer above is complete."}
    </div>
  );
}

interface TooltipPayloadItem {
  name?: string;
  value?: number | string;
  color?: string;
  dataKey?: string;
}

function ChartTooltip({
  active,
  payload,
  label,
  yLabel,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string | number;
  yLabel?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="max-w-[220px] rounded-[10px] border border-white/[0.14] bg-[#1c1c20]/95 px-3 py-2 shadow-xl shadow-black/50 backdrop-blur-sm">
      {label !== undefined && label !== "" && (
        <div className="mb-1 truncate text-[10px] font-semibold uppercase tracking-wide text-[#8E8E9E]">{String(label)}</div>
      )}
      {payload.slice(0, 5).map((item, index) => (
        <div key={`${item.dataKey}-${index}`} className="flex items-center justify-between gap-3 py-0.5 text-[11px]">
          <span className="flex min-w-0 items-center gap-1.5 text-[#A1A1AA]">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: item.color || CHART_COLORS[index] }} />
            <span className="truncate">{item.name || yLabel || "Value"}</span>
          </span>
          <span className="shrink-0 font-semibold tabular-nums text-[#E5E7EB]">{item.value}</span>
        </div>
      ))}
    </div>
  );
}

const axisStyle = { fill: "#8E8E9E", fontSize: 11 };

interface LegendEntry {
  key: string;
  name: string;
  color: string;
}

/** Legend chips double as series toggles — no extra UI, no re-layout. */
function SeriesLegend({
  entries,
  hidden,
  onToggle,
}: {
  entries: LegendEntry[];
  hidden: Set<string>;
  onToggle: (key: string) => void;
}) {
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5 px-3.5 pb-1 pt-2.5 sm:px-4">
      {entries.map((entry) => {
        const off = hidden.has(entry.key);
        return (
          <button
            key={entry.key}
            type="button"
            onClick={() => onToggle(entry.key)}
            aria-pressed={!off}
            title={off ? `Show ${entry.name}` : `Hide ${entry.name}`}
            className={`inline-flex max-w-[180px] items-center gap-1.5 rounded-full border px-2 py-[3px] text-[10.5px] transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-white/40 ${
              off
                ? "border-white/[0.07] bg-transparent text-[#6B6B72] line-through"
                : "border-white/[0.12] bg-white/[0.04] text-[#D4D4D8] hover:bg-white/[0.08]"
            }`}
          >
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ background: off ? "#44444A" : entry.color }}
              aria-hidden="true"
            />
            <span className="truncate">{entry.name}</span>
          </button>
        );
      })}
    </div>
  );
}

function DataTable({
  spec,
  entries,
}: {
  spec: ChartSpec;
  entries: LegendEntry[];
}) {
  const labelKey = spec.type === "scatter" ? "x" : spec.data[0] && "label" in spec.data[0] ? "label" : "name";
  // The table is the accessible fallback for the whole series, so it always
  // shows every column — hiding a series only affects the drawing.
  const columns = entries;

  if (spec.type === "pie") {
    return (
      <div className="overflow-x-auto border-t border-white/[0.07] px-3.5 py-3 sm:px-4">
        <table className="w-full min-w-[260px] border-collapse text-left text-[12px]">
          <thead>
            <tr className="text-[10px] uppercase tracking-wide text-[#8E8E9E]">
              <th className="py-1.5 pr-3 font-semibold">Label</th>
              <th className="py-1.5 text-right font-semibold">Value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {spec.data.map((row, index) => (
              <tr key={index}>
                <td className="py-1.5 pr-3 text-[#D4D4D8]">{String(row[labelKey] ?? "")}</td>
                <td className="py-1.5 text-right tabular-nums text-[#E5E7EB]">{String(row.value ?? "")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto border-t border-white/[0.07] px-3.5 py-3 sm:px-4">
      <table className="w-full min-w-[300px] border-collapse text-left text-[12px]">
        <thead>
          <tr className="text-[10px] uppercase tracking-wide text-[#8E8E9E]">
            <th className="py-1.5 pr-3 font-semibold">{spec.type === "scatter" ? spec.xLabel || "x" : "Label"}</th>
            {columns.map((column) => (
              <th key={column.key} className="py-1.5 pl-3 text-right font-semibold">
                {column.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.06]">
          {spec.data.slice(0, 60).map((row, index) => (
            <tr key={index}>
              <td className="py-1.5 pr-3 text-[#D4D4D8]">{String(row[labelKey] ?? "")}</td>
              {columns.map((column) => (
                <td key={column.key} className="py-1.5 pl-3 text-right tabular-nums text-[#E5E7EB]">
                  {row[column.key] === undefined ? "—" : String(row[column.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ChatChart({ spec }: { spec: ChartSpec }) {
  const reduceMotion = useReduceMotion();
  const chartRef = useRef<HTMLDivElement | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [showTable, setShowTable] = useState(false);
  // Remount key: recharts keeps the brush window internally, so a hard reset is
  // the only reliable way to restore the full range.
  const [resetKey, setResetKey] = useState(0);
  const instanceId = useId().replace(/[^a-zA-Z0-9]/g, "");

  const xKey = useMemo(() => {
    if (spec.type === "scatter") return "x";
    return spec.data[0] && "label" in spec.data[0] ? "label" : "name";
  }, [spec]);
  const nameKey = useMemo(() => (spec.data[0] && "name" in spec.data[0] ? "name" : "label"), [spec]);
  const series = useMemo(
    () => spec.series?.filter((item) => spec.data.some((point) => typeof point[item.key] === "number")) ?? [],
    [spec]
  );
  const hasSeries = series.length > 0;
  const colorFor = (index: number, _specColor?: string) => CHART_COLORS[index % CHART_COLORS.length];

  const baseSeries = useMemo(
    () => (hasSeries ? series : [{ key: "value", name: spec.yLabel || "Value" }]),
    [hasSeries, series, spec.yLabel]
  );

  /** Legend entries: one per series, or one per slice for a pie. */
  const entries = useMemo<LegendEntry[]>(() => {
    if (spec.type === "pie") {
      return spec.data.slice(0, 8).map((row, index) => ({
        key: String(row[labelKeyOf(row)] ?? `slice-${index}`),
        name: String(row[labelKeyOf(row)] ?? `Slice ${index + 1}`),
        color: CHART_COLORS[index % CHART_COLORS.length],
      }));
    }
    return baseSeries.map((item, index) => ({
      key: item.key,
      name: item.name,
      color: CHART_COLORS[index % CHART_COLORS.length],
    }));
  }, [baseSeries, spec.data, spec.type]);

  const visibleSeries = baseSeries
    .map((item, index) => ({ ...item, color: CHART_COLORS[index % CHART_COLORS.length] }))
    .filter((item) => !hidden.has(item.key));
  const canZoom = (spec.type === "line" || spec.type === "area") && spec.data.length >= BRUSH_MIN_POINTS;
  const legend = (
    <SeriesLegend
      entries={entries}
      hidden={hidden}
      onToggle={(key) =>
        setHidden((previous) => {
          const next = new Set(previous);
          if (next.has(key)) next.delete(key);
          else next.add(key);
          return next;
        })
      }
    />
  );

  const tooltip = <Tooltip content={<ChartTooltip yLabel={spec.yLabel} />} cursor={{ stroke: "rgba(255,255,255,0.14)" }} />;
  const brush = canZoom ? (
    <Brush
      dataKey={String(xKey)}
      height={20}
      travellerWidth={7}
      stroke="#EE217F"
      fill="rgba(238,33,127,0.10)"
    />
  ) : null;

  const downloadPng = () => {
    try {
      const svg = chartRef.current?.querySelector("svg.recharts-surface") as SVGSVGElement | null;
      if (!svg) return;
      const width = Math.round(svg.viewBox?.baseVal?.width || svg.clientWidth || 640);
      const height = Math.round(svg.viewBox?.baseVal?.height || svg.clientHeight || 320);
      const clone = svg.cloneNode(true) as SVGSVGElement;
      clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      clone.setAttribute("width", String(width));
      clone.setAttribute("height", String(height));
      const source = new XMLSerializer().serializeToString(clone);
      const url = URL.createObjectURL(new Blob([source], { type: "image/svg+xml;charset=utf-8" }));
      const image = new Image();
      image.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = width * 2;
          canvas.height = height * 2;
          const context = canvas.getContext("2d");
          if (context) {
            context.fillStyle = "#181818";
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            canvas.toBlob((blob) => {
              if (!blob) return;
              const link = document.createElement("a");
              link.href = URL.createObjectURL(blob);
              link.download = `${spec.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "chart"}.png`;
              link.click();
              window.setTimeout(() => URL.revokeObjectURL(link.href), 2000);
              setDownloaded(true);
              window.setTimeout(() => setDownloaded(false), 1800);
            }, "image/png");
          }
        } finally {
          URL.revokeObjectURL(url);
        }
      };
      image.onerror = () => URL.revokeObjectURL(url);
      image.src = url;
    } catch {
      // Download is a convenience; the chart itself keeps working.
    }
  };

  return (
    <figure className="my-4 overflow-hidden rounded-[14px] border border-white/[0.09] bg-[#181818] animate-fade-in">
      <figcaption className="flex items-start justify-between gap-3 border-b border-white/[0.07] px-3.5 py-3 sm:px-4">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[9px] bg-[#EE217F]/15 text-[#FF8FB8]">
            <BarChart3 className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h4 className="truncate text-[13px] font-semibold text-[#E5E7EB] sm:text-[14px]">{spec.title}</h4>
            {spec.description && <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[#9CA3AF]">{spec.description}</p>}
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="rounded-full border border-white/[0.09] bg-white/[0.04] px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[#A1A1AA]">
                {spec.type} chart
              </span>
              <span className={`rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                spec.dataSource === "user"
                  ? "bg-[#55C98A]/12 text-[#55C98A]"
                  : "bg-white/[0.04] text-[#8E8E9E]"
              }`}>
                {spec.dataSource === "user" ? "Your data" : spec.dataSource === "computed" ? "Calculated" : "Illustrative"}
              </span>
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowTable((value) => !value)}
            aria-pressed={showTable}
            aria-label={showTable ? "Hide data table" : "Show data table"}
            title={showTable ? "Hide data table" : "Show data table"}
            className={`grid h-9 w-9 place-items-center rounded-[9px] border transition-colors ${
              showTable
                ? "border-[#EE217F]/45 bg-[#EE217F]/12 text-[#FF8FB8]"
                : "border-white/[0.09] text-[#A1A1AA] hover:bg-white/[0.07] hover:text-[#E5E7EB]"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={downloadPng}
            aria-label="Download chart as PNG"
            title="Download chart"
            className="grid h-9 w-9 place-items-center rounded-[9px] border border-white/[0.09] text-[#A1A1AA] transition-colors hover:bg-white/[0.07] hover:text-[#E5E7EB]"
          >
            <Download className={`h-3.5 w-3.5 ${downloaded ? "text-[#55C98A]" : ""}`} aria-hidden="true" />
          </button>
        </div>
      </figcaption>

      {legend}

      <div ref={chartRef} className="h-[240px] w-full min-w-0 px-1 pt-1 pb-1 sm:h-[290px] sm:px-2">
        <ResponsiveContainer key={resetKey} width="100%" height="100%">
          {spec.type === "pie" ? (
            <PieChart>
              <Pie
                data={spec.data.filter((row, index) => !hidden.has(String(row[labelKeyOf(row)] ?? `slice-${index}`)))}
                dataKey="value"
                nameKey={nameKey}
                cx="50%"
                cy="50%"
                outerRadius="72%"
                paddingAngle={2}
                isAnimationActive={!reduceMotion}
              >
                {spec.data
                  .filter((row, index) => !hidden.has(String(row[labelKeyOf(row)] ?? `slice-${index}`)))
                  .map((_, index) => <Cell key={index} fill={colorFor(index)} />)}
              </Pie>
              {tooltip}
            </PieChart>
          ) : spec.type === "scatter" ? (
            <ScatterChart margin={{ top: 8, right: 14, bottom: 18, left: 4 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" />
              <XAxis type="number" dataKey="x" name={spec.xLabel || "x"} stroke="rgba(255,255,255,0.14)" tick={axisStyle} label={{ value: spec.xLabel, position: "insideBottom", offset: -12, fill: "#8E8E9E", fontSize: 10 }} />
              <YAxis type="number" dataKey="y" name={spec.yLabel || "y"} stroke="rgba(255,255,255,0.14)" tick={axisStyle} width={42} />
              {tooltip}
              <Scatter data={spec.data} fill={CHART_COLORS[0]} isAnimationActive={!reduceMotion} />
            </ScatterChart>
          ) : spec.type === "bar" ? (
            <BarChart data={spec.data} margin={{ top: 8, right: 12, bottom: 18, left: 0 }}>
              <CartesianGrid strokeDasharray="3 4" stroke="rgba(255,255,255,0.07)" vertical={false} />
              <XAxis dataKey={String(xKey)} stroke="rgba(255,255,255,0.14)" tick={axisStyle} interval="preserveStartEnd" />
              <YAxis stroke="rgba(255,255,255,0.14)" tick={axisStyle} width={42} label={spec.yLabel ? { value: spec.yLabel, angle: -90, position: "insideLeft", fill: "#8E8E9E", fontSize: 10 } : undefined} />
              {tooltip}
              {visibleSeries.map((item) => (
                <Bar key={item.key} dataKey={item.key} name={item.name} fill={item.color} radius={[5, 5, 0, 0]} maxBarSize={38} isAnimationActive={!reduceMotion}>
                  {/* Single-series charts: every bar gets the next palette colour. */}
                  {!hasSeries &&
                    spec.data.map((_, cellIndex) => (
                      <Cell key={cellIndex} fill={colorFor(cellIndex)} />
                    ))}
                </Bar>
              ))}
            </BarChart>
          ) : spec.type === "area" ? (
            <AreaChart data={spec.data} margin={{ top: 8, right: 12, bottom: canZoom ? 4 : 18, left: 0 }}>
              <defs>
                {visibleSeries.map((item) => (
                  <linearGradient key={item.key} id={`cm-area-${instanceId}-${item.key}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={item.color} stopOpacity={0.35} />
                    <stop offset="100%" stopColor={item.color} stopOpacity={0.02} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid strokeDasharray="3 4" stroke="rgba(255,255,255,0.07)" vertical={false} />
              <XAxis dataKey={String(xKey)} stroke="rgba(255,255,255,0.14)" tick={axisStyle} interval="preserveStartEnd" />
              <YAxis stroke="rgba(255,255,255,0.14)" tick={axisStyle} width={42} />
              {tooltip}
              {brush}
              {visibleSeries.map((item) => (
                <Area key={item.key} type="monotone" dataKey={item.key} name={item.name} stroke={item.color} strokeWidth={2} fill={`url(#cm-area-${instanceId}-${item.key})`} isAnimationActive={!reduceMotion} />
              ))}
            </AreaChart>
          ) : (
            <LineChart data={spec.data} margin={{ top: 8, right: 12, bottom: canZoom ? 4 : 18, left: 0 }}>
              <CartesianGrid strokeDasharray="3 4" stroke="rgba(255,255,255,0.07)" vertical={false} />
              <XAxis dataKey={String(xKey)} stroke="rgba(255,255,255,0.14)" tick={axisStyle} interval="preserveStartEnd" />
              <YAxis stroke="rgba(255,255,255,0.14)" tick={axisStyle} width={42} />
              {tooltip}
              {brush}
              {visibleSeries.map((item) => (
                <Line key={item.key} type="monotone" dataKey={item.key} name={item.name} stroke={item.color} strokeWidth={2} dot={{ r: 2.5, fill: item.color }} activeDot={{ r: 4 }} isAnimationActive={!reduceMotion} />
              ))}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>

      {canZoom && (
        <div className="flex items-center justify-between gap-2 px-3.5 pb-1 text-[10px] text-[#7C7C85]">
          <span>Drag the handles below the chart to zoom</span>
          <button
            type="button"
            onClick={() => {
              setHidden(new Set());
              setResetKey((value) => value + 1);
            }}
            className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] px-2 py-0.5 transition-colors hover:bg-white/[0.06] hover:text-[#D4D4D8]"
            aria-label="Reset chart view"
          >
            <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
            Reset
          </button>
        </div>
      )}

      {showTable && <DataTable spec={spec} entries={entries} />}

      {(spec.note || spec.dataSource === "illustrative") && (
        <div className="flex items-start gap-1.5 border-t border-white/[0.07] px-3.5 py-2.5 text-[10.5px] leading-snug text-[#8E8E9E]">
          <Info className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{spec.note || "Illustrative values — included to explain the pattern, not measured data."}</span>
        </div>
      )}
    </figure>
  );
}

/** Pie slices are keyed by their label field, which may be "label" or "name". */
function labelKeyOf(row: Record<string, string | number | undefined>): string {
  return "label" in row ? "label" : "name";
}

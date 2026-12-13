"use client";

import { Component, useMemo, useRef, useState, type ReactNode } from "react";
import { Download, BarChart3, Info } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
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
  ZAxis,
} from "recharts";
import type { ChartSpec } from "@/types/chart";

const CHART_COLORS = ["#579BFF", "#55C98A", "#E8C65A", "#A78BFA", "#D97757", "#8FC0FF"];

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
      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/15 border-t-[#579BFF]" />
      Preparing chart…
    </div>
  );
}

export function ChartUnavailable() {
  return (
    <div className="my-4 rounded-[12px] border border-dashed border-white/[0.12] bg-white/[0.02] px-4 py-3 text-[11px] text-[#8E8E9E]">
      A chart was requested but could not be rendered here. The written answer above is complete.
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

export function ChatChart({ spec }: { spec: ChartSpec }) {
  const reduceMotion = useReduceMotion();
  const chartRef = useRef<HTMLDivElement | null>(null);
  const [downloaded, setDownloaded] = useState(false);

  const xKey = useMemo(() => {
    if (spec.type === "scatter") return "x";
    const first = spec.data[0] as Record<string, unknown> | undefined;
    if (!first) return "label";
    for (const key of ["label", "name", "category", "x", "period", "year", "month"]) {
      if (key in first) return key;
    }
    return "label";
  }, [spec]);
  const nameKey = useMemo(() => {
    const first = spec.data[0] as Record<string, unknown> | undefined;
    if (!first) return "label";
    for (const key of ["name", "label", "category", "x", "period", "year", "month"]) {
      if (typeof first[key] === "string" || typeof first[key] === "number") return key;
    }
    return "label";
  }, [spec]);
  const valueKey = useMemo(() => {
    const first = spec.data[0] as Record<string, unknown> | undefined;
    if (!first) return "value";
    if (typeof first.value === "number") return "value";
    const declared = spec.series?.find((item) => typeof first[item.key] === "number");
    if (declared) return declared.key;
    const numeric = Object.entries(first).find(([key, val]) => key !== nameKey && typeof val === "number");
    return numeric ? numeric[0] : "value";
  }, [spec, nameKey]);
  const series = useMemo(
    () => spec.series?.filter((item) => spec.data.some((point) => typeof point[item.key] === "number")) ?? [],
    [spec]
  );
  const hasSeries = series.length > 0;
  const colorFor = (index: number, color?: string) => color || CHART_COLORS[index % CHART_COLORS.length];
  const tooltip = <Tooltip content={<ChartTooltip yLabel={spec.yLabel} />} cursor={{ stroke: "rgba(255,255,255,0.14)" }} />;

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
          <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[9px] bg-[#579BFF]/15 text-[#8FC0FF]">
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
        <button
          type="button"
          onClick={downloadPng}
          aria-label="Download chart as PNG"
          title="Download chart"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-[9px] border border-white/[0.09] text-[#A1A1AA] transition-colors hover:bg-white/[0.07] hover:text-[#E5E7EB]"
        >
          <Download className={`h-3.5 w-3.5 ${downloaded ? "text-[#55C98A]" : ""}`} aria-hidden="true" />
        </button>
      </figcaption>

      <div ref={chartRef} className="h-[240px] w-full min-w-0 px-1 pt-3 pb-1 sm:h-[290px] sm:px-2">
        <ResponsiveContainer width="100%" height="100%">
          {spec.type === "pie" ? (
            <PieChart>
              <Pie
                data={spec.data}
                dataKey={valueKey}
                nameKey={nameKey}
                cx="50%"
                cy="50%"
                outerRadius="72%"
                paddingAngle={2}
                isAnimationActive={!reduceMotion}
              >
                {spec.data.map((_, index) => <Cell key={index} fill={colorFor(index, series[index]?.color)} />)}
              </Pie>
              {tooltip}
            </PieChart>
          ) : spec.type === "scatter" ? (
            <ScatterChart margin={{ top: 8, right: 14, bottom: 18, left: 4 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" />
              <XAxis type="number" dataKey="x" name={spec.xLabel || "x"} stroke="rgba(255,255,255,0.14)" tick={axisStyle} label={{ value: spec.xLabel, position: "insideBottom", offset: -12, fill: "#8E8E9E", fontSize: 10 }} />
              <YAxis type="number" dataKey="y" name={spec.yLabel || "y"} stroke="rgba(255,255,255,0.14)" tick={axisStyle} width={42} />
              <ZAxis range={[60, 60]} />
              {tooltip}
              <Scatter data={spec.data} fill={CHART_COLORS[0]} isAnimationActive={!reduceMotion} />
            </ScatterChart>
          ) : spec.type === "bar" ? (
            <BarChart data={spec.data} margin={{ top: 8, right: 12, bottom: 18, left: 0 }}>
              <CartesianGrid strokeDasharray="3 4" stroke="rgba(255,255,255,0.07)" vertical={false} />
              <XAxis dataKey={String(xKey)} stroke="rgba(255,255,255,0.14)" tick={axisStyle} interval="preserveStartEnd" />
              <YAxis stroke="rgba(255,255,255,0.14)" tick={axisStyle} width={42} label={spec.yLabel ? { value: spec.yLabel, angle: -90, position: "insideLeft", fill: "#8E8E9E", fontSize: 10 } : undefined} />
              {tooltip}
              {(hasSeries ? series : [{ key: valueKey, name: spec.yLabel || "Value" }]).map((item, index) => (
                <Bar key={item.key} dataKey={item.key} name={item.name} fill={colorFor(index, item.color)} radius={[5, 5, 0, 0]} maxBarSize={38} isAnimationActive={!reduceMotion}>
                  {/* Single-series charts: every bar gets the next palette colour. */}
                  {!hasSeries &&
                    spec.data.map((_, cellIndex) => (
                      <Cell key={cellIndex} fill={colorFor(cellIndex, item.color)} />
                    ))}
                </Bar>
              ))}
            </BarChart>
          ) : spec.type === "area" ? (
            <AreaChart data={spec.data} margin={{ top: 8, right: 12, bottom: 18, left: 0 }}>
              <defs>
                {(hasSeries ? series : [{ key: valueKey, name: "Value", color: undefined }]).map((item, index) => (
                  <linearGradient key={item.key} id={`chat-area-${index}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={colorFor(index, item.color)} stopOpacity={0.35} />
                    <stop offset="100%" stopColor={colorFor(index, item.color)} stopOpacity={0.02} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid strokeDasharray="3 4" stroke="rgba(255,255,255,0.07)" vertical={false} />
              <XAxis dataKey={String(xKey)} stroke="rgba(255,255,255,0.14)" tick={axisStyle} interval="preserveStartEnd" />
              <YAxis stroke="rgba(255,255,255,0.14)" tick={axisStyle} width={42} />
              {tooltip}
              {(hasSeries ? series : [{ key: valueKey, name: spec.yLabel || "Value" }]).map((item, index) => (
                <Area key={item.key} type="monotone" dataKey={item.key} name={item.name} stroke={colorFor(index, item.color)} strokeWidth={2} fill={`url(#chat-area-${index})`} isAnimationActive={!reduceMotion} />
              ))}
            </AreaChart>
          ) : (
            <LineChart data={spec.data} margin={{ top: 8, right: 12, bottom: 18, left: 0 }}>
              <CartesianGrid strokeDasharray="3 4" stroke="rgba(255,255,255,0.07)" vertical={false} />
              <XAxis dataKey={String(xKey)} stroke="rgba(255,255,255,0.14)" tick={axisStyle} interval="preserveStartEnd" />
              <YAxis stroke="rgba(255,255,255,0.14)" tick={axisStyle} width={42} />
              {tooltip}
              {(hasSeries ? series : [{ key: valueKey, name: spec.yLabel || "Value" }]).map((item, index) => (
                <Line key={item.key} type="monotone" dataKey={item.key} name={item.name} stroke={colorFor(index, item.color)} strokeWidth={2} dot={{ r: 2.5, fill: colorFor(index, item.color) }} activeDot={{ r: 4 }} isAnimationActive={!reduceMotion} />
              ))}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>

      {(spec.note || spec.dataSource === "illustrative") && (
        <div className="flex items-start gap-1.5 border-t border-white/[0.07] px-3.5 py-2.5 text-[10.5px] leading-snug text-[#8E8E9E]">
          <Info className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{spec.note || "Illustrative values — included to explain the pattern, not measured data."}</span>
        </div>
      )}
    </figure>
  );
}

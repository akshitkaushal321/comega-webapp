"use client";

import { useMemo } from "react";
import type { StudyHeatmapDay } from "@/types/dashboard";
import { formatStudyDuration } from "@/lib/format-study-duration";

function cellStyle(seconds: number): React.CSSProperties {
  if (seconds <= 0) return { backgroundColor: "rgba(255,255,255,0.05)" };
  const opacity = seconds < 15 * 60 ? 0.3 : seconds < 30 * 60 ? 0.55 : seconds < 60 * 60 ? 0.8 : 1;
  return { backgroundColor: `rgba(85, 201, 138, ${opacity})` };
}

function formatDayLabel(dateKey: string, seconds: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const label = new Date(y, (m ?? 1) - 1, d ?? 1).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });
  return seconds > 0 ? `${label} · ${formatStudyDuration(seconds)} studied` : `${label} · No study time`;
}

/**
 * Study activity heatmap (last 15 weeks) from verified study sessions.
 * Styled with the dashboard's existing card tokens — calm monochrome with
 * the app's soft green used only for activity intensity.
 */
export function StudyHeatmap({ days }: { days?: StudyHeatmapDay[] }) {
  const weeks = useMemo(() => {
    const list = days ?? [];
    const chunks: StudyHeatmapDay[][] = [];
    for (let i = 0; i < list.length; i += 7) chunks.push(list.slice(i, i + 7));
    return chunks;
  }, [days]);

  const totalSeconds = useMemo(
    () => (days ?? []).reduce((sum, day) => sum + day.seconds, 0),
    [days]
  );

  return (
    <div className="cm-card rounded-[var(--radius-card-outer)] border border-white/[0.08] bg-[var(--card-surface)] p-5 shadow-sm transition-colors duration-200 hover:border-white/[0.16]">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-[14px] font-medium leading-tight text-[#E5E5E5] sm:text-[15px]">Study activity</h2>
          <p className="mt-0.5 text-[12px] font-normal text-[#A1A1AA]">
            {totalSeconds > 0
              ? `${formatStudyDuration(totalSeconds)} studied in the last 15 weeks`
              : "Your tracked study time will appear here as you learn"}
          </p>
        </div>
        <div className="flex items-center gap-1.5 text-[10px] font-normal text-[#71717A]">
          <span>Less</span>
          {[0, 0.3, 0.55, 0.8, 1].map((opacity) => (
            <span
              key={opacity}
              className="inline-block h-[10px] w-[10px] rounded-[3px]"
              style={
                opacity === 0
                  ? { backgroundColor: "rgba(255,255,255,0.05)" }
                  : { backgroundColor: `rgba(85, 201, 138, ${opacity})` }
              }
            />
          ))}
          <span>More</span>
        </div>
      </div>

      <div className="mt-4 overflow-x-auto pb-1">
        <div className="flex min-w-[520px] gap-[3px]" role="img" aria-label="Study activity heatmap for the last 15 weeks">
          {weeks.map((week, weekIndex) => (
            <div key={weekIndex} className="flex flex-col gap-[3px]">
              {week.map((day) => (
                <span
                  key={day.date}
                  title={formatDayLabel(day.date, day.seconds)}
                  className="block h-[10px] w-[10px] rounded-[3px]"
                  style={cellStyle(day.seconds)}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

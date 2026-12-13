"use client";

import { useEffect, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Activity, Award, Clock, TrendingUp } from "lucide-react";
import type { ProgressDataPoint, ProgressTimeframe, StudentProgressMetrics, SubjectProgressSummary } from "@/types";
import { formatStudyDuration } from "@/lib/format-study-duration";
import { SegmentedControl } from "@/components/ui/segmented-control";

interface ProgressTrackingChartProps {
  dataset?: Record<ProgressTimeframe, StudentProgressMetrics>;
  subjectProgress?: SubjectProgressSummary[];
}

const TIMEFRAMES: { key: ProgressTimeframe; label: string }[] = [
  { key: "daily", label: "Daily" },
  { key: "weekly", label: "Weekly" },
  { key: "monthly", label: "Monthly" },
  { key: "yearly", label: "Yearly" },
];

const SERIES_COLORS = ["#E05252", "#E8C65A"];
const SCORE_TARGET = 75;

function useAnimatedCounter(target: number, duration = 700, decimals = 0) {
  const [val, setVal] = useState(target);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const id = requestAnimationFrame(() => setVal(target));
      return () => cancelAnimationFrame(id);
    }

    let startTime: number | null = null;
    let frameId: number;
    const step = (timestamp: number) => {
      if (!startTime) startTime = timestamp;
      const progress = Math.min((timestamp - startTime) / duration, 1);
      const current = target * (1 - Math.pow(1 - progress, 3));
      setVal(decimals > 0 ? Number(current.toFixed(decimals)) : Math.round(current));
      if (progress < 1) frameId = requestAnimationFrame(step);
      else setVal(target);
    };
    frameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameId);
  }, [target, duration, decimals]);

  return val;
}

interface TooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ProgressDataPoint }>;
  subjects: SubjectProgressSummary[];
  scoredSubjectIds: string[];
  showOverallScore: boolean;
}

function ProgressTooltip({ active, payload, subjects, scoredSubjectIds, showOverallScore }: TooltipProps) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  const studyHours = point.studyHours;

  return (
    <div className="min-w-[168px] rounded-[10px] border border-white/[0.1] bg-[var(--card-surface)] p-3 text-[11px] shadow-xl backdrop-blur-md">
      <div className="mb-2 border-b border-white/[0.08] pb-1 font-medium text-[#E5E5E5]">{point.label}</div>
      <div className="mb-1.5 flex items-center gap-1.5 text-[#D4D4D8]">
        <Clock className="h-3 w-3 text-[#55C98A]" />
        <span>Study time: <strong className="tabular-nums">{formatStudyDuration(studyHours * 3600)}</strong></span>
      </div>
      {scoredSubjectIds.map((subjectId) => {
        const score = point.subjectScores?.[subjectId];
        if (score === undefined) return null;
        const subject = subjects.find((item) => item.subjectId === subjectId);
        return (
          <div key={subjectId} className="flex items-center gap-1.5 text-[#D4D4D8]">
            <span className="h-2 w-2 rounded-[2px]" style={{ backgroundColor: SERIES_COLORS[scoredSubjectIds.indexOf(subjectId) % SERIES_COLORS.length] }} />
            <span className="max-w-[120px] truncate">{subject?.subjectTitle || "Subject"}:</span>
            <strong className="tabular-nums">{score}%</strong>
          </div>
        );
      })}
      {showOverallScore && point.quizScore !== undefined && (
        <div className="flex items-center gap-1.5 text-[#D4D4D8]">
          <span className="h-2 w-2 rounded-[2px] bg-[#E05252]" />
          <span>Average score:</span>
          <strong className="tabular-nums">{point.quizScore}%</strong>
        </div>
      )}
      <div className="mt-1.5 flex items-center gap-1.5 text-[#A1A1AA]">
        <Activity className="h-3 w-3" />
        <span>Activities: <strong className="tabular-nums">{point.activitiesCount}</strong></span>
      </div>
    </div>
  );
}

export function ProgressTrackingChart({ dataset, subjectProgress = [] }: ProgressTrackingChartProps) {
  const [selectedTimeframe, setSelectedTimeframe] = useState<ProgressTimeframe>("weekly");
  const currentMetrics = dataset?.[selectedTimeframe];
  const chartData = currentMetrics?.data ?? [];
  const scoredSubjects = subjectProgress.filter((subject) =>
    chartData.some((point) => point.subjectScores?.[subject.subjectId] !== undefined)
  );
  const scoredSubjectIds = scoredSubjects.map((subject) => subject.subjectId);
  const hasScoreMetrics = chartData.some((point) => point.quizScore !== undefined);
  const showOverallScore = hasScoreMetrics && scoredSubjects.length === 0;
  const hasStudyTime = chartData.some((point) => point.studyHours > 0);
  const hasScoreData = scoredSubjects.length > 0;
  const hasChartData = hasStudyTime || hasScoreData || showOverallScore;
  const maxStudyHours = Math.max(0.25, ...chartData.map((point) => point.studyHours));

  const animatedStudySeconds = useAnimatedCounter(Math.round((currentMetrics?.totalStudyHours ?? 0) * 3600));
  const animatedScore = useAnimatedCounter(currentMetrics?.averageScore ?? 0);
  const animatedTasks = useAnimatedCounter(currentMetrics?.activitiesCompleted ?? 0);

  return (
    <section className="flex flex-1 flex-col space-y-4 rounded-[var(--radius-card-outer)] border border-white/[0.08] bg-[var(--card-surface)] p-5 shadow-sm transition-colors duration-200 hover:border-white/[0.16]" aria-labelledby="dashboard-progress-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <TrendingUp className="h-5 w-5 shrink-0 text-[#A1A1AA]" aria-hidden="true" />
          <div>
            <h2 id="dashboard-progress-title" className="text-[14px] font-medium leading-tight text-[#E5E5E5] sm:text-[15px]">Your Study Progress</h2>
            <p className="text-[12px] font-normal text-[#A1A1AA]">Study time and assessment scores by subject</p>
          </div>
        </div>
        <SegmentedControl
          value={selectedTimeframe}
          onChange={setSelectedTimeframe}
          ariaLabel="Progress chart timeframe"
          className="w-full self-start sm:w-auto sm:self-auto"
          options={TIMEFRAMES.map(({ key, label }) => ({ value: key, label }))}
        />
      </div>

      {currentMetrics && (
        <div className="grid grid-cols-3 gap-3 border-t border-white/[0.06] pt-3">
          <div className="space-y-0.5">
            <span className="block text-[11px] font-normal text-[#A1A1AA]">Study Time</span>
            <span className="text-[15px] font-semibold tabular-nums text-[#E5E5E5] sm:text-[16px]">{formatStudyDuration(animatedStudySeconds)}</span>
          </div>
          <div className="space-y-0.5">
            <span className="block text-[11px] font-normal text-[#A1A1AA]">Average Score</span>
            {hasScoreMetrics ? (
              <span className="text-[15px] font-semibold tabular-nums text-[#E05252] sm:text-[16px]">{animatedScore}%</span>
            ) : (
              <span className="text-[15px] font-semibold tabular-nums text-[#71717A] sm:text-[16px]" title="No completed assessments in this period">—</span>
            )}
          </div>
          <div className="space-y-0.5">
            <span className="block text-[11px] font-normal text-[#A1A1AA]">Completed Tasks</span>
            <span className="text-[15px] font-semibold tabular-nums text-[#E5E5E5] sm:text-[16px]">{animatedTasks}</span>
          </div>
        </div>
      )}

      {!hasChartData ? (
        <div className="app-empty-state min-h-[190px] flex-1 rounded-[12px] border border-dashed border-white/[0.08] bg-[var(--card-surface)]">
          <Activity className="mb-1.5 h-5 w-5 text-[#525252]" aria-hidden="true" />
          <p className="text-[13px] font-medium text-[#E5E5E5]">No progress data for this period</p>
          <p className="mt-0.5 max-w-xs text-[12px] font-normal leading-tight text-[#A1A1AA]">
            Tracked study time and completed assessment scores will appear here.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-[#A1A1AA]" aria-label="Chart legend">
            {hasStudyTime && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-[2px] bg-[#55C98A]" /> Study time
              </span>
            )}
            {scoredSubjects.map((subject, index) => (
              <span key={subject.subjectId} className="inline-flex max-w-full items-center gap-1.5">
                <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ backgroundColor: SERIES_COLORS[index % SERIES_COLORS.length] }} />
                <span className="max-w-[150px] truncate">{subject.subjectTitle}</span>
              </span>
            ))}
            {showOverallScore && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-[2px] bg-[#E05252]" /> Average score
              </span>
            )}
            {hasScoreMetrics && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 border-t border-dashed border-[#A1A1AA]" /> Target {SCORE_TARGET}%
              </span>
            )}
          </div>

          <div className="min-h-[230px] w-full flex-1 pt-1 sm:min-h-[270px]" key={selectedTimeframe}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 10, right: hasStudyTime ? 4 : 12, left: hasScoreData ? -16 : 6, bottom: 0 }}>
                <defs>
                  <linearGradient id="studyTimeAreaGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#55C98A" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="#55C98A" stopOpacity={0.015} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.055)" vertical={false} />
                <XAxis
                  dataKey="label"
                  stroke="transparent"
                  tick={{ fill: "#A1A1AA", fontSize: 11, fontFamily: "DM Sans, sans-serif" }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={8}
                />
                {hasScoreMetrics && (
                  <YAxis
                    yAxisId="score"
                    domain={[0, 100]}
                    ticks={[0, 20, 40, 60, 80, 100]}
                    tickFormatter={(value: number) => `${value}%`}
                    tick={{ fill: "#71717A", fontSize: 10, fontFamily: "DM Sans, sans-serif" }}
                    tickLine={false}
                    axisLine={false}
                    width={38}
                  />
                )}
                {hasStudyTime && (
                  <YAxis
                    yAxisId="study"
                    orientation="right"
                    domain={[0, maxStudyHours]}
                    tickFormatter={(value: number) => formatStudyDuration(value * 3600)}
                    tick={{ fill: "#71717A", fontSize: 10, fontFamily: "DM Sans, sans-serif" }}
                    tickLine={false}
                    axisLine={false}
                    width={48}
                  />
                )}
                <Tooltip
                  content={<ProgressTooltip subjects={subjectProgress} scoredSubjectIds={scoredSubjectIds} showOverallScore={showOverallScore} />}
                  cursor={{ stroke: "rgba(255,255,255,0.18)", strokeDasharray: "3 3" }}
                />
                {hasStudyTime && (
                  <Area
                    yAxisId="study"
                    type="monotone"
                    dataKey="studyHours"
                    name="Study time"
                    stroke="#55C98A"
                    strokeWidth={2}
                    fill="url(#studyTimeAreaGradient)"
                    isAnimationActive
                    animationDuration={650}
                    animationEasing="ease-out"
                    activeDot={{ r: 4, fill: "#121212", stroke: "#55C98A", strokeWidth: 2 }}
                  />
                )}
                {hasScoreMetrics && (
                  <ReferenceLine yAxisId="score" y={SCORE_TARGET} stroke="#8E8E9E" strokeDasharray="5 5" strokeOpacity={0.75} />
                )}
                {scoredSubjects.map((subject, index) => (
                  <Line
                    key={subject.subjectId}
                    yAxisId="score"
                    type="monotone"
                    dataKey={(point: ProgressDataPoint) => point.subjectScores?.[subject.subjectId] ?? null}
                    name={subject.subjectTitle}
                    stroke={SERIES_COLORS[index % SERIES_COLORS.length]}
                    strokeWidth={2.2}
                    connectNulls={false}
                    dot={{ r: 3.5, fill: SERIES_COLORS[index % SERIES_COLORS.length], stroke: "#1c1c1c", strokeWidth: 1.5 }}
                    activeDot={{ r: 5, fill: "#1c1c1c", stroke: SERIES_COLORS[index % SERIES_COLORS.length], strokeWidth: 2 }}
                    isAnimationActive
                    animationDuration={650}
                    animationEasing="ease-out"
                  />
                ))}
                {showOverallScore && (
                  <Line
                    yAxisId="score"
                    type="monotone"
                    dataKey="quizScore"
                    name="Average score"
                    stroke="#E05252"
                    strokeWidth={2.2}
                    connectNulls={false}
                    dot={{ r: 3.5, fill: "#E05252", stroke: "#1c1c1c", strokeWidth: 1.5 }}
                    activeDot={{ r: 5, fill: "#1c1c1c", stroke: "#E05252", strokeWidth: 2 }}
                    isAnimationActive
                    animationDuration={650}
                    animationEasing="ease-out"
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <div className="flex items-center gap-1.5 text-[10px] text-[#71717A]">
            <Award className="h-3 w-3" aria-hidden="true" />
            Subject lines use completed assessment scores; study time uses tracked active sessions.
          </div>
        </>
      )}
    </section>
  );
}

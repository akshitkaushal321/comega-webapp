"use client";

import {
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from "framer-motion";
import { useInView } from "@/hooks/useInView";
import { useCountUp } from "@/hooks/useCountUp";
import { useSpotlight } from "@/hooks/useSpotlight";
import { EASE, VIEW_ONCE } from "@/lib/motion";

const MINI_BARS = [30, 55, 40, 85, 60, 100, 45];
const MINI_BAR_COLOR = "var(--ck-accent-blue, #579bff)";
const PROGRESS = [
  { label: "Biology", value: 76, color: "var(--ck-red)" },
  { label: "Psychology", value: 52, color: "var(--ck-green)" },
  { label: "Statistics", value: 42, color: "var(--ck-amber)" },
];

function Stat({ label, target, format, start, hint }: {
  label: string;
  target: number;
  format: (n: number) => string;
  start: boolean;
  hint: string;
}) {
  const value = useCountUp(target, start, format);
  return (
    <div className="ck-stat">
      <small>{label}</small>
      <b>{value}</b>
      <em>{hint}</em>
    </div>
  );
}

export function DashboardMockup() {
  const { ref: stageRef, inView } = useInView<HTMLDivElement>("-60px");
  const reduced = useReducedMotion();
  const spotlight = useSpotlight<HTMLDivElement>();

  const { scrollYProgress } = useScroll({
    target: stageRef,
    offset: ["start end", "center center"],
  });
  const hoverMV = useMotionValue(0);
  const flatten = useTransform([scrollYProgress, hoverMV], ([s, h]: number[]) => Math.max(s, h));
  const tilt = useSpring(useTransform(flatten, (v) => -9 * v), { duration: 900, bounce: 0 });
  const scale = useSpring(useTransform(flatten, (v) => 0.97 + 0.03 * v), { duration: 900, bounce: 0 });

  const setHover = (value: boolean) => hoverMV.set(value ? 1 : 0);

  return (
    <div className="ck-stage" ref={stageRef}>
      <motion.div
        className="ck-frame-wrap"
        initial={reduced ? false : { opacity: 0, y: 60, rotateX: 18 }}
        animate={{ opacity: 1, y: 0, rotateX: 9 }}
        transition={{ duration: 1, ease: EASE, delay: 0.5 }}
        onHoverStart={() => setHover(true)}
        onHoverEnd={() => setHover(false)}
        onMouseMove={spotlight.onMouseMove}
        style={reduced ? undefined : { rotateX: tilt, scale }}
      >
        <div className="ck-frame">
          <div className="ck-frame-spot" aria-hidden="true" />
          <div className="ck-app">
            <div className="ck-app-top">
              <span>Comega</span>
              <div className="ck-tabs">
                <b>Dashboard</b><span>Library</span><span>AI Tutor</span>
              </div>
              <span className="ck-avatar">S</span>
            </div>

            <div className="ck-app-body">
              <aside className="ck-side">
                <div className="on">Dashboard</div>
                <div>My subjects</div>
                <div>AI Tutor</div>
                <div>Assessments</div>
                <div className="ck-week">
                  <small>This week</small>
                  <strong>4h 20m studied</strong>
                  <div className="ck-bars" aria-hidden="true">
                    {MINI_BARS.map((height, i) => (
                      <motion.i
                        key={i}
                        style={{ height: `${height}%`, background: MINI_BAR_COLOR }}
                        initial={reduced ? false : { scaleY: 0 }}
                        whileInView={{ scaleY: 1 }}
                        viewport={VIEW_ONCE}
                        transition={{ duration: 0.6, ease: EASE, delay: 0.6 + i * 0.06 }}
                      />
                    ))}
                  </div>
                </div>
              </aside>

              <div className="ck-main">
                <h3>Keep your learning in motion.</h3>
                <p className="sm">Your subjects and next steps, all in one place.</p>

                <div className="ck-stat-grid">
                  <Stat label="Study time" target={260} format={(n) => `${Math.floor(n / 60)}h ${Math.round(n % 60)}m`} start={inView} hint="Across 3 subjects" />
                  <Stat label="Practice score" target={86} format={(n) => `${Math.round(n)}%`} start={inView} hint="Across recent quizzes" />
                  <Stat label="Study materials" target={12} format={(n) => `${Math.round(n)}`} start={inView} hint="Ready in your library" />
                </div>

                <div className="ck-two">
                  <div className="ck-card-sm">
                    <h4>Subject progress</h4>
                    {PROGRESS.map((item, i) => (
                      <div className="ck-prog" key={item.label}>
                        <div><span>{item.label}</span><span>{item.value}%</span></div>
                        <div className="ck-track">
                          <motion.i
                            style={{ width: `${item.value}%`, background: item.color }}
                            initial={reduced ? false : { scaleX: 0 }}
                            whileInView={{ scaleX: 1 }}
                            viewport={VIEW_ONCE}
                            transition={{ duration: 1.6, ease: EASE, delay: 0.7 + i * 0.15 }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="ck-card-sm">
                    <h4>AI tutor</h4>
                    <div style={{ color: "#fff", fontWeight: 500 }}>Why does this matter for cell function?</div>
                    <p style={{ color: "var(--ck-muted)", margin: "8px 0 0" }}>
                      It helps explain how each structure contributes to what the cell needs to do.
                    </p>
                    <div className="ck-ask">Ask about your studies</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

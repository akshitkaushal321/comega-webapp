"use client";

import { useEffect, useRef } from "react";
import "./IntroAnimation.css";

/* Timeline copied exactly from reference/comega-intro.html */
const T = { start: 250, tag: 2100, exit: 3500, end: 4300 };

export interface IntroAnimationProps {
  /** Ref to the button that starts the animation (the clicked origin). */
  originRef: React.RefObject<HTMLElement | null>;
  /** Called at T.exit — navigate to the tutor while the overlay still covers it. */
  onFinish: () => void;
  /** Optional real image URL (data URI or path). Empty = render logoText to canvas. */
  logoSrc?: string;
  /** Wordmark drawn by particles when logoSrc is empty. */
  logoText?: string;
}

type Particle = {
  sx: number; sy: number;
  mx: number; my: number;
  tx: number; ty: number;
  d: number; dur: number;
  s: number;
  vx: number; vy: number;
  col: [number, number, number];
};

export default function IntroAnimation({
  originRef,
  onFinish,
  logoSrc,
  logoText = "Comega",
}: IntroAnimationProps) {
  // The overlay is created imperatively and appended to <body> so it is NOT
  // unmounted when router.push('/tutor') replaces the landing page. That lets
  // the tutor render behind it while the overlay fades — like the reference.
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef(0);
  const particlesRef = useRef<Particle[]>([]);
  const t0Ref = useRef(0);
  const busyRef = useRef(false);
  const navigatedRef = useRef(false);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const onFinishRef = useRef(onFinish);

  useEffect(() => { onFinishRef.current = onFinish; }, [onFinish]);

  useEffect(() => {
    const origin = originRef.current;
    if (!origin) return;

    const overlay = document.createElement("div");
    overlay.className = "cia-overlay";
    overlay.setAttribute("aria-hidden", "true");
    overlay.innerHTML = `
      <div class="cia-glow"></div>
      <canvas class="cia-canvas"></canvas>
      <div class="cia-tag">Heading to your personal AI workspace</div>
      <div class="cia-bar"><i></i></div>
      <button class="cia-skip" type="button">Skip</button>
    `;
    document.body.appendChild(overlay);
    overlayRef.current = overlay;

    const canvas = overlay.querySelector("canvas") as HTMLCanvasElement | null;
    const skip = overlay.querySelector(".cia-skip") as HTMLButtonElement | null;
    const glow = overlay.querySelector(".cia-glow") as HTMLDivElement | null;
    const ctx = canvas?.getContext("2d") ?? null;
    if (!canvas || !skip || !glow || !ctx) {
      overlay.remove();
      overlayRef.current = null;
      return;
    }

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let W = 0;
    let H = 0;
    let dpr = 1;
    let logoImg: HTMLImageElement | null = null;
    if (logoSrc) {
      logoImg = new Image();
      logoImg.src = logoSrc;
    }

    const later = (fn: () => void, ms: number) => {
      timersRef.current.push(setTimeout(fn, ms));
    };
    const clearTimers = () => {
      timersRef.current.forEach(clearTimeout);
      timersRef.current = [];
    };

    const size = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth;
      H = window.innerHeight;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const build = (ox: number, oy: number) => {
      const fs = Math.min(W * 0.2, 170);
      const oh = Math.ceil(fs * 1.6);
      const offscreen = document.createElement("canvas");
      offscreen.width = W;
      offscreen.height = oh;
      const c = offscreen.getContext("2d");
      if (!c) return;
      c.fillStyle = "#fff";

      if (logoImg && logoImg.complete && logoImg.naturalWidth) {
        const h = fs * 1.2;
        const w = h * (logoImg.naturalWidth / logoImg.naturalHeight);
        c.drawImage(logoImg, (W - w) / 2, (oh - h) / 2, w, h);
      } else {
        const family = getComputedStyle(document.body).fontFamily || '"DM Sans", system-ui, sans-serif';
        c.font = `600 ${fs}px ${family}`;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(logoText, W / 2, oh / 2);
      }

      const data = c.getImageData(0, 0, W, oh).data;
      const step = W < 700 ? 3 : 4;
      const top = H / 2 - oh / 2 - fs * 0.15;
      const particles: Particle[] = [];

      for (let y = 0; y < oh; y += step) {
        for (let x = 0; x < W; x += step) {
          if (data[(y * W + x) * 4 + 3] < 128) continue;
          const m = x / W;
          const angle = Math.random() * 6.283;
          const radius = Math.min(W, H) * (0.25 + Math.random() * 0.6);
          const white = Math.random() < 0.14;
          const col: [number, number, number] = white
            ? [255, 255, 255]
            : [
                Math.round(234 + (124 - 234) * m),
                Math.round(88 + (58 - 88) * m),
                Math.round(12 + (237 - 12) * m),
              ];
          particles.push({
            sx: ox + (Math.random() - 0.5) * 30,
            sy: oy + (Math.random() - 0.5) * 30,
            mx: W / 2 + Math.cos(angle) * radius * 1.4,
            my: H / 2 + Math.sin(angle) * radius,
            tx: x,
            ty: y + top,
            d: Math.random() * 600,
            dur: 1000 + Math.random() * 700,
            s: white ? 1.6 : 1.9 + Math.random() * 1.2,
            vx: (Math.random() - 0.5) * 900,
            vy: (Math.random() - 0.5) * 900,
            col,
          });
        }
      }

      particlesRef.current = particles;
      overlay.style.setProperty("--ly", `${top + oh / 2}px`);
      overlay.style.setProperty("--ty", `${top + oh / 2 + fs * 0.62}px`);
    };

    const navigate = () => {
      if (navigatedRef.current) return;
      navigatedRef.current = true;
      // Reference reveals the app with a staggered "rise" as the overlay
      // fades. Flag the body so the tutor shell animates in on arrival.
      if (!reduce) {
        document.body.classList.add("cia-tutor-enter");
        setTimeout(() => document.body.classList.remove("cia-tutor-enter"), 1300);
      }
      onFinishRef.current();
    };

    const finish = () => {
      if (!busyRef.current) return;
      clearTimers();
      cancelAnimationFrame(rafRef.current);
      navigate();
      overlay.classList.remove("lit", "tagged");
      overlay.classList.add("out");
      // Keep the overlay in the DOM while the tutor mounts and the CSS fade
      // plays, then remove it (reference: 850ms after the fade begins).
      setTimeout(() => {
        overlay.remove();
        overlayRef.current = null;
        ctx.clearRect(0, 0, W, H);
        busyRef.current = false;
      }, reduce ? 500 : 850);
    };

    const frame = (now: number) => {
      const t = now - t0Ref.current;
      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = "lighter";

      for (const p of particlesRef.current) {
        const k = Math.min(1, Math.max(0, (t - T.start - p.d) / p.dur));
        if (k === 0) continue;
        const e = 1 - Math.pow(1 - k, 3);
        const u = 1 - e;
        let x = u * u * p.sx + 2 * u * e * p.mx + e * e * p.tx;
        let y = u * u * p.sy + 2 * u * e * p.my + e * e * p.ty;
        let a = Math.min(1, k * 2.2);
        if (k >= 1) {
          x += Math.sin(t / 420 + p.tx * 0.05) * 0.7;
          y += Math.cos(t / 470 + p.ty * 0.05) * 0.7;
        }
        if (t > T.exit) {
          const q = (t - T.exit) / (T.end - T.exit);
          x += p.vx * q * q;
          y += p.vy * q * q;
          a *= Math.max(0, 1 - q * 1.1);
        }
        ctx.fillStyle = `rgba(${p.col[0]},${p.col[1]},${p.col[2]},${a.toFixed(3)})`;
        ctx.fillRect(x, y, p.s, p.s);
      }

      rafRef.current = requestAnimationFrame(frame);
    };

    const start = async (event: MouseEvent) => {
      if (busyRef.current) return;
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      busyRef.current = true;
      navigatedRef.current = false;
      clearTimers();

      const rect = origin.getBoundingClientRect();
      const ox = rect.left + rect.width / 2;
      const oy = rect.top + rect.height / 2;
      overlay.style.setProperty("--x", `${ox}px`);
      overlay.style.setProperty("--y", `${oy}px`);
      overlay.style.visibility = "visible";
      overlay.classList.remove("out", "lit", "tagged", "on");
      ctx.clearRect(0, 0, W, H);
      particlesRef.current = [];

      // Force a style flush so re-adding .on re-runs the clip-path reveal.
      void overlay.offsetWidth;

      // Reduced motion: short crossfade, no particles.
      if (reduce) {
        overlay.classList.add("on");
        later(() => {
          overlay.classList.add("out");
          navigate();
        }, 150);
        later(() => {
          overlay.classList.remove("on");
          overlay.style.visibility = "hidden";
          overlay.remove();
          overlayRef.current = null;
          busyRef.current = false;
        }, 500);
        return;
      }

      size();
      try {
        const family = getComputedStyle(document.body).fontFamily || '"DM Sans", system-ui, sans-serif';
        await document.fonts.load(`600 100px ${family}`);
      } catch {
        // Font loading is best-effort — fall back to system font.
      }
      build(ox, oy);
      overlay.classList.add("on");
      t0Ref.current = performance.now();
      rafRef.current = requestAnimationFrame(frame);

      // Drive every state change with timers (not rAF) so navigation and the
      // fade are reliable even if rAF is throttled in a background tab.
      later(() => glow.classList.add("lit"), 1700);
      later(() => {
        overlay.style.setProperty("--bd", `${(T.exit - T.tag - 200) / 1000}s`);
        overlay.classList.add("tagged");
      }, T.tag);
      later(() => {
        // Reference: reveal the app while the overlay fades out.
        navigate();
        overlay.classList.add("out");
      }, T.exit);
      later(finish, T.end);
    };

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && busyRef.current) finish();
    };
    const handleResize = () => { if (!busyRef.current) size(); };

    origin.addEventListener("click", start);
    skip.addEventListener("click", finish);
    window.addEventListener("keydown", handleKey);
    window.addEventListener("resize", handleResize);

    return () => {
      origin.removeEventListener("click", start);
      skip.removeEventListener("click", finish);
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("resize", handleResize);
      // If navigation is in flight, leave the overlay, timers and rAF alone so
      // it can finish fading over the tutor page. Otherwise clean up fully.
      if (busyRef.current) return;
      clearTimers();
      cancelAnimationFrame(rafRef.current);
      if (overlay.isConnected) overlay.remove();
      if (overlayRef.current === overlay) overlayRef.current = null;
    };
  }, [originRef, logoSrc, logoText]);

  // Overlay is created imperatively; this component renders nothing.
  return null;
}

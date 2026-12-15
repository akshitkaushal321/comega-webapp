"use client";

import { useEffect, useRef } from "react";

interface Star {
  x: number;
  y: number;
  z: number;
  p: number;
}

/**
 * Minimal star sky for the top of the AI Tutor home screen.
 * Adapted from reference/comega-stars.html (canvas starfield with cursor
 * constellations + shooting stars), tuned down: height capped at
 * min(30%, 260px) with a bottom fade mask, ~half the reference star
 * density (max 160), faint constellations, one shooting star every
 * 8–14s. Absolutely positioned (takes no layout space), sized to its
 * container via ResizeObserver, pointer-events none, aria-hidden.
 * Keeps prefers-reduced-motion (draws one static frame) and hidden-tab
 * handling; cleans up RAF, observer and listeners on unmount.
 */
export function StarSky() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const x = c.getContext("2d");
    if (!x) return;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let W = 0;
    let H = 0;
    let S: Star[] = [];
    let mx = 0;
    let my = 0;
    let cx = 0;
    let cy = 0;
    let px = -999;
    let py = -999;
    let last = 0;
    let raf = 0;
    let shoot: { x: number; y: number; life: number } | null = null;
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    let wait = rnd(8000, 14000);
    const star = (): Star => ({ x: rnd(-1, 1), y: rnd(-1, 1), z: rnd(0.15, 1), p: rnd(0, 6.28) });

    function draw(t: number, dt: number) {
      x?.clearRect(0, 0, W, H);
      if (!x) return;
      const near: Array<[number, number]> = [];
      for (const s of S) {
        s.z -= dt * 0.000025; // drift towards the viewer
        if (s.z < 0.15) {
          Object.assign(s, star());
          s.z = 1;
        }
        const k = 0.5 / s.z;
        const depth = 1 - s.z;
        const X = W / 2 + (s.x * W * 0.6 - cx * 60 * depth) * k * 1.6;
        const Y = H / 2 + (s.y * H * 0.6 - cy * 40 * depth) * k * 1.6;
        if (X < 0 || X > W || Y < 0 || Y > H) continue;
        const a = Math.min(1, ((1 - s.z) * 1.5 + 0.22) * 1.25 + 0.08) * (0.85 + 0.15 * Math.sin(t * 0.002 + s.p));
        const r = 0.7 + depth * 2.4;
        // soft pink halo (like the orb rim glow), then a saturated pink core
        x.fillStyle = `rgba(255,46,136,${a * 0.5})`;
        x.beginPath();
        x.arc(X, Y, r * 3, 0, 6.283);
        x.fill();
        x.fillStyle = `rgba(255,140,200,${a})`;
        x.beginPath();
        x.arc(X, Y, r, 0, 6.283);
        x.fill();
        if (depth > 0.8) {
          x.fillStyle = `rgba(255,255,255,${a * 0.9})`;
          x.beginPath();
          x.arc(X, Y, r * 0.45, 0, 6.283);
          x.fill();
        }
        if (Math.hypot(X - px, Y - py) < 120) near.push([X, Y]);
      }
      // constellation: join the stars around the cursor (kept faint)
      x.lineWidth = 1;
      for (let i = 0; i < near.length; i++) {
        for (let j = i + 1; j < near.length; j++) {
          const d = Math.hypot(near[i][0] - near[j][0], near[i][1] - near[j][1]);
          if (d > 90) continue;
          x.strokeStyle = `rgba(255,46,136,${(1 - d / 90) * 0.3})`;
          x.beginPath();
          x.moveTo(near[i][0], near[i][1]);
          x.lineTo(near[j][0], near[j][1]);
          x.stroke();
        }
      }
      // shooting star now and then (every 8–14s)
      if (!shoot && (wait -= dt) < 0) shoot = { x: rnd(0.1, 0.7) * W, y: rnd(0, 0.35) * H, life: 0 };
      if (shoot) {
        shoot.life += dt / 900;
        const X = shoot.x + shoot.life * 320;
        const Y = shoot.y + shoot.life * 130;
        const g = x.createLinearGradient(X - 110, Y - 45, X, Y);
        g.addColorStop(0, "rgba(255,46,136,0)");
        g.addColorStop(1, `rgba(255,180,215,${Math.max(0, Math.sin(Math.min(1, shoot.life) * 3.14))})`);
        x.strokeStyle = g;
        x.lineWidth = 2;
        x.beginPath();
        x.moveTo(X - 110, Y - 45);
        x.lineTo(X, Y);
        x.stroke();
        if (shoot.life >= 1) {
          shoot = null;
          wait = rnd(8000, 14000);
        }
      }
    }

    function frame(t: number) {
      const dt = Math.min(t - (last || t), 50);
      last = t;
      cx += (mx - cx) * 0.05;
      cy += (my - cy) * 0.05;
      draw(t, dt);
      raf = requestAnimationFrame(frame);
    }

    function sync() {
      cancelAnimationFrame(raf);
      last = 0;
      if (still.matches) {
        shoot = null;
        draw(0, 0);
      } else if (!document.hidden) {
        raf = requestAnimationFrame(frame);
      }
    }

    const resizeObserver = new ResizeObserver(() => {
      const d = Math.min(window.devicePixelRatio || 1, 2);
      W = c.clientWidth;
      H = c.clientHeight;
      if (!W || !H) return;
      c.width = W * d;
      c.height = H * d;
      x.setTransform(d, 0, 0, d, 0, 0);
      // ~half the reference density, capped at 160 stars
      S = Array.from({ length: Math.min(160, Math.round((W * H) / 3200)) }, star);
      sync();
    });
    resizeObserver.observe(c);

    const onPointerMove = (e: PointerEvent) => {
      if (still.matches) return;
      const b = c.getBoundingClientRect();
      if (!b.width || !b.height) return;
      px = e.clientX - b.left;
      py = e.clientY - b.top;
      mx = ((e.clientX - b.left) / b.width) * 2 - 1;
      my = ((e.clientY - b.top) / b.height) * 2 - 1;
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("visibilitychange", sync);
    still.addEventListener("change", sync);

    return () => {
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("visibilitychange", sync);
      still.removeEventListener("change", sync);
    };
  }, []);

  return (
    <>
      <style>{`
.tutor-star-sky{position:absolute;left:0;right:0;top:0;width:100%;height:min(30%,260px);pointer-events:none;-webkit-mask-image:linear-gradient(#000 60%,transparent);mask-image:linear-gradient(#000 60%,transparent)}
@media (max-height:700px){.tutor-star-sky{height:min(18%,180px)}}
@media (max-height:500px){.tutor-star-sky{height:12%}}
`}</style>
      <canvas ref={canvasRef} className="tutor-star-sky" aria-hidden="true" />
    </>
  );
}

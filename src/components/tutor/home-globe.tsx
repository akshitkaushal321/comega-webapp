"use client";

import { useEffect, useRef, useState } from "react";

/**
 * HomeGlobe — self-contained 3D particle globe using a single 2D canvas.
 * No Three.js or external libraries.
 *
 * Features:
 *   - Fibonacci sphere distribution (520 dots)
 *   - Two orbit rings (170 dots each) at 1.55x and 1.85x radius
 *   - Perspective projection with depth-based size/brightness
 *   - Mouse-reactive rotation & tilt (eased 6% per frame)
 *   - Soft mint radial gradient glow behind the globe
 *   - DevicePixelRatio sharp scaling + window resize handling
 *   - prefers-reduced-motion: stops auto-rotation, redraws only on pointer move
 *   - Full cleanup of listeners + animation loop
 */

interface Point3D {
  x: number;
  y: number;
  z: number;
  screenX: number;
  screenY: number;
  scale: number;
  alpha: number;
}

export function HomeGlobe() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const targetRef = useRef({ x: 0, y: 0 });
  const angleRef = useRef({ x: 0, y: 0 });
  const reducedRef = useRef(false);
  const pointsRef = useRef<Point3D[]>([]);
  const ringPointsRef = useRef<Point3D[][]>([[], []]);

  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !mounted) return;

    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedRef.current = media.matches;

    const canvasEl = canvas!;
    const ctxEl = ctx!;

    // ── Fibonacci sphere: 520 evenly distributed dots ──
    const globeDotCount = 520;
    const globePoints: Point3D[] = [];
    const phi = Math.PI * (3 - Math.sqrt(5)); // golden angle ≈ 2.399963
    for (let i = 0; i < globeDotCount; i++) {
      const y = 1 - (i / (globeDotCount - 1)) * 2; // -1 to 1
      const radius = Math.sqrt(1 - y * y);
      const theta = phi * i;
      globePoints.push({
        x: Math.cos(theta) * radius,
        y,
        z: Math.sin(theta) * radius,
        screenX: 0,
        screenY: 0,
        scale: 1,
        alpha: 1,
      });
    }

    // ── Two rings: 170 dots each at 1.55x & 1.85x radius ──
    const ringDotCount = 170;
    const ringRadii = [1.55, 1.85];
    const ringTilt = [0.35, -0.55]; // different tilt angles
    const ringPoints: Point3D[][] = [[], []];

    for (let r = 0; r < 2; r++) {
      for (let i = 0; i < ringDotCount; i++) {
        const t = (i / ringDotCount) * Math.PI * 2;
        const cosT = Math.cos(t);
        const sinT = Math.sin(t);
        // Apply tilt rotation around X axis
        const tiltedY = Math.cos(ringTilt[r]) * sinT;
        const tiltedZ = Math.sin(ringTilt[r]) * sinT;
        ringPoints[r].push({
          x: cosT * ringRadii[r],
          y: tiltedY * ringRadii[r],
          z: tiltedZ * ringRadii[r],
          screenX: 0,
          screenY: 0,
          scale: 1,
          alpha: 1,
        });
      }
    }

    pointsRef.current = globePoints;
    ringPointsRef.current = ringPoints;

    // ── Resize handler ──
    function resize() {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvasEl.parentElement!.getBoundingClientRect();
      const width = rect.width;
      const height = rect.height;
      canvasEl.width = width * dpr;
      canvasEl.height = height * dpr;
      canvasEl.style.width = `${width}px`;
      canvasEl.style.height = `${height}px`;
      ctxEl.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    window.addEventListener("resize", resize);
    resize();

    // ── Pointer tracking ──
    function onPointerMove(e: MouseEvent) {
      const rect = canvasEl.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      // Normalize: -1 to 1, inverted Y
      pointerRef.current.x = (e.clientX - cx) / (rect.width / 2);
      pointerRef.current.y = -(e.clientY - cy) / (rect.height / 2);
    }

    window.addEventListener("pointermove", onPointerMove);

    // ── Animation loop ──
    const GLOBE_RADIUS_FRAC = 0.31; // radius ~31% of canvas height
    let lastTime = 0;

    function project(point: Point3D, angleX: number, angleY: number, cx: number, cy: number, radius: number, zOffset = 0): void {
      // Rotate around Y axis
      const cosY = Math.cos(angleY);
      const sinY = Math.sin(angleY);
      const x1 = point.x * cosY - point.z * sinY;
      const z1 = point.x * sinY + point.z * cosY;
      const y1 = point.y;

      // Rotate around X axis
      const cosX = Math.cos(angleX);
      const sinX = Math.sin(angleX);
      const y2 = y1 * cosX - z1 * sinX;
      const z2 = y1 * sinX + z1 * cosX + zOffset;

      // Perspective projection
      const focalLength = radius * 2.2;
      const factor = focalLength / (focalLength + z2);

      point.screenX = cx + x1 * factor * radius;
      point.screenY = cy + y2 * factor * radius;
      // Depth-based scale & alpha: front = larger & brighter, back = smaller & fainter
      const depth = (z2 + 2) / 4; // 0 to 1
      point.scale = 0.5 + depth * 1.5;
      point.alpha = 0.35 + depth * 0.65;
    }

    function draw() {
      const rect = canvasEl.parentElement!.getBoundingClientRect();
      const width = rect.width;
      const height = rect.height;
      const cx = width / 2;
      const cy = height / 2;
      const radius = height * GLOBE_RADIUS_FRAC;

      // Clear
      ctxEl.clearRect(0, 0, width, height);

      // ── Soft mint radial gradient glow behind globe ──
      const glow = ctxEl.createRadialGradient(cx, cy, 0, cx, cy, radius * 1.6);
      glow.addColorStop(0, "rgba(99, 242, 168, 0.20)");
      glow.addColorStop(0.45, "rgba(99, 242, 168, 0.06)");
      glow.addColorStop(1, "rgba(99, 242, 168, 0)");
      ctxEl.fillStyle = glow;
      ctxEl.fillRect(0, 0, width, height);

      // ── Ease pointer target ──
      targetRef.current.x += (pointerRef.current.x - targetRef.current.x) * 0.06;
      targetRef.current.y += (pointerRef.current.y - targetRef.current.y) * 0.06;

      // ── Auto rotation (slowed under reduced motion) ──
      const now = performance.now();
      const dt = lastTime ? (now - lastTime) / 16 : 0;
      lastTime = now;
      const autoSpeed = reducedRef.current ? 0 : 0.0012 * dt;

      angleRef.current.x += autoSpeed * 0.6;
      angleRef.current.y += autoSpeed;

      // Apply pointer tilt (max ~0.55 rad)
      const tiltX = targetRef.current.y * 0.55;
      const tiltY = targetRef.current.x * 0.55;

      const ax = angleRef.current.x + tiltX;
      const ay = angleRef.current.y + tiltY;

      // ── Shift globe slightly toward pointer ──
      const shiftX = targetRef.current.x * 24;
      const shiftY = targetRef.current.y * 10;

      // ── Draw rings first (back layer) ──
      for (let r = 0; r < 2; r++) {
        ctxEl.fillStyle = "rgb(225, 245, 235)";
        for (const p of ringPointsRef.current[r]) {
          project(p, ax, ay, cx + shiftX, cy + shiftY, radius * ringRadii[r]);
          if (p.z < -0.05) continue; // cull back-face dots slightly for rings
          const s = p.scale * 0.8;
          const a = p.alpha * 0.85;
          ctxEl.globalAlpha = a;
          ctxEl.beginPath();
          ctxEl.arc(p.screenX, p.screenY, s * 1.4, 0, Math.PI * 2);
          ctxEl.fill();
        }
      }

      // ── Draw globe dots ──
      ctxEl.fillStyle = "rgb(99, 242, 168)";
      for (const p of pointsRef.current) {
        project(p, ax, ay, cx + shiftX, cy + shiftY, radius);
        const s = p.scale * 1.6;
        const a = p.alpha;
        ctxEl.globalAlpha = a;
        ctxEl.beginPath();
        ctxEl.arc(p.screenX, p.screenY, s, 0, Math.PI * 2);
        ctxEl.fill();
      }
      ctxEl.globalAlpha = 1;

      rafRef.current = requestAnimationFrame(draw);
    }

    rafRef.current = requestAnimationFrame(draw);

    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [mounted]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        width: "100%",
        height: "clamp(170px, 30vh, 270px)",
        marginBottom: "8px",
        pointerEvents: "none",
        display: "block",
        background: "transparent",
      }}
    />
  );
}

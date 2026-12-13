"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

const FEATURES: Array<[string, string, string]> = [
  ["AI Tutor", "#46a6ff", "Ask any doubt and get it explained step by step."],
  ["Flashcards", "#ffb31a", "Revise quickly with cards."],
  ["Planner", "#2fd39a", "Plan your study days and exams."],
  ["Library", "#9b8cff", "Keep your study material in one place."],
  ["Assessments", "#ff6fae", "Test yourself and see where you stand."],
];
const INFO_DEFAULT = "Hover a feature to explore your study universe.";

interface Moon {
  mesh: THREE.Mesh;
  el: HTMLDivElement;
  r: number;
  a: number;
}

/**
 * Desktop-only Three.js scene ported from reference/comega-login-new.html:
 * hexagon-tile planet with a glowing wave, orbit rings + feature chips,
 * star field, mouse parallax, chip-hover pause, and a speed boost while
 * typing the email (via `boostSignal`). Fluid container sizing (no fixed
 * 1440x900 stage), reduced-motion static frame, WebGL-unavailable
 * gradient fallback, full dispose on unmount. Loads only at >=1024px.
 */
export function PlanetScene({ boostSignal = 0 }: { boostSignal?: number }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const infoRef = useRef<HTMLDivElement | null>(null);
  const boostRef = useRef(0);

  useEffect(() => {
    if (boostSignal > 0) boostRef.current = 1;
  }, [boostSignal]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const mq = window.matchMedia("(min-width: 1024px)");
    let dispose: (() => void) | null = null;

    const start = (): (() => void) | null => {
      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      } catch {
        return null; // graceful fallback: the CSS gradient behind stays visible
      }
      const canvas = renderer.domElement;
      canvas.style.position = "absolute";
      canvas.style.left = "0";
      canvas.style.top = "0";
      canvas.style.pointerEvents = "none";
      host.appendChild(canvas);

      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      const scene = new THREE.Scene();
      const cam = new THREE.PerspectiveCamera(45, 1.6, 0.1, 100);
      cam.position.z = 10;
      scene.add(new THREE.AmbientLight(0xffffff, 0.4));
      const sun = new THREE.DirectionalLight(0xffffff, 0.85);
      sun.position.set(-4, 5, 6);
      scene.add(sun);
      // PointLight intensity is physical (candela) in modern three.js; 26 at
      // decay 2 approximates the reference r128 legacy intensity of 1.6.
      const glow = new THREE.PointLight(0xff2d87, 26, 20);
      glow.position.set(3, -2, 3);
      scene.add(glow);

      const mat = (c: number, e = 0) =>
        new THREE.MeshStandardMaterial({ color: c, emissive: e, flatShading: true, roughness: 0.45, metalness: 0.2 });

      const world = new THREE.Group();
      world.rotation.set(0.34, 0, -0.2);
      scene.add(world);

      // planet made of hexagon tiles
      const planet = new THREE.Group();
      world.add(planet);
      planet.add(new THREE.Mesh(new THREE.SphereGeometry(1.38, 32, 24), mat(0x1d0a15, 0x22030f)));
      const hex = new THREE.CylinderGeometry(0.155, 0.13, 0.09, 6);
      hex.rotateX(Math.PI / 2);
      const grey = mat(0xb4afb2);
      const pink = mat(0xb51d63, 0x2a0416);
      const tiles: Array<{ m: THREE.Mesh; d: THREE.Vector3 }> = [];
      const N_TILES = 230;
      for (let i = 0; i < N_TILES; i++) {
        const y = 1 - 2 * ((i + 0.5) / N_TILES);
        const q = Math.sqrt(Math.max(0, 1 - y * y));
        const a = i * 2.39996;
        const d = new THREE.Vector3(Math.cos(a) * q, y, Math.sin(a) * q);
        const m = new THREE.Mesh(hex, Math.sin(d.x * 3.1) + Math.cos(d.y * 4.3 + d.z * 2) > 0.45 ? grey : pink);
        m.position.copy(d).multiplyScalar(1.5);
        m.lookAt(d.clone().multiplyScalar(3));
        planet.add(m);
        tiles.push({ m, d });
      }

      const infoEl = infoRef.current;
      let hover = false;
      const chipCleanups: Array<() => void> = [];
      const moons: Moon[] = FEATURES.map(([name, c, text], i) => {
        const r = 2.2 + i * 0.23;
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(r, 0.005, 6, 180),
          new THREE.MeshBasicMaterial({ color: 0xff6fae, transparent: true, opacity: 0.17 })
        );
        ring.rotation.x = Math.PI / 2;
        world.add(ring);
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.11, 6), i % 3 === 2 ? pink : grey);
        world.add(m);
        const el = document.createElement("div");
        el.className = "planet-chip";
        el.style.setProperty("--c", c);
        el.textContent = name;
        host.appendChild(el);
        const onEnter = () => {
          hover = true;
          if (infoEl) infoEl.textContent = text;
        };
        const onLeave = () => {
          hover = false;
          if (infoEl) infoEl.textContent = INFO_DEFAULT;
        };
        el.addEventListener("pointerenter", onEnter);
        el.addEventListener("pointerleave", onLeave);
        chipCleanups.push(() => {
          el.removeEventListener("pointerenter", onEnter);
          el.removeEventListener("pointerleave", onLeave);
          el.remove();
        });
        return { mesh: m, el, r, a: i * 1.26 };
      });

      const pts: number[] = [];
      for (let i = 0; i < 1200; i++) pts.push((Math.random() - 0.5) * 34, (Math.random() - 0.5) * 22, -Math.random() * 14 - 2);
      const sg = new THREE.BufferGeometry();
      sg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      const stars = new THREE.Points(
        sg,
        new THREE.PointsMaterial({ color: 0xffc4dd, size: 0.035, transparent: true, opacity: 0.7 })
      );
      scene.add(stars);

      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const v = new THREE.Vector3();
      let W = 0;
      let H = 0;
      let mx = 0;
      let my = 0;
      let t = 0;
      let w = 0;
      let raf = 0;
      let lost = false;

      const onContextLost = (e: Event) => {
        e.preventDefault();
        lost = true;
        cancelAnimationFrame(raf);
      };
      canvas.addEventListener("webglcontextlost", onContextLost);

      const updateChips = () => {
        for (const o of moons) {
          o.mesh.getWorldPosition(v);
          const back = v.z < -0.8;
          v.project(cam);
          o.el.style.opacity = back ? "0.35" : "1";
          o.el.style.transform = `translate(${((v.x + 1) / 2) * W + 14}px, ${((1 - v.y) / 2) * H - 36}px)`;
        }
      };

      const renderOnce = () => {
        if (lost) return;
        renderer.render(scene, cam);
        updateChips();
      };

      function frame(now: number) {
        if (lost) return;
        const boost = boostRef.current;
        const s = still || hover ? 0 : 1;
        t += 0.004 * s * (1 + boost * 4);
        w += still ? 0 : 0.05;
        boostRef.current *= 0.96;
        planet.rotation.y = t * 0.7;
        stars.rotation.z = t * 0.03;
        for (const tile of tiles) {
          tile.m.position.copy(tile.d).multiplyScalar(
            1.5 + (still ? 0 : Math.max(0, Math.sin(tile.d.y * 5 - w)) ** 6 * (0.05 + boost * 0.25))
          );
        }
        cam.position.x += (mx * 1.4 - cam.position.x) * 0.05;
        cam.position.y += (-my - cam.position.y) * 0.05;
        cam.lookAt(0, 0, 0);
        for (const o of moons) {
          const a = o.a + t * (2.4 / o.r);
          o.mesh.position.set(Math.cos(a) * o.r, 0, Math.sin(a) * o.r);
          o.mesh.rotation.set(1.3, a, t);
        }
        renderOnce();
        raf = requestAnimationFrame(frame);
      }

      const onPointerMove = (e: PointerEvent) => {
        mx = e.clientX / window.innerWidth - 0.5;
        my = e.clientY / window.innerHeight - 0.5;
      };
      window.addEventListener("pointermove", onPointerMove, { passive: true });

      const resizeObserver = new ResizeObserver(() => {
        if (lost) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        W = host.clientWidth;
        H = host.clientHeight;
        if (!W || !H) return;
        renderer.setPixelRatio(dpr);
        renderer.setSize(W, H);
        cam.aspect = W / H;
        cam.updateProjectionMatrix();
        // Keep the reference framing (planet left of centre) at any size.
        cam.setViewOffset(W, H, W / 6, H * 0.022, W, H);
        renderOnce();
      });
      resizeObserver.observe(host);

      let intersectionObserver: IntersectionObserver | null = null;
      if (!still) {
        intersectionObserver = new IntersectionObserver(([en]) => {
          cancelAnimationFrame(raf);
          if (en?.isIntersecting && !lost) raf = requestAnimationFrame(frame);
        });
        intersectionObserver.observe(host);
      }

      return () => {
        cancelAnimationFrame(raf);
        resizeObserver.disconnect();
        intersectionObserver?.disconnect();
        window.removeEventListener("pointermove", onPointerMove);
        canvas.removeEventListener("webglcontextlost", onContextLost);
        chipCleanups.forEach((fn) => fn());
        scene.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.dispose();
          const material = (mesh as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
          if (Array.isArray(material)) material.forEach((m) => m.dispose());
          else material?.dispose();
        });
        renderer.dispose();
        renderer.forceContextLoss();
        canvas.remove();
      };
    };

    const maybeStart = () => {
      if (mq.matches && !dispose) dispose = start();
    };
    const onMqChange = (e: MediaQueryListEvent) => {
      if (e.matches) maybeStart();
      else {
        dispose?.();
        dispose = null;
      }
    };
    maybeStart();
    mq.addEventListener("change", onMqChange);

    return () => {
      mq.removeEventListener("change", onMqChange);
      dispose?.();
      dispose = null;
    };
  }, []);

  return (
    <div ref={hostRef} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <style>{`
.planet-chip{position:absolute;left:0;top:0;padding:9px 15px;border-radius:99px;background:rgba(23,19,27,.85);border:1px solid rgba(255,255,255,.13);color:#f2eff3;font-size:13px;font-weight:500;line-height:1;white-space:nowrap;cursor:default;pointer-events:auto;will-change:transform}
.planet-chip::before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--c);box-shadow:0 0 10px var(--c);margin-right:8px;vertical-align:1px}
`}</style>
      <div
        ref={infoRef}
        className="pointer-events-none absolute bottom-9 left-[66px] z-10 text-[15px] leading-snug text-[#9b939f]"
      >
        {INFO_DEFAULT}
      </div>
    </div>
  );
}

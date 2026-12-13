"use client";

import { useEffect, useRef } from "react";

/**
 * Interactive 3D particle background for the landing hero, ported from
 * reference/comega-herp-3d.html (shaders/effects reused as-is, fragment
 * alpha lowered 0.7 -> 0.45 so the headline stays readable). Particles
 * morph knot -> "comega" -> atom -> helix; mouse/finger pushes them,
 * horizontal swipe rotates, tap/click sends a shockwave + next shape.
 * Canvas sits behind hero content (z-index -1), takes no layout space,
 * pointer-events none. Keeps the reference's reduced-motion static
 * frame, offscreen pause (IntersectionObserver) and no-WebGL fallback,
 * and cleans up completely on unmount.
 */
export function HeroTogetherCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    let cancelled = false;
    let cleanup: (() => void) | null = null;

    (async () => {
      // Make sure DM Sans has loaded before the "comega" word shape samples glyphs.
      try {
        await Promise.race([
          document.fonts.load('800 160px "DM Sans"'),
          new Promise((resolve) => setTimeout(resolve, 2000)),
        ]);
      } catch {
        /* fall back to system sans, exactly like the reference */
      }
      if (cancelled) return;
      cleanup = initTogetherCanvas(c);
    })();

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: -1,
      }}
    />
  );
}

type Vec3 = [number, number, number];

function initTogetherCanvas(c: HTMLCanvasElement): (() => void) | null {
  const host = c.parentElement;
  const glOrNull = c.getContext("webgl", { antialias: false }) as WebGLRenderingContext | null;
  if (!glOrNull || !host) return null;
  const gl: WebGLRenderingContext = glOrNull;

  let lost = false;
  const onContextLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    cancelAnimationFrame(raf);
  };
  c.addEventListener("webglcontextlost", onContextLost);

  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const N = window.innerWidth < 600 ? 5000 : 14000;
  const rnd = () => Math.random() * 2 - 1;
  const TAU = Math.PI * 2;

  const make = (f: (i: number, u: number) => Vec3): Float32Array => {
    const a = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) a.set(f(i, i / N), i * 3);
    return a;
  };

  const word = (): Float32Array => {
    const o = document.createElement("canvas");
    o.width = 640;
    o.height = 180;
    const g = o.getContext("2d");
    if (!g) return make(() => [rnd(), rnd(), rnd()]);
    g.font = '800 160px "DM Sans",system-ui,sans-serif';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("comega", 320, 90, 620);
    const d = g.getImageData(0, 0, 640, 180).data;
    const pts: Array<[number, number]> = [];
    for (let y = 0; y < 180; y += 2) {
      for (let x = 0; x < 640; x += 2) {
        if (d[(y * 640 + x) * 4 + 3] > 128) pts.push([x, y]);
      }
    }
    return make(() => {
      const [x, y] = pts[Math.floor(Math.random() * pts.length)] ?? [320, 90];
      return [(x - 320) / 310 + rnd() * 0.004, (90 - y) / 310 + rnd() * 0.004, rnd() * 0.06];
    });
  };

  const shapes: Array<() => Float32Array> = [
    () =>
      make((i, u) => {
        const t = u * TAU;
        const r = 2 + Math.cos(3 * t);
        const a = Math.random() * TAU;
        const w = Math.sqrt(Math.random()) * 0.13;
        return [r * Math.cos(2 * t) / 3 + Math.cos(a) * w, r * Math.sin(2 * t) / 3 + Math.sin(a) * w, Math.sin(3 * t) / 2.4 + rnd() * w];
      }),
    word,
    () =>
      make((i) => {
        if (i % 5 === 0) {
          const v = [rnd(), rnd(), rnd()];
          const l = Math.hypot(...v) || 1;
          return v.map((q) => (q / l) * 0.22) as Vec3;
        }
        const a = Math.random() * TAU;
        const k = (i % 3) * TAU / 3;
        const X = Math.cos(a);
        const Y = Math.sin(a) * 0.34;
        return [X * Math.cos(k) - Y * Math.sin(k) + rnd() * 0.012, X * Math.sin(k) + Y * Math.cos(k) + rnd() * 0.012, Math.sin(a) * 0.7];
      }),
    () =>
      make((i, u) => {
        const x = u * 2.4 - 1.2;
        const a = x * 5 + (i % 2) * Math.PI;
        const m = i % 7 === 0 ? rnd() : 1;
        return [x + rnd() * 0.012, Math.cos(a) * 0.42 * m, Math.sin(a) * 0.42 * m];
      }),
  ];

  const sh = (type: number, source: string): WebGLShader => {
    const o = gl.createShader(type) as WebGLShader;
    gl.shaderSource(o, source);
    gl.compileShader(o);
    return o;
  };
  const pr = gl.createProgram() as WebGLProgram;
  const vertexShader = sh(gl.VERTEX_SHADER, `
attribute vec3 a,b;attribute float s;
uniform float m,t,R,act,wave,dpr;uniform vec2 res,rot,mouse,tap;varying float al,mixc;
void main(){
  float k=smoothstep(0.,1.,clamp(m*1.6-s*.6,0.,1.));
  vec3 p=mix(a,b,k);
  p+=sin(k*3.1416)*.35*vec3(sin(s*40.),cos(s*70.),sin(s*90.));   // swirl while changing
  p+=.008*vec3(sin(t+s*30.),cos(t*1.3+s*50.),sin(t*.7+s*20.));
  float cy=cos(rot.x),sy=sin(rot.x),cx=cos(rot.y),sx=sin(rot.y);
  p=vec3(p.x*cy+p.z*sy,p.y,p.z*cy-p.x*sy);
  p=vec3(p.x,p.y*cx-p.z*sx,p.y*sx+p.z*cx);
  float d=3.5/(3.5-p.z);vec2 q=p.xy*R*d;
  vec2 v=q-mouse;float f=act*exp(-dot(v,v)/9000.);q+=normalize(v+.001)*f*55.;
  vec2 w=q-tap;float rd=(length(w)-wave*900.)/45.;float ring=exp(-rd*rd)*(1.-wave);q+=normalize(w+.001)*ring*50.;
  gl_Position=vec4(q/(res*.5),0.,1.);
  gl_PointSize=(1.6+s*s*2.6+f*3.+ring*4.)*d*dpr;
  al=clamp(.35+p.z*.45+f+ring,.08,1.);mixc=clamp(s+f+ring,0.,1.);
}`);
  const fragmentShader = sh(gl.FRAGMENT_SHADER, `
precision mediump float;varying float al,mixc;
void main(){
  float d=length(gl_PointCoord-.5)*2.;
  vec3 col=mix(vec3(1.,.18,.48),vec3(1.,.84,.92),mixc*mixc);
  gl_FragColor=vec4(col,smoothstep(1.,0.,d)*al*.45);
}`);
  gl.attachShader(pr, vertexShader);
  gl.attachShader(pr, fragmentShader);
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) {
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    gl.deleteProgram(pr);
    c.removeEventListener("webglcontextlost", onContextLost);
    return null;
  }
  gl.useProgram(pr);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

  const attr = (n: string, size: number, data: Float32Array): WebGLBuffer => {
    const buf = gl.createBuffer() as WebGLBuffer;
    const l = gl.getAttribLocation(pr, n);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(l);
    gl.vertexAttribPointer(l, size, gl.FLOAT, false, 0, 0);
    return buf;
  };

  const seed = new Float32Array(N).map(Math.random);
  const from = make(() => [rnd() * 2.5, rnd() * 1.8, rnd() * 1.5]);
  let to = shapes[0]();
  let idx = 0;
  let m = still ? 1 : 0;
  let held = 0;
  const A = attr("a", 3, from);
  const B = attr("b", 3, to);
  const S = attr("s", 1, seed);

  const u: Record<string, WebGLUniformLocation | null> = {};
  "m t R act wave dpr res rot mouse tap".split(" ").forEach((n) => {
    u[n] = gl.getUniformLocation(pr, n);
  });

  function next() {
    if (lost) return;
    for (let i = 0; i < N; i++) {
      let k = Math.max(0, Math.min(1, m * 1.6 - seed[i] * 0.6));
      k = k * k * (3 - 2 * k);
      for (let j = i * 3; j < i * 3 + 3; j++) from[j] += (to[j] - from[j]) * k;
    }
    idx = (idx + 1) % shapes.length;
    to = shapes[idx]();
    m = still ? 1 : 0;
    held = 0;
    gl.bindBuffer(gl.ARRAY_BUFFER, A);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, from);
    gl.bindBuffer(gl.ARRAY_BUFFER, B);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, to);
  }

  let W = 0;
  let H = 0;
  let mx = -9999;
  let my = -9999;
  let act = 0;
  let aim = 0;
  let drag = 0;
  let vel = 0;
  let pitch = 0;
  let tx = 0;
  let ty = 0;
  let wave = 1;
  let last = 0;
  let raf = 0;
  let lx: number | null = null;
  let time = 0;

  function draw() {
    if (lost) return;
    gl.uniform1f(u.m, m);
    gl.uniform1f(u.t, time);
    gl.uniform1f(u.act, act);
    gl.uniform1f(u.wave, wave);
    gl.uniform2f(u.rot, Math.sin(time * 0.35) * 0.4 + drag, pitch);
    gl.uniform2f(u.mouse, mx, my);
    gl.uniform2f(u.tap, tx, ty);
    gl.drawArrays(gl.POINTS, 0, N);
  }

  function frame(now: number) {
    if (lost) return;
    const dt = Math.min(now - (last || now), 50) / 1000;
    last = now;
    time += dt;
    m = Math.min(1, m + dt / 2);
    if (m === 1 && (held += dt) > 5) next();
    act += (aim - act) * Math.min(1, dt * 7);
    wave = Math.min(1, wave + dt * 1.2);
    drag += vel;
    vel *= Math.pow(0.9, dt * 60);
    drag *= Math.pow(0.99, dt * 60);
    pitch += ((aim ? (-my / H) * 0.7 : 0.15) - pitch) * Math.min(1, dt * 3);
    draw();
    raf = requestAnimationFrame(frame);
  }

  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const b = c.getBoundingClientRect();
    return [e.clientX - b.left - W / 2, H / 2 - (e.clientY - b.top)];
  };
  const move = (e: { clientX: number; clientY: number }) => {
    const [x, y] = at(e);
    mx = x;
    my = y;
    aim = 1;
    if (lx !== null) vel += (e.clientX - lx) * 0.0005;
    lx = e.clientX;
  };
  const end = () => {
    aim = 0;
    lx = null;
  };
  const touch = (e: TouchEvent) => {
    const t = e.touches[0];
    if (t) move(t);
  };
  const onTouchStart = (e: TouchEvent) => {
    lx = null;
    touch(e);
  };
  const onClick = (e: MouseEvent) => {
    if ((e.target as HTMLElement | null)?.closest?.("a,button")) return;
    const [x, y] = at(e);
    tx = x;
    ty = y;
    wave = 0;
    next();
    if (still) draw();
  };

  host.addEventListener("mousemove", move);
  host.addEventListener("mouseleave", end);
  host.addEventListener("touchstart", onTouchStart, { passive: true });
  host.addEventListener("touchmove", touch, { passive: true });
  host.addEventListener("touchend", end);
  host.addEventListener("touchcancel", end);
  host.addEventListener("click", onClick);

  const resizeObserver = new ResizeObserver(() => {
    if (lost) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = c.clientWidth;
    H = c.clientHeight;
    if (!W || !H) return;
    c.width = W * dpr;
    c.height = H * dpr;
    gl.viewport(0, 0, c.width, c.height);
    gl.uniform2f(u.res, W, H);
    gl.uniform1f(u.dpr, dpr);
    gl.uniform1f(u.R, Math.min(W * 0.46, H * 0.48));
    draw();
  });
  resizeObserver.observe(c);

  let intersectionObserver: IntersectionObserver | null = null;
  if (!still) {
    intersectionObserver = new IntersectionObserver(([en]) => {
      cancelAnimationFrame(raf);
      last = 0;
      if (en?.isIntersecting && !lost) raf = requestAnimationFrame(frame);
    });
    intersectionObserver.observe(c);
  }

  return () => {
    cancelAnimationFrame(raf);
    resizeObserver.disconnect();
    intersectionObserver?.disconnect();
    host.removeEventListener("mousemove", move);
    host.removeEventListener("mouseleave", end);
    host.removeEventListener("touchstart", onTouchStart);
    host.removeEventListener("touchmove", touch);
    host.removeEventListener("touchend", end);
    host.removeEventListener("touchcancel", end);
    host.removeEventListener("click", onClick);
    c.removeEventListener("webglcontextlost", onContextLost);
    gl.deleteBuffer(A);
    gl.deleteBuffer(B);
    gl.deleteBuffer(S);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    gl.deleteProgram(pr);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  };
}

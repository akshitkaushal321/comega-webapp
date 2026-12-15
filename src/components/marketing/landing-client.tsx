"use client";

import { useEffect, useRef, useState } from "react";
import Lenis from "lenis";
import { HeroTogetherCanvas } from "@/components/marketing/hero-together-canvas";

const SISM_STAGES: [string, string][] = [
  ["Context", "Reads history, intent and references, so “it” means mitosis."],
  ["Memory", "Brings in what it knows about your long-term learning."],
  ["Language", "Works out the language and what you’re really asking."],
  ["Knowledge", "Retrieves and researches the evidence."],
  ["Architecture", "Plans the structure of the response."],
  ["Personality", "Adapts the voice to you."],
  ["Intelligence", "Generates through the model gateway, then the Validator checks it."],
];

/**
 * Port of reference/comega-landing.html. The markup between the wrapper div
 * below is extracted from the reference file's <body> (CSS lives verbatim in
 * src/app/landing.css); only the logo src and the React-driven SISM flow
 * differ from the reference HTML. Scroll effects mirror the reference script: one
 * rAF loop drives Lenis, the hero window tilt (--r), CPIE ring (--a) and
 * [data-speed] parallax; IntersectionObserver reveals .rv elements; .grid
 * cards tilt on pointermove.
 */
export function LandingClient() {
  const [sismIndex, setSismIndex] = useState(0);
  const [sismPlaying, setSismPlaying] = useState(true);
  const rafRef = useRef<number | null>(null);
  const lenisRef = useRef<Lenis | null>(null);

  // Under reduced motion the reference flow starts paused.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setSismPlaying(false);
    }
  }, []);

  // CTA hrefs are absolute production URLs (matching the reference). On a
  // local dev/preview host, rewrite them to same-origin paths so "Try
  // Comega" tests against localhost instead of jumping to production.
  // Production rendering is unchanged (the effect no-ops there).
  useEffect(() => {
    const host = window.location.hostname;
    if (host !== "localhost" && host !== "127.0.0.1" && host !== "::1") return;
    document
      .querySelectorAll<HTMLAnchorElement>(
        'a[href^="https://comega.online/"], a[href^="https://www.comega.online/"]'
      )
      .forEach((a) => {
        const url = new URL(a.href);
        a.href = `${url.pathname}${url.search}${url.hash}`;
      });
  }, []);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    document.documentElement.classList.add("js");
    // Reference call verbatim. lenis@1.1.14 has no anchors option (untyped
    // and ignored at runtime), so anchor clicks are native jumps exactly as
    // in the reference page.
    // @ts-expect-error -- anchors is not part of lenis 1.1.14's LenisOptions
    const lenis = new Lenis({ lerp: 0.09, anchors: true });
    lenisRef.current = lenis;
    const parallaxEls = Array.from(
      document.querySelectorAll<HTMLElement>("[data-speed]")
    );
    const winEl = document.getElementById("win");
    const ringEl = document.getElementById("ring");

    const loop = (t: number) => {
      lenis.raf(t);
      if (winEl) {
        winEl.style.setProperty(
          "--r",
          `${Math.max(0, 24 - window.scrollY / 18)}deg`
        );
      }
      for (const el of parallaxEls) {
        const parent = el.parentElement;
        if (!parent) continue;
        const r = parent.getBoundingClientRect();
        const v =
          (r.top + r.height / 2 - window.innerHeight / 2) *
          -parseFloat(el.dataset.speed || "0");
        el.style.transform = `translate3d(0,${v}px,0)`;
      }
      if (ringEl) {
        ringEl.style.setProperty("--a", `${window.scrollY / 12}deg`);
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);

    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) entry.target.classList.add("in");
      });
    });
    document.querySelectorAll(".rv").forEach((el) => io.observe(el));

    const cleanups: Array<() => void> = [];
    document.querySelectorAll<HTMLElement>(".grid .card").forEach((card) => {
      const move = (e: PointerEvent) => {
        const r = card.getBoundingClientRect();
        card.style.transform = `perspective(900px) rotateY(${((e.clientX - r.left) / r.width - 0.5) * 7}deg) rotateX(${(0.5 - (e.clientY - r.top) / r.height) * 7}deg)`;
      };
      const leave = () => {
        card.style.transform = "";
      };
      card.addEventListener("pointermove", move);
      card.addEventListener("pointerleave", leave);
      cleanups.push(() => {
        card.removeEventListener("pointermove", move);
        card.removeEventListener("pointerleave", leave);
        card.style.transform = "";
      });
    });

    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      io.disconnect();
      cleanups.forEach((fn) => fn());
      lenis.destroy();
      lenisRef.current = null;
      document.documentElement.classList.remove("js");
    };
  }, []);

  useEffect(() => {
    if (!sismPlaying) return;
    const id = setInterval(() => setSismIndex((i) => (i + 1) % 7), 2200);
    return () => clearInterval(id);
  }, [sismPlaying]);

  return (
    <div id="top" className="landing-page">
<nav aria-label="Main">
<a href="#top">
<img src="/brand/comega-new-lockup.svg" alt="Comega" onError={(e) => { e.currentTarget.outerHTML = "<b>Comega</b>"; }} />
</a>
<div>
<a href="#product">Product</a>
<a href="#how">How it works</a>
<a href="#about">About</a>
<a href="#pricing">Pricing</a>
</div>
<a className="btn" href="https://comega.online/download">Download</a>
</nav>

<section className="hero mid">
<HeroTogetherCanvas />
<div className="orb" data-speed=".35">
</div>
<h1>Learning makes more sense<br />when it comes together.</h1>
<p className="lead">Your subjects, notes, AI tutor and progress, finally talking to each other.</p>
<a className="btn" href="https://comega.online/splash?next=/tutor" target="_blank" rel="noopener noreferrer">Try Comega</a> <a className="btn ghost" href="#product">See how it thinks</a>
<div className="stage">
<div className="win" id="win">
<div className="dots"><span /><span /><span /></div>
<div className="app">
<div className="side">Dashboard<br />My subjects<br />AI Tutor<br />Assessments</div>
<div>
<h3>Keep your learning in motion.</h3>
<div className="stats">
<div className="box">Study time<b>4h 20m</b>3 subjects</div>
<div className="box">Practice score<b>86%</b>Recent quizzes</div>
<div className="box">Materials<b>12</b>In your library</div>
</div>
Biology 76%<div className="bar" style={{ "--w": "76%" } as React.CSSProperties}>
</div>Psychology 52%<div className="bar" style={{ "--w": "52%" } as React.CSSProperties}>
</div>Statistics 42%<div className="bar" style={{ "--w": "42%" } as React.CSSProperties}>
</div>
</div>
<div>
<h3>AI tutor</h3>
<div className="box">Why does this matter for cell function?</div>
<br />
<div className="box" style={{ background: "#ff2e8814" }}>It helps explain how each structure contributes to what the cell needs to do.</div>
</div>
</div>
</div>
<div className="card float" data-speed="-.18" style={{ left: "-30px", top: "45%" }}>Next: review cell structure</div>
<div className="card float" data-speed="-.3" style={{ right: "-30px", top: "20%" }}>Grounded in your notes</div>
</div>
</section>

<section id="product">
<h2 className="rv">Four tools walk in.<br />One brilliant study partner walks out.</h2>
<p className="lead">No more copying context between apps.</p>
<div className="grid">
<div className="card w4">
<h3>A tutor that explains the why</h3>
<p>Ask, poke, argue, retry. It answers from what you’re actually studying.</p>
<div className="box">How does natural selection work?</div>
<div className="box">Let’s connect it to an example from your Biology notes…</div>
</div>
<div className="card w2">
<h3>A library that remembers</h3>
<p>Every file, filed by subject.</p>
<div className="box">Cell structure<br />Lecture notes.pdf</div>
<div className="box">Biology: 8 materials</div>
</div>
<div className="card w2">
<h3>Practice that finds the gap</h3>
<p>Miss it now, not in the exam.</p>
<div className="box">Prokaryote</div>
<div className="box">Eukaryote</div>
<div className="box">Virus</div>
</div>
<div className="card w4">
<h3>Progress you can feel</h3>
<p>Study time, results and subjects in one calm view.</p>
<div className="bar" style={{ "--w": "76%", marginTop: "60px" } as React.CSSProperties}>
</div>
<div className="bar" style={{ "--w": "52%" } as React.CSSProperties}>
</div>
<div className="bar" style={{ "--w": "42%" } as React.CSSProperties}>
</div>
</div>
</div>
</section>

<section id="how">
<h2>Study once.<br />Compound forever.</h2>
<p className="lead">A loop that gets to know you every time you come back.</p>
<div className="steps">
<div className="card" style={{ top: "110px" }}>
<b>1</b>
<h3>Drop in your world</h3>
<p>Create a subject space and add the materials you already use.</p>
</div>
<div className="card" style={{ top: "135px" }}>
<b>2</b>
<h3>Talk it through</h3>
<p>Ask your tutor and make sense of ideas in context.</p>
</div>
<div className="card" style={{ top: "160px" }}>
<b>3</b>
<h3>Test yourself</h3>
<p>See which ideas are solid and which need another look.</p>
</div>
<div className="card" style={{ top: "185px" }}>
<b>4</b>
<h3>Know your next move</h3>
<p>Progress becomes a clear next step, and the loop keeps going.</p>
</div>
</div>
</section>

<section className="mid">
<h2>Meet CPIE, the engine under it all.</h2>
<p className="lead">Core Precised Intelligence Engine connects subjects, tutor, practice and progress, so every answer stays grounded.</p>
<a className="btn ghost" href="#about">The Comega vision</a>
<div className="space">
<div className="ring" id="ring">
<div className="card box node" style={{ left: "50%", top: "0" }}>Subjects<br />
<small>Your materials</small>
</div>
<div className="card box node" style={{ left: "100%", top: "50%" }}>Tutor<br />
<small>Grounded answers</small>
</div>
<div className="card box node" style={{ left: "50%", top: "100%" }}>Practice<br />
<small>Find the gaps</small>
</div>
<div className="card box node" style={{ left: "0", top: "50%" }}>Progress<br />
<small>Your next step</small>
</div>
</div>
<div className="core">CPIE</div>
</div>
</section>

<section id="sism">
<h2>Seven minds.<br />One answer.</h2>
<p className="lead">SISM, our Series of Intelligence Systems, plans, grounds and validates each response. One Orchestrator runs the show and plugs into CPIE.</p>
<p style={{ marginTop: "20px" }}>Try: “Compare mitosis and meiosis, with an example”</p>
<p>
<small>Query in via CPIE, then 1–4 run in parallel, 5–6 run in order, 7 generates, the Validator checks, and the answer returns to CPIE.</small>
</p>
<div className="flow" id="flow">{SISM_STAGES.map((stage, idx) => (<button key={stage[0]} className={idx === sismIndex ? "on" : undefined} onClick={() => { setSismIndex(idx); setSismPlaying(false); }}>{stage[0]}</button>))}</div>
<div className="card" style={{ minHeight: "150px" }}>
<h3 id="st">{SISM_STAGES[sismIndex][0]}</h3>
<p id="sd">{SISM_STAGES[sismIndex][1]}</p>
<pre id="js">{JSON.stringify({ query: "Compare mitosis and meiosis, with an example", origin: "CPIE · Biology space", system: SISM_STAGES[sismIndex][0], stage: sismIndex < 4 ? "parallel" : sismIndex < 6 ? "sequential" : "generate + verify" }, null, 2)}</pre>
</div>
<br />
<button id="pause" style={{ padding: "10px 22px" }} onClick={() => setSismPlaying((playing) => !playing)}>{sismPlaying ? "Pause" : "Play"}</button>
<div className="grid">
<div className="card w2">
<h3>A series, not one giant prompt</h3>
<p>Separate systems with clear contracts, passing typed data. Independent ones run in parallel.</p>
</div>
<div className="card w2">
<h3>Why it exists</h3>
<p>One big prompt guesses. Modular systems can be inspected, improved and validated one at a time.</p>
</div>
<div className="card w2">
<h3>How it works</h3>
<p>The Orchestrator plans, routes and merges typed objects between systems.</p>
</div>
<div className="card">
<h3>The Validator is not another model</h3>
<p>Rule-based checks gate every response.</p>
<div className="row">Schema matches the response plan<b>pass</b>
</div>
<div className="row">Claims map to retrieved evidence<b>pass</b>
</div>
<div className="row">Format and length constraints<b>pass</b>
</div>
<div className="row">Language matches the request<b>pass</b>
</div>
</div>
<div className="card">
<h3>SISM inside CPIE</h3>
<p>CPIE owns the learning context. SISM owns the intelligence pipeline.</p>
<div className="row">Subject materials feed Knowledge and Context<b>in</b>
</div>
<div className="row">Progress signals feed Memory and Personality<b>in</b>
</div>
<div className="row">Validated responses return to the tutor<b>out</b>
</div>
</div>
</div>
</section>

<section id="about" className="mid">
<div className="orb" data-speed=".2">
</div>
<h2 className="rv">Learning should feel like it belongs to you.</h2>
<p className="lead">Comega is a Personal Learning Intelligence System. Students learn better when every place they learn understands the others. Fewer tabs, less noise, a clear next step.</p>
</section>

<section id="pricing" className="mid">
<div className="card rv" style={{ maxWidth: "620px", margin: "auto" }}>
<h2>Pricing is coming soon.</h2>
<p>Plan details will be shared before access opens.</p>
<div className="box">AI tutor connected to your learning</div>
<div className="box">Subject spaces with materials together</div>
<div className="box">Practice and progress in one view</div>
<br />
<a className="btn" href="https://comega.online/splash?next=/tutor" target="_blank" rel="noopener noreferrer">Try Comega</a>
</div>
</section>

<section style={{ maxWidth: "820px" }}>
<h2>Curious? Good.</h2>
<details open>
<summary>What is Comega?</summary>
<p>A Personal Learning Intelligence System: AI tutor, subject library, assessments and progress, built to work together.</p>
</details>
<details>
<summary>How does the tutor know what I’m studying?</summary>
<p>It works from the subjects and materials you add, so answers stay connected to your notes.</p>
</details>
<details>
<summary>Can I use it for different subjects?</summary>
<p>Yes. Each subject gets its own space, and progress comes together in one dashboard.</p>
</details>
<details>
<summary>How much does it cost?</summary>
<p>Plan and pricing details will be shared before access opens.</p>
</details>
<details>
<summary>Is it available now?</summary>
<p>Yes. Sign in from any Try Comega button to use the AI Tutor and your subject library.</p>
</details>
</section>

<section className="mid">
<h2>Your next “ohh, I get it” is one question away.</h2>
<br />
<a className="btn" href="https://comega.online/tutor" target="_blank" rel="noopener noreferrer">Ask your first question</a>
</section>
<footer>
<div className="footer-inner">
<div className="footer-grid">
<div className="footer-brand">
<img src="/brand/comega-new-lockup.svg" alt="Comega" onError={(e) => { e.currentTarget.outerHTML = "<b>Comega</b>"; }} />
<p>Your AI study tutor.</p>
<a className="btn" href="https://comega.online/splash?next=/tutor" target="_blank" rel="noopener noreferrer">Try Comega</a>
</div>
<nav className="footer-col" aria-label="Product">
<h3>Product</h3>
<a href="https://comega.online/tutor" target="_blank" rel="noopener noreferrer">AI Tutor</a>
<a href="https://comega.online/library">Study Library</a>
<a href="https://comega.online/assessment">Skill Assessment</a>
<a href="https://comega.online/planner">Planner</a>
<a href="https://comega.online/flashcards">AI Flashcards</a>
</nav>
<nav className="footer-col" aria-label="Company">
<h3>Company</h3>
<a href="#about">About</a>
</nav>
<nav className="footer-col" aria-label="Legal">
<h3>Legal</h3>
<a href="https://comega.online/privacy">Privacy</a>
<a href="https://comega.online/terms">Terms</a>
</nav>
</div>
<div className="footer-bottom">
<span>© {new Date().getFullYear()} Comega</span>
<span>Comega is AI and can make mistakes.</span>
<button
type="button"
data-instant=""
className="footer-top"
onClick={() => {
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (lenisRef.current) {
lenisRef.current.scrollTo(0, { duration: reduce ? 0 : 1.2 });
} else {
window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
}
}}
>
Back to top
</button>
</div>
</div>
</footer>
    </div>
  );
}

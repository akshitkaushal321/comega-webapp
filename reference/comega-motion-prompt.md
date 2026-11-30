You are a senior front-end engineer working on Comega, a Next.js dark-theme student app (AI Tutor, Study Library, Dashboard, Skill Assessment, AI Flashcards, Settings).

GOAL
Make the existing UI feel like a modern AI SaaS product (Linear / Vercel / Perplexity level of polish) using motion and visual refinement only.

HARD RULES
- Do NOT change layout, component structure, copy, routes or logic.
- Do NOT add new UI components or pages.
- No new dependencies. CSS only; a tiny JS snippet is allowed only where noted.
- Keep the existing dark palette, blue and pink accent.
- Respect prefers-reduced-motion.

STEPS
1. Add `comega-motion.css` to the project and import it LAST in `app/globals.css`:
   `@import "./comega-motion.css";`
2. Add the helper classes below to the existing elements (just className additions):
   - Sidebar links and buttons: nothing to add (handled globally). Make sure the active link has `aria-current="page"`.
   - Every card (quiz cards, library note cards, dashboard stat cards, Strengths/Weaknesses cards): `cm-card`
   - Clickable cards (quiz cards, "Study in Tutor" notes, "Add Subject" dashed box): also `cm-spot`
   - Primary buttons (Add Subject, Create a Subject in Library to Start, Comega AI, Practice Quiz, Send): `cm-glow cm-sheen`
   - Main blocks on each page (header, stat row, progress panel, insights panel, quiz grid): `cm-reveal` with inline `style={{ "--i": 0 }}`, `1`, `2`... in top-to-bottom order
   - Dashboard percentages and numbers (0%, 100%, Study Time): `cm-num`
   - Any progress bar fill: `cm-grow`
   - Score badges ("40% SCORE", "READY") when they appear after a quiz: `cm-pop`
   - AI Tutor gradient glow background: `cm-aurora`
   - AI Tutor input container: `cm-input`
   - Empty state icons (No files yet, No progress data): `cm-float`
   - While data loads (dashboard stats, library, quiz list): show `cm-skeleton` blocks with the same size as the content
   - AI "thinking" state in chat: `<div className="cm-typing"><span/><span/><span/></div>`
3. Optional spotlight effect (tiny JS, add once in a client component):
   ```js
   document.addEventListener("pointermove", (e) => {
     const el = e.target.closest?.(".cm-spot");
     if (!el) return;
     const r = el.getBoundingClientRect();
     el.style.setProperty("--mx", `${e.clientX - r.left}px`);
     el.style.setProperty("--my", `${e.clientY - r.top}px`);
   });
   ```
4. Page transitions: wrap route content in a fade (opacity 0 to 1, 200ms) using the existing layout. No layout shift.
5. Keep animations subtle: 160 to 280ms for interactions, 600ms for the one page-load entrance. Nothing loops except the AI Tutor glow.

OUTPUT
Show only the changed files or diffs. Then list any element where a class could not be applied and why.

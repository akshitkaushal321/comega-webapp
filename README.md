# Comega — Website + Web Application

This repository is the single source of truth for **both** Comega experiences:

| Area | Routes | Description |
| --- | --- | --- |
| **Public website** | `/` | Premium marketing landing page — hero, product, how it works, personalized learning, about, pricing, FAQ, final CTA, footer |
| **Web application** | `/login`, `/tutor`, `/library`, `/dashboard`, `/assessment`, `/flashcards`, `/settings` | The learning app, redesigned from the mobile layout into a responsive desktop web app with a fixed sidebar and top bar |
| **API + auth** | `/api/*`, `/auth/callback`, `/reset-password` | Supabase auth, AI tutor (Groq / Gemini), dashboard aggregation, study sessions, CP&IE events, flashcards, voice |

The mobile app remains distributed separately (APK / QR). A download link can be added to the website footer when the URL is available.

## Tech stack

- Next.js 16 (App Router, Turbopack), React 19, TypeScript
- Tailwind CSS 4 with two coordinated design systems (marketing `src/styles.css`, app `src/app/app-globals.css`)
- Supabase Auth, Postgres, Storage (RLS enabled)
- Groq / Google Gemini for tutor responses

## Project structure

```
src/
  app/
    page.tsx                 # Public landing page
    (workspace)/             # App shell + tutor, library, dashboard, assessment, flashcards, settings
    api/, auth/, login/, reset-password/
    styles.css               # Marketing design system (shared via @/styles.css)
    app-globals.css          # App design system + desktop shell styles
  components/
    navbar.tsx               # Marketing navigation (CTAs link to /login)
    theme-guard.tsx          # Keeps the app dark-only; marketing page can toggle light
    layout/desktop-sidebar.tsx, desktop-topbar.tsx
    ui/                      # shadcn-style marketing components + app-specific controls
  lib/, types/               # App services, AI, Supabase, CP&IE, stores
supabase/migrations/         # Database schema (run in filename order)
public/brand/                # Comega logo / icon assets
```

## Local development

```bash
npm install
npm run dev
```

Open http://localhost:3000. If another dev server already occupies port 3000, Next.js will print the next available port (for example 3002) — use that URL.

### Environment

Create `.env.local` (never commit it). See `.env.example`:

```env
GEMINI_API_KEY=...
GEMINI_MODEL=gemini-2.5-flash
GROQ_API_KEY=...
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
```

## Build & checks

```bash
npm run build
npm run lint
```

## Deploy

Import this repository into Vercel. Build command: `npm run build` (default Next.js output). After deploying, add these to Supabase → Authentication → URL Configuration → Redirect URLs:

- `https://<your-domain>/auth/callback`
- `http://localhost:3000/auth/callback` (local development)

## Database

Run all files in `supabase/migrations/` in the Supabase SQL Editor, in filename order. `20261119_auth_database_hardening.sql` makes existing policies re-runnable, creates the private `study-files` bucket, and adds assessment/flashcard tables.

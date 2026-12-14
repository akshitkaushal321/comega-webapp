import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "./landing.css";
import { LandingClient } from "@/components/marketing/landing-client";

// Title/meta from reference/comega-landing.html. The reference carries the
// description in <meta name="claude:search">; it is used as the description.
const DESCRIPTION =
  "Dark landing page for Comega, a Personal Learning Intelligence System with an AI tutor, subject library, assessments and progress dashboard. Black background with pink accents, a 3D tilting dashboard, orbiting CPIE diagram and smooth parallax scrolling.";

export const metadata: Metadata = {
  title: { absolute: "Comega | Your learning, connected" },
  description: DESCRIPTION,
  openGraph: {
    title: "Comega | Your learning, connected",
    description: DESCRIPTION,
  },
};

export const viewport: Viewport = {
  themeColor: "#050507",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function HomePage() {
  return (
    <>
      {/* DM Sans exactly as loaded by the reference (the root layout's
          next/font copy uses a hashed family name, so the landing CSS's
          "DM Sans" stack needs this named-family stylesheet). */}
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link
        href="https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,700;9..40,800&display=swap"
        rel="stylesheet"
      />
      {/* Mirrors the reference script: <html class="js"> only when motion is
          allowed, set before first paint so .rv reveals start hidden. */}
      <Script id="landing-motion-class" strategy="beforeInteractive">
        {"if(!matchMedia('(prefers-reduced-motion:reduce)').matches)document.documentElement.classList.add('js')"}
      </Script>
      <LandingClient />
    </>
  );
}

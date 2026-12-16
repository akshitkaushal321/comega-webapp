import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "../landing.css";
import "./download.css";
import { DownloadClient } from "@/components/marketing/download-client";

const DESCRIPTION =
  "Download Comega for Windows and Android — your subjects, notes, AI tutor, and progress, connected across devices.";

export const metadata: Metadata = {
  title: { absolute: "Comega | Download" },
  description: DESCRIPTION,
  openGraph: {
    title: "Comega | Download",
    description: DESCRIPTION,
  },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function DownloadPage() {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link
        href="https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,700;9..40,800&display=swap"
        rel="stylesheet"
      />
      <Script id="download-motion-class" strategy="beforeInteractive">
        {"if(!matchMedia('(prefers-reduced-motion:reduce)').matches)document.documentElement.classList.add('js')"}
      </Script>
      <DownloadClient />
    </>
  );
}

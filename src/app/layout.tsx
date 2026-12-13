import type { Metadata } from "next";
import Script from "next/script";
import { DM_Sans } from "next/font/google";
import "@/styles.css";
import "./app-globals.css";
import "@/styles/marketing.css";
import "./comega-motion.css";
import "@/components/tutor/steps-flowchart.css";
import { AuthProvider } from "@/components/auth/auth-provider";
import { ThemeGuard } from "@/components/theme-guard";
import { RouteUI } from "@/components/layout/route-ui";
import { DesktopEntryGate } from "@/components/auth/desktop-entry-gate";

const dmSans = DM_Sans({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Comega | Home",
    template: "Comega | %s",
  },
  description: "A personal learning intelligence system for more connected study.",
  openGraph: {
    title: "Comega | Home",
    description: "A personal learning intelligence system for more connected study.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
  },
  icons: {
    icon: "/brand/comega-new-icon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning className={dmSans.variable}>
      <body className="font-sans antialiased bg-background text-foreground">
        {/* Landing-only motion class, set before first paint on "/" (see landing page). */}
        <Script id="landing-motion-class" strategy="beforeInteractive">
          {"if(location.pathname==='/'&&!matchMedia('(prefers-reduced-motion:reduce)').matches)document.documentElement.classList.add('js')"}
        </Script>
        <ThemeGuard />
        <RouteUI />
        <AuthProvider><DesktopEntryGate>{children}</DesktopEntryGate></AuthProvider>
      </body>
    </html>
  );
}

import type { Metadata } from "next";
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
import { RouteTransition } from "@/components/layout/route-transition";
import { AppContextMenu } from "@/components/app-context-menu";
import { Toaster } from "@/components/ui/sonner";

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
    <html lang="en" className={dmSans.variable} suppressHydrationWarning data-scroll-behavior="smooth">
      <body className="font-sans antialiased bg-background text-foreground">
        <ThemeGuard />
        <RouteUI />
        <AuthProvider><DesktopEntryGate><RouteTransition>{children}</RouteTransition></DesktopEntryGate></AuthProvider>
        <AppContextMenu />
        <Toaster position="bottom-right" theme="dark" closeButton />
      </body>
    </html>
  );
}

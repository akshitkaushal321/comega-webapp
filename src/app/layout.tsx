import type { Metadata } from "next";
import { DM_Sans } from "next/font/google";
import "@/styles.css";
import "./app-globals.css";
import { AuthProvider } from "@/components/auth/auth-provider";
import { ThemeGuard } from "@/components/theme-guard";

const dmSans = DM_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Comega — Learning that comes together",
  description: "A personal learning intelligence system for more connected study.",
  openGraph: {
    title: "Comega — Learning that comes together",
    description: "A personal learning intelligence system for more connected study.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
  },
  icons: {
    icon: "/favicon.ico",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={dmSans.variable}>
      <body className="font-sans antialiased bg-background text-foreground">
        <ThemeGuard />
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}

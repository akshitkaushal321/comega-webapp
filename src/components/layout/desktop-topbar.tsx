"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ExternalLink } from "lucide-react";

const PAGE_TITLES: Record<string, { title: string; subtitle: string }> = {
  "/tutor": { title: "AI Tutor", subtitle: "Ask anything about what you're studying" },
  "/library": { title: "Study Library", subtitle: "Your subjects and materials in one place" },
  "/dashboard": { title: "Dashboard", subtitle: "A clear view of your learning progress" },
  "/assessment": { title: "Skill Assessment", subtitle: "Practice and find your next focus" },
  "/flashcards": { title: "AI Flashcards", subtitle: "Recall practice built from your material" },
  "/settings": { title: "Settings", subtitle: "Your account and learning preferences" },
};

function getPageMeta(pathname: string) {
  if (PAGE_TITLES[pathname]) return PAGE_TITLES[pathname];
  const match = Object.keys(PAGE_TITLES).find(
    (key) => key !== "/dashboard" && pathname.startsWith(key + "/")
  );
  return match ? PAGE_TITLES[match] : PAGE_TITLES["/tutor"];
}

export function DesktopTopbar() {
  const pathname = usePathname();
  const meta = getPageMeta(pathname);

  return (
    <header className="desktop-topbar sticky top-0 z-30 hidden h-16 items-center justify-between border-b border-white/[0.08] bg-[#121212]/85 px-8 backdrop-blur-xl lg:flex">
      <div className="min-w-0">
        <h1 className="truncate text-[15px] font-medium text-[#F4F4F5]">{meta.title}</h1>
        <p className="truncate text-[12px] text-[#71717A]">{meta.subtitle}</p>
      </div>
      <Link
        href="/"
        className="flex items-center gap-2 rounded-[10px] border border-white/[0.08] px-3 py-2 text-[12px] text-[#A1A1AA] transition-colors hover:border-white/[0.16] hover:text-[#E5E5E5]"
      >
        Back to website
        <ExternalLink className="h-3.5 w-3.5" />
      </Link>
    </header>
  );
}

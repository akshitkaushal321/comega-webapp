"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BotMessageSquare,
  ClipboardCheck,
  LayoutDashboard,
  LibraryBig,
  Layers,
  Settings,
  BookOpen,
  LogIn,
  LogOut,
  Sparkles,
} from "lucide-react";
import { ComegaLogo } from "@/components/ui/comega-icons";
import { getStoredSubjects } from "@/lib/subject-store";
import type { Subject } from "@/types";
import { navTransitionTypes } from "@/components/layout/top-nav";
import { useAuth } from "@/components/auth/auth-provider";

interface DesktopSidebarProps {
  onOpenWelcome: () => void;
}

const NAV_ITEMS = [
  { label: "AI Tutor", href: "/tutor", icon: BotMessageSquare },
  { label: "Study Library", href: "/library", icon: LibraryBig },
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Skill Assessment", href: "/assessment", icon: ClipboardCheck },
  { label: "AI Flashcards", href: "/flashcards", icon: Layers },
  { label: "Settings", href: "/settings", icon: Settings },
];

export function DesktopSidebar({ onOpenWelcome }: DesktopSidebarProps) {
  const pathname = usePathname();
  const { user, signOut } = useAuth();
  const [subjects, setSubjects] = useState<Subject[]>(() => getStoredSubjects());

  const displayName =
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email?.split("@")[0] ||
    "Guest";

  useEffect(() => {
    const refresh = () => setSubjects(getStoredSubjects());
    window.addEventListener("comega_subjects_updated", refresh);
    window.addEventListener("comega_data_initialized", refresh);
    return () => {
      window.removeEventListener("comega_subjects_updated", refresh);
      window.removeEventListener("comega_data_initialized", refresh);
    };
  }, []);

  return (
    <aside className="desktop-sidebar hidden lg:flex fixed inset-y-0 left-0 z-40 w-[264px] flex-col border-r border-white/[0.08] bg-[#151515]">
      <div className="flex h-16 shrink-0 items-center border-b border-white/[0.08] px-6">
        <Link href="/tutor" aria-label="Comega home">
          <ComegaLogo height={26} />
        </Link>
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar px-3 py-5">
        <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#71717A]">
          Workspace
        </p>
        <nav className="space-y-1" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              pathname === item.href ||
              (item.href !== "/dashboard" && pathname.startsWith(item.href + "/"));
            return (
              <Link
                key={item.href}
                href={item.href}
                transitionTypes={navTransitionTypes(pathname, item.href)}
                className={`group flex items-center gap-3 rounded-[10px] px-3 py-2.5 text-[13px] font-medium transition-colors ${
                  isActive
                    ? "bg-white/[0.09] text-[#F4F4F5] shadow-sm"
                    : "text-[#A1A1AA] hover:bg-white/[0.05] hover:text-[#E5E5E5]"
                }`}
              >
                <Icon className={`h-4 w-4 ${isActive ? "text-[#E5E5E5]" : "text-[#8E8E9E] group-hover:text-[#D4D4D8]"}`} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="mt-7">
          <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#71717A]">
            Your subjects
          </p>
          <div className="space-y-1">
            {subjects.length === 0 ? (
              <p className="px-3 py-1.5 text-[12px] text-[#71717A]">No subjects yet</p>
            ) : (
              subjects.map((subject) => (
                <Link
                  key={subject.id}
                  href={`/library/${subject.id}`}
                  className="flex items-center gap-2.5 rounded-[10px] px-3 py-2 text-[13px] text-[#A1A1AA] transition-colors hover:bg-white/[0.05] hover:text-[#E5E5E5]"
                >
                  <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#8E8E9E]" />
                  <span className="truncate">{subject.title}</span>
                </Link>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="shrink-0 space-y-2 border-t border-white/[0.08] p-3">
        <button
          type="button"
          onClick={onOpenWelcome}
          className="flex w-full items-center justify-center gap-2 rounded-[10px] border border-white/[0.08] bg-white/[0.04] px-3 py-2.5 text-[12px] font-medium text-[#D4D4D8] transition-colors hover:bg-white/[0.08] hover:text-white"
        >
          <Sparkles className="h-3.5 w-3.5" />
          Welcome guide
        </button>

        <Link
          href="/settings"
          className="flex items-center gap-3 rounded-[10px] px-3 py-2 transition-colors hover:bg-white/[0.05]"
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#E2E8F0] to-[#94A3B8] text-[11px] font-bold text-[#0F172A]">
            {displayName.charAt(0).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium text-[#E5E5E5]">{displayName}</span>
            <span className="block truncate text-[11px] text-[#71717A]">
              {user ? user.email : "Guest mode"}
            </span>
          </span>
          <Settings className="h-3.5 w-3.5 text-[#8E8E9E]" />
        </Link>

        {user ? (
          <button
            type="button"
            onClick={() => void signOut()}
            className="flex w-full items-center justify-center gap-2 rounded-[10px] border border-white/[0.08] px-3 py-2 text-[12px] font-medium text-[#A1A1AA] transition-colors hover:bg-white/[0.05] hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        ) : (
          <Link
            href="/login"
            className="flex w-full items-center justify-center gap-2 rounded-[10px] border border-white/[0.08] px-3 py-2 text-[12px] font-medium text-[#A1A1AA] transition-colors hover:bg-white/[0.05] hover:text-white"
          >
            <LogIn className="h-3.5 w-3.5" />
            Sign in
          </Link>
        )}
      </div>
    </aside>
  );
}

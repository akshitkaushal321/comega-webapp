"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  BotMessageSquare,
  ClipboardCheck,
  LibraryBig,
  Layers,
  X,
  Sparkles,
  BookOpen,
  Settings,
  LogIn,
  LogOut,
} from "lucide-react";
import { ComegaLogo } from "@/components/ui/comega-icons";
import { getStoredSubjects } from "@/lib/subject-store";
import { Subject } from "@/types";
import { ChatHistorySidebar } from "@/components/tutor/chat-history-sidebar";
import { navTransitionTypes } from "@/components/layout/top-nav";
import { useAuth } from "@/components/auth/auth-provider";

interface DrawerMenuProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenWelcome: () => void;
}

export function DrawerMenu({ isOpen, onClose, onOpenWelcome }: DrawerMenuProps) {
  const pathname = usePathname();
  const { user, signOut } = useAuth();
  const displayName =
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email?.split("@")[0] ||
    "Akshit";
  const [subjects, setSubjects] = useState<Subject[]>(() => getStoredSubjects());

  // Listen for storage changes across sessions
  useEffect(() => {
    const handleUpdate = () => setSubjects(getStoredSubjects());
    window.addEventListener("comega_subjects_updated", handleUpdate);
    window.addEventListener("comega_data_initialized", handleUpdate);
    return () => {
      window.removeEventListener("comega_subjects_updated", handleUpdate);
      window.removeEventListener("comega_data_initialized", handleUpdate);
    };
  }, []);

  // Ensure latest subjects when drawer opens
  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => {
      setSubjects(getStoredSubjects());
    }, 0);
    return () => clearTimeout(timer);
  }, [isOpen]);

  // Close on Escape key press
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // Lock body scroll while open
  useEffect(() => {
    if (!isOpen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [isOpen]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Navigation Sidebar"
      className={`fixed inset-0 z-50 flex overflow-hidden transition-[visibility] duration-[280ms] lg:hidden ${
        isOpen ? "visible pointer-events-auto" : "invisible pointer-events-none"
      }`}
    >
      {/* Backdrop with smooth fade transition */}
      <div
        className={`fixed inset-0 bg-black/70 backdrop-blur-sm transition-opacity duration-[280ms] ease-out ${
          isOpen ? "opacity-100" : "opacity-0"
        }`}
        onClick={onClose}
      />

      {/* Drawer Panel with smooth horizontal translateX sliding transition */}
      <div
        className={`relative w-80 max-w-[85vw] h-full bg-[#171717] border-r border-white/[0.08] flex flex-col justify-between p-6 z-10 shadow-2xl transition-transform duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform motion-reduce:transition-none ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="space-y-6 flex-1 overflow-y-auto custom-scrollbar -mr-2 pr-2">
          {/* Brand header — full Comega logo with icon + wordmark */}
          <div className="flex items-center justify-between pb-4 border-b border-white/[0.08]">
            <ComegaLogo height={24} />
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-xl bg-white/[0.04] text-[#9B9BAA] hover:text-white flex items-center justify-center transition-colors"
              aria-label="Close menu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Primary 4 Destinations */}
          <div className="space-y-1">
            <span className="text-[11px] sm:text-[12px] font-medium text-white uppercase tracking-[0.06em] px-3 mb-1.5 block">
              Workspace
            </span>

            {[
              { label: "AI Tutor", href: "/tutor", icon: BotMessageSquare },
              { label: "Study Library", href: "/library", icon: LibraryBig },
              { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
              { label: "Skill Assessment", href: "/assessment", icon: ClipboardCheck },
              { label: "AI Flashcards", href: "/flashcards", icon: Layers },
              { label: "Settings", href: "/settings", icon: Settings },
            ].map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href || pathname.startsWith(item.href + "/");

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  transitionTypes={navTransitionTypes(pathname, item.href)}
                  onClick={onClose}
                  className={`group relative flex items-center gap-3 px-3 py-2.5 rounded-[12px] text-[14px] font-medium transition-all duration-200 overflow-hidden focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20 ${
                    isActive
                      ? "bg-[#242424] text-white border border-white/15"
                      : "text-white hover:bg-[#1A1A1A] hover:text-white border border-transparent hover:border-white/[0.06]"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0 text-white group-hover:text-white" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>

          {/* Subjects Space */}
          <div className="space-y-2 pt-2">
            <span className="text-[11px] sm:text-[12px] font-medium text-white uppercase tracking-[0.06em] px-3 block">
              Your Subjects
            </span>
            <div className="space-y-1">
              {subjects.length === 0 ? (
                <p className="px-3 py-1.5 text-[12px] text-[#71717A] font-normal">
                  No subjects yet
                </p>
              ) : (
                subjects.map((sub) => (
                  <Link
                    key={sub.id}
                    href={`/library/${sub.id}`}
                    onClick={onClose}
                    className="group relative flex items-center gap-3 px-3 py-2.5 rounded-[12px] text-[13px] sm:text-[14px] font-normal text-white hover:bg-[#1A1A1A] border border-transparent hover:border-white/[0.06] transition-colors duration-200 overflow-hidden focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20"
                  >
                    <BookOpen className="relative z-10 w-3.5 h-3.5 text-white group-hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]" />
                    <span className="relative z-10 truncate">{sub.title}</span>
                  </Link>
                ))
              )}
            </div>
          </div>

          {/* AI Tutor Chat History */}
          <ChatHistorySidebar onItemClick={onClose} />
        </div>

        {/* Footer profile & Welcome overlay launcher */}
        <div className="pt-4 border-t border-white/[0.08] space-y-3">
          <button
            onClick={() => {
              onClose();
              onOpenWelcome();
            }}
            className="group relative w-full py-2.5 px-3 rounded-[12px] bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] hover:border-white/[0.15] text-[13px] sm:text-[14px] font-medium text-white flex items-center justify-center gap-2 transition-colors duration-200 overflow-hidden focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20"
          >
            <Sparkles className="relative z-10 w-3.5 h-3.5 text-white" />
            <span className="relative z-10">Open Welcome Guide</span>
          </button>

          <Link
            href="/settings"
            transitionTypes={navTransitionTypes(pathname, "/settings")}
            onClick={onClose}
            className="group relative flex items-center gap-3 px-3 py-2.5 rounded-[12px] bg-[#1A1A1A]/[0.5] hover:bg-[#242424]/[0.5] transition-colors duration-200 border border-white/[0.08] hover:border-white/[0.15] overflow-hidden focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20"
          >
            <div className="relative z-10 w-8 h-8 rounded-full bg-gradient-to-br from-[#E2E8F0] to-[#94A3B8] border border-white/10 flex items-center justify-center text-xs font-semibold text-[#0F172A]">
              A
            </div>
            <div className="relative z-10 flex-1 min-w-0">
              <p className="text-[13px] font-medium text-white truncate">{displayName}</p>
              <p className="text-[12px] text-[#A1A1AA] truncate">
                {user ? user.email || "Signed in" : "Guest mode"}
              </p>
            </div>
            <Settings className="relative z-10 w-3.5 h-3.5 text-white" />
          </Link>

          {user ? (
            <button
              type="button"
              onClick={async () => {
                await signOut();
                onClose();
              }}
              className="w-full py-2.5 px-3 rounded-[12px] border border-white/[0.08] bg-[#1A1A1A]/[0.5] text-[13px] font-medium text-white hover:bg-[#242424]/[0.5] flex items-center justify-center gap-2 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5 text-white" />
              Sign out
            </button>
          ) : (
            <Link
              href="/login"
              onClick={onClose}
              className="w-full py-2.5 px-3 rounded-[12px] border border-white/[0.08] bg-[#1A1A1A] text-[13px] font-medium text-white hover:bg-[#242424] flex items-center justify-center gap-2 transition-colors"
            >
              <LogIn className="w-3.5 h-3.5 text-white" />
              Sign in / Create account
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

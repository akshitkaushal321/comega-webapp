"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  X,
  Sparkles,
  Plus,
  type LucideIcon,
} from "lucide-react";
import {
  PikaBadgeCheck,
  PikaBookMarked,
  PikaCalendarClock,
  PikaGalleryVerticalEnd,
  PikaLayoutGrid,
  PikaLogIn,
  PikaLogOut,
  PikaSettings,
  PikaSquarePen,
} from "@/components/ui/pika-icons";
import { ComegaIcon, ComegaLogo } from "@/components/ui/comega-icons";
import { getStoredSubjects } from "@/lib/subject-store";
import { Subject } from "@/types";
import { ChatHistorySidebar } from "@/components/tutor/chat-history-sidebar";
import { navTransitionTypes } from "@/components/layout/top-nav";
import { useAuth } from "@/components/auth/auth-provider";
import { useTutorChat } from "@/components/tutor/tutor-chat-context";

interface DrawerMenuProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenWelcome: () => void;
}

export function DrawerMenu({ isOpen, onClose, onOpenWelcome }: DrawerMenuProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { startNewChat } = useTutorChat();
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
        className={`relative w-80 max-w-[85vw] h-full bg-[rgba(13,13,15,0.70)] backdrop-blur-xl border-r border-white/[0.08] flex flex-col justify-between z-10 shadow-2xl transition-transform duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform motion-reduce:transition-none ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="space-y-6 flex-1 overflow-y-auto custom-scrollbar px-5 py-5">
          {/* Brand header — full Comega logo with icon + wordmark */}
          <div className="flex items-center justify-between">
            <ComegaLogo height={28} />
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-lg text-[#8e8e96] hover:text-white hover:bg-[var(--card-bg)] flex items-center justify-center transition-colors"
              aria-label="Close menu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              startNewChat();
              onClose();
              router.push("/tutor");
            }}
            className="flex h-11 w-full items-center gap-2.5 rounded-[14px] border border-white/[0.08] bg-[var(--card-surface)] px-3.5 text-[14px] font-medium text-white transition-colors hover:bg-[var(--card-bg)] active:scale-[0.99]"
          >
            <PikaSquarePen className="h-[18px] w-[18px] shrink-0" strokeWidth={1.6} />
            New chat
          </button>

          {/* Primary destinations */}
          <div className="space-y-1">
            <span className="text-[13px] font-normal text-[#8e8e96] px-3.5 mb-2 block">
              Workspace
            </span>

            {[
              { label: "AI Tutor", href: "/tutor", icon: ComegaIcon },
              { label: "Study Library", href: "/library", icon: PikaBookMarked },
              { label: "Dashboard", href: "/dashboard", icon: PikaLayoutGrid },
              { label: "Skill Assessment", href: "/assessment", icon: PikaBadgeCheck },
              { label: "Planner", href: "/planner", icon: PikaCalendarClock },
              { label: "AI Flashcards", href: "/flashcards", icon: PikaGalleryVerticalEnd },
              { label: "Settings", href: "/settings", icon: PikaSettings },
            ].map((item) => {
              const Icon = item.icon as unknown as LucideIcon;
              const isActive = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href));

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  transitionTypes={navTransitionTypes(pathname, item.href)}
                  onClick={onClose}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-[12px] text-[14px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20 ${
                    isActive
                      ? "bg-[var(--card-surface)] font-medium text-white"
                      : "font-normal text-[#ededf0] hover:bg-[var(--card-bg)] hover:text-white"
                  }`}
                >
                  {item.href === "/tutor" ? (
                    <ComegaIcon className="h-5 w-5 shrink-0" />
                  ) : (
                    <Icon className="h-5 w-5 shrink-0" strokeWidth={1.6} />
                  )}
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>

          {/* Subjects Space */}
          <div className="space-y-2 pt-2">
            <span className="text-[13px] font-normal text-[#8e8e96] px-3 block">
              Your Subjects
            </span>
            <div className="space-y-1">
              {subjects.length === 0 ? (
                <Link
                  href="/library"
                  onClick={onClose}
                  className="flex items-center gap-2 rounded-[12px] px-3 py-2 text-[13px] text-[#c9c9ce] transition-colors hover:bg-[var(--card-bg)] hover:text-white"
                >
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-white/[0.06]">
                    <Plus className="h-3 w-3" />
                  </span>
                  Add your first subject
                </Link>
              ) : (
                subjects.map((sub) => (
                  <Link
                    key={sub.id}
                    href={`/library/${sub.id}`}
                    onClick={onClose}
                    className="group relative flex items-center gap-2.5 px-3 py-2.5 rounded-[12px] text-[14px] font-normal text-[#ededf0] hover:bg-[var(--card-bg)] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20"
                  >
                    <PikaBookMarked className="relative z-10 h-[18px] w-[18px] shrink-0" strokeWidth={1.6} />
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
        <div className="px-5 pb-5 pt-3 space-y-1">
          <button
            onClick={() => {
              onClose();
              onOpenWelcome();
            }}
            className="group relative w-full py-2.5 px-3.5 rounded-[12px] hover:bg-[var(--card-bg)] text-[14px] font-normal text-[#c9c9ce] hover:text-white flex items-center gap-3 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20"
          >
            <Sparkles className="relative z-10 h-[18px] w-[18px] shrink-0 text-[#8e8e96]" strokeWidth={1.6} />
            <span className="relative z-10">Open Welcome Guide</span>
          </button>

          <Link
            href="/settings"
            transitionTypes={navTransitionTypes(pathname, "/settings")}
            onClick={onClose}
            className="group relative flex items-center gap-3 px-3.5 py-2.5 rounded-[12px] hover:bg-[var(--card-bg)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20"
          >
            <div className="relative z-10 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--card-surface)] text-[13px] font-semibold text-white">
              {displayName.charAt(0).toUpperCase()}
            </div>
            <div className="relative z-10 flex-1 min-w-0">
              <p className="text-[13px] font-medium text-white truncate">{displayName}</p>
              <p className="text-[12px] text-[#8e8e96] truncate">
                {user ? user.email || "Signed in" : "Guest mode"}
              </p>
            </div>
            <PikaSettings className="relative z-10 h-[18px] w-[18px] shrink-0 text-[#8e8e96]" strokeWidth={1.6} />
          </Link>

          {user ? (
            <button
              type="button"
              onClick={async () => {
                await signOut();
                onClose();
              }}
              className="w-full py-2.5 px-3.5 rounded-[12px] hover:bg-[var(--card-bg)] text-[14px] font-normal text-[#c9c9ce] hover:text-white flex items-center gap-3 transition-colors"
            >
              <PikaLogOut className="h-[18px] w-[18px] shrink-0 text-[#8e8e96]" strokeWidth={1.6} />
              Sign out
            </button>
          ) : (
            <Link
              href="/login"
              onClick={onClose}
              className="w-full py-2.5 px-3.5 rounded-[12px] hover:bg-[var(--card-bg)] text-[14px] font-normal text-[#c9c9ce] hover:text-white flex items-center gap-3 transition-colors"
            >
              <PikaLogIn className="h-[18px] w-[18px] shrink-0 text-[#8e8e96]" strokeWidth={1.6} />
              Sign in / Create account
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

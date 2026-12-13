"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Sparkles,
  Plus,
  Home,
  type LucideIcon,
} from "lucide-react";
import {
  PikaBadgeCheck,
  PikaBookMarked,
  PikaCalendarClock,
  PikaGalleryVerticalEnd,
  PikaLayoutGrid,
  PikaLogIn,
  PikaSettings,
  PikaSquarePen,
} from "@/components/ui/pika-icons";
import { ComegaIcon, ComegaLogo, SidebarToggleIcon } from "@/components/ui/comega-icons";
import { getStoredSubjects } from "@/lib/subject-store";
import { Subject } from "@/types";
import { ChatHistorySidebar } from "@/components/tutor/chat-history-sidebar";
import { navTransitionTypes } from "@/components/layout/top-nav";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { supabase } from "@/lib/supabase";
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
  const { user } = useAuth();
  const displayName =
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email?.split("@")[0] ||
    "Akshit";

  // Google profile photo with initials fallback (see DesktopSidebar).
  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!user?.id) {
      setProfileAvatarUrl(undefined);
      return;
    }
    let cancelled = false;
    void supabase
      .from("profiles")
      .select("avatar_url")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setProfileAvatarUrl(typeof data?.avatar_url === "string" && data.avatar_url ? data.avatar_url : undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);
  const googleIdentity = user?.identities?.find((identity) => identity.provider === "google");
  const avatarUrl =
    (typeof user?.user_metadata?.avatar_url === "string" && user.user_metadata.avatar_url) ||
    (typeof user?.user_metadata?.picture === "string" && user.user_metadata.picture) ||
    profileAvatarUrl ||
    (typeof googleIdentity?.identity_data?.picture === "string" && googleIdentity.identity_data.picture) ||
    (typeof googleIdentity?.identity_data?.avatar_url === "string" && googleIdentity.identity_data.avatar_url) ||
    undefined;
  const avatarInitial = displayName.charAt(0).toUpperCase();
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
        className={`relative w-80 max-w-[85vw] h-full bg-[rgba(13,13,15,0.70)] backdrop-blur-xl border-r border-white/[0.06] flex flex-col justify-between z-10 shadow-2xl transition-transform duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform motion-reduce:transition-none ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex-1 overflow-y-auto custom-scrollbar px-3 py-4">
          {/* Brand header — full Comega logo with icon + wordmark */}
          <div className="flex items-center justify-between px-1 pb-1">
            <ComegaLogo height={30} />
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-md text-[#8e8e96] hover:text-white flex items-center justify-center transition-colors"
              aria-label="Close menu"
            >
              <SidebarToggleIcon className="w-[18px] h-[18px]" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              startNewChat();
              onClose();
              router.push("/tutor");
            }}
            className="mt-1 flex h-10 w-full items-center gap-3 rounded-[10px] bg-white/[0.08] px-3 text-[14px] font-medium text-white transition-colors hover:bg-white/[0.12] active:scale-[0.99]"
          >
            <PikaSquarePen className="h-[16px] w-[16px] shrink-0 text-[#e5e5e5]" strokeWidth={1.6} />
            New chat
          </button>

          {/* Primary destinations */}
          <div className="mt-2 space-y-0.5">

            {[
              { label: "AI Tutor", href: "/tutor", icon: ComegaIcon },
              { label: "Study Library", href: "/library", icon: PikaBookMarked },
              { label: "Dashboard", href: "/dashboard", icon: PikaLayoutGrid },
              { label: "Skill Assessment", href: "/assessment", icon: PikaBadgeCheck },
              { label: "Planner", href: "/planner", icon: PikaCalendarClock },
              { label: "AI Flashcards", href: "/flashcards", icon: PikaGalleryVerticalEnd },
            ].map((item) => {
              const Icon = item.icon as unknown as LucideIcon;
              const isActive = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href));

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  transitionTypes={navTransitionTypes(pathname, item.href)}
                  onClick={onClose}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-[10px] text-[14px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20 ${
                    isActive
                      ? "bg-white/[0.08] font-medium text-white"
                      : "font-normal text-[#e5e5e5] hover:bg-white/[0.04] hover:text-white"
                  }`}
                >
                  {item.href === "/tutor" ? (
                    <ComegaIcon className="h-[18px] w-[18px] shrink-0" />
                  ) : (
                    <Icon className={`h-[18px] w-[18px] shrink-0 ${isActive ? "text-white" : "text-[#a1a1aa]"}`} strokeWidth={1.5} />
                  )}
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>

          {/* Subjects Space */}
          <div className="mt-6 space-y-1.5">
            <span className="text-[12px] font-normal text-[#8e8e96] px-3 block">
              Your Subjects
            </span>
            <div className="space-y-0.5">
              {subjects.length === 0 ? (
                <Link
                  href="/library"
                  onClick={onClose}
                  className="flex items-center gap-3 rounded-[10px] px-3 py-2 text-[13px] text-[#c9c9ce] transition-colors hover:bg-white/[0.04] hover:text-white"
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
                    className="group relative flex items-center gap-3 px-3 py-2 rounded-[10px] text-[13px] font-normal text-[#d4d4d8] hover:bg-white/[0.04] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20"
                  >
                    <PikaBookMarked className="relative z-10 h-[15px] w-[15px] shrink-0" strokeWidth={1.5} />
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
        <div className="px-3 pb-4 pt-2 space-y-0.5">
          <button
            onClick={() => {
              onClose();
              onOpenWelcome();
            }}
            className="group relative w-full py-2 px-3 rounded-[10px] hover:bg-white/[0.04] text-[12px] font-normal text-[#a1a1aa] hover:text-white flex items-center gap-3 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20"
          >
            <Sparkles className="relative z-10 h-4 w-4 shrink-0" strokeWidth={1.6} />
            <span className="relative z-10">Open Welcome Guide</span>
          </button>

          <Link
            href="/"
            onClick={onClose}
            className="flex items-center gap-3 rounded-[10px] px-3 py-2 text-[12px] font-normal text-[#a1a1aa] transition-colors hover:bg-white/[0.04] hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20"
          >
            <Home className="h-4 w-4 shrink-0" strokeWidth={1.6} />
            Comega website
          </Link>

          <div className="flex items-center gap-1">
            <Link
              href="/settings"
              transitionTypes={navTransitionTypes(pathname, "/settings")}
              onClick={onClose}
              aria-label={displayName}
              title={displayName}
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[10px] px-3 py-2 transition-colors hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20"
            >
              <Avatar className="relative z-10 h-8 w-8 shrink-0">
                {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
                <AvatarFallback className="bg-[var(--card-surface)] text-[12px] font-semibold text-white">{avatarInitial}</AvatarFallback>
              </Avatar>
              <span className="relative z-10 truncate text-[13px] font-medium text-white">{displayName}</span>
            </Link>
            <Link
              href="/settings"
              transitionTypes={navTransitionTypes(pathname, "/settings")}
              onClick={onClose}
              aria-label="Settings"
              title="Settings"
              className="relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] text-white transition-colors hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20"
            >
              <PikaSettings className="h-5 w-5" strokeWidth={1.6} />
            </Link>
            {!user && (
              <Link
                href="/login"
                onClick={onClose}
                aria-label="Sign in / Create account"
                title="Sign in / Create account"
                className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[#8e8e96] transition-colors hover:bg-white/[0.04] hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20"
              >
                <PikaLogIn className="h-[16px] w-[16px]" strokeWidth={1.6} />
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

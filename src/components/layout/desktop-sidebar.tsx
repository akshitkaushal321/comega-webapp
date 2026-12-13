"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Plus,
  Trash2,
  AlertTriangle,
  Check,
  X,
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
import { resolveSubjectColor } from "@/lib/ui/subject-color";
import type { Subject } from "@/types";
import { navTransitionTypes } from "@/components/layout/top-nav";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/auth/auth-provider";
import { useTutorChat } from "@/components/tutor/tutor-chat-context";
import {
  clearAllConversations,
  deleteConversation,
  fetchUserConversations,
  renameConversation,
} from "@/lib/chat";
import type { Conversation } from "@/types";

interface DesktopSidebarProps {
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

const NAV_ITEMS = [
  { label: "AI Tutor", href: "/tutor", icon: ComegaIcon },
  { label: "Study Library", href: "/library", icon: PikaBookMarked },
  { label: "Dashboard", href: "/dashboard", icon: PikaLayoutGrid },
  { label: "Skill Assessment", href: "/assessment", icon: PikaBadgeCheck },
  { label: "Planner", href: "/planner", icon: PikaCalendarClock },
  { label: "AI Flashcards", href: "/flashcards", icon: PikaGalleryVerticalEnd },
];

export function DesktopSidebar({ isCollapsed = false, onToggleCollapse }: DesktopSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { startNewChat } = useTutorChat();
  const { user } = useAuth();
  const [subjects, setSubjects] = useState<Subject[]>(() => getStoredSubjects());
  const [recentChatsOpen, setRecentChatsOpen] = useState(true);
  const [recentChats, setRecentChats] = useState<Conversation[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");

  const displayName =
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email?.split("@")[0] ||
    "Guest";

  // Google profile photo: freshest OAuth metadata first, then the stored
  // profiles.avatar_url, then the Google identity payload. Initials fallback
  // (AvatarFallback) covers email/password users and broken image URLs.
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

  useEffect(() => {
    const refresh = () => setSubjects(getStoredSubjects());
    window.addEventListener("comega_subjects_updated", refresh);
    window.addEventListener("comega_data_initialized", refresh);
    return () => {
      window.removeEventListener("comega_subjects_updated", refresh);
      window.removeEventListener("comega_data_initialized", refresh);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      void fetchUserConversations(user?.id || "").then((data) => {
        if (!cancelled) setRecentChats(data.slice(0, 6));
      });
    };
    load();
    window.addEventListener("comega:refresh-chats", load);
    return () => {
      cancelled = true;
      window.removeEventListener("comega:refresh-chats", load);
    };
  }, [user?.id]);

  const handleNewChat = useCallback(() => {
    startNewChat();
    router.push("/tutor");
  }, [startNewChat, router]);

  const refreshChats = () => window.dispatchEvent(new CustomEvent("comega:refresh-chats"));

  const handleDeleteChat = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deleteConversation(deleteTarget.id);
      refreshChats();
    } finally {
      setIsDeleting(false);
      setDeleteTarget(null);
    }
  };

  const handleStartRename = (chat: Conversation) => {
    setEditingId(chat.id);
    setEditingTitle(chat.title || "");
    setRecentChatsOpen(true);
  };

  const handleSaveRename = async () => {
    if (!editingId || !editingTitle.trim()) return;
    setIsDeleting(true);
    try {
      await renameConversation(editingId, editingTitle);
      refreshChats();
    } finally {
      setIsDeleting(false);
      setEditingId(null);
      setEditingTitle("");
    }
  };

  const handleClearChats = async () => {
    setIsDeleting(true);
    try {
      await clearAllConversations(user?.id || "");
      refreshChats();
    } finally {
      setIsDeleting(false);
      setConfirmClearAll(false);
    }
  };

  return (
    <aside
      className={`desktop-sidebar hidden lg:flex fixed inset-y-0 left-0 z-40 flex-col overflow-hidden border-r border-white/[0.06] bg-[rgba(13,13,15,0.65)] backdrop-blur-xl transition-[width] duration-[800ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isCollapsed ? "w-[68px]" : "w-[288px]"
      }`}
    >
      {/* ── Header ── */}
      <div
        className={`flex shrink-0 items-center justify-between ${
          isCollapsed ? "flex-col justify-center gap-2 px-0 pt-3" : "flex-row px-3 pt-4 pb-2"
        }`}
      >
        {isCollapsed ? (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Open sidebar"
            title="Open sidebar"
            className="group relative flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] transition-colors hover:bg-white/[0.06]"
          >
            <ComegaIcon className="h-8 w-8 transition-opacity duration-200 group-hover:opacity-0" />
            <SidebarToggleIcon className="absolute h-[18px] w-[18px] text-[#E5E5E5] opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
          </button>
        ) : (
          <>
            <Link
              href="/tutor"
              aria-label="Comega home"
              className="flex shrink-0 items-center justify-center"
            >
              <ComegaLogo height={30} />
            </Link>
            <div className="ml-auto flex items-center">
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="Close sidebar"
                title="Close sidebar"
                className="flex w-8 h-8 items-center justify-center rounded-md text-[#8e8e96] transition-colors hover:text-white"
              >
                <SidebarToggleIcon className="h-[18px] w-[18px]" />
              </button>
            </div>
          </>
        )}
      </div>

      {/* ── Scrollable Content ── */}
      <div className="flex-1 overflow-y-auto custom-scrollbar pb-4">
        <div className={isCollapsed ? "px-2 pt-1" : "px-3 pt-1"}>
          {isCollapsed ? (
            <button
              type="button"
              onClick={handleNewChat}
              aria-label="New Chat"
              title="New Chat"
              className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-[10px] bg-white/[0.08] text-white transition-colors hover:bg-white/[0.12]"
            >
              <PikaSquarePen className="h-[18px] w-[18px]" strokeWidth={1.6} />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleNewChat}
              className="flex h-10 w-full items-center gap-3 rounded-[10px] bg-white/[0.08] px-3 text-[14px] font-medium text-white transition-colors hover:bg-white/[0.12] active:scale-[0.99]"
            >
              <PikaSquarePen className="h-[16px] w-[16px] shrink-0 text-[#e5e5e5]" strokeWidth={1.6} />
              New chat
            </button>
          )}
          <nav className="mt-2 space-y-0.5" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon as unknown as LucideIcon;
              const isActive =
                pathname === item.href ||
                (item.href !== "/dashboard" && pathname.startsWith(item.href + "/"));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  aria-label={item.label}
                  title={item.label}
                  transitionTypes={navTransitionTypes(pathname, item.href)}
                  className={`group flex items-center rounded-[10px] text-[14px] transition-colors ${
                    isCollapsed ? "mx-auto h-10 w-10 justify-center" : "gap-2.5 px-3 py-2"
                  } ${
                    isActive
                      ? "bg-white/[0.08] font-medium text-white"
                      : "font-normal text-[#e5e5e5] hover:bg-white/[0.04] hover:text-white"
                  }`}
                >
                  {item.href === "/tutor" ? (
                    <ComegaIcon className={isCollapsed ? "h-[16px] w-[16px]" : "h-[18px] w-[18px]"} />
                  ) : (
                    <Icon className={`${isCollapsed ? "h-[16px] w-[16px]" : "h-[18px] w-[18px]"} shrink-0 ${isActive ? "text-white" : "text-[#a1a1aa]"}`} strokeWidth={1.5} />
                  )}
                  <span className={isCollapsed ? "sr-only" : "truncate"}>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {!isCollapsed && (
          <div className="px-3 mt-6">
            <p className="mb-1.5 px-3 text-[12px] font-normal text-[#8e8e96]">
              Your Subjects
            </p>
            <div className="space-y-0.5">
              {subjects.length === 0 ? (
                <Link
                  href="/library"
                  className="flex items-center gap-3 rounded-[10px] px-3 py-2 text-[13px] text-[#c9c9ce] transition-colors hover:bg-white/[0.04] hover:text-white"
                >
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-white/[0.06]">
                    <Plus className="h-3 w-3" />
                  </span>
                  Add your first subject
                </Link>
              ) : (
                subjects.map((subject) => (
                  <Link
                    key={subject.id}
                    href={`/library/${subject.id}`}
                    className="flex items-center gap-3 rounded-[10px] px-3 py-2 text-[13px] text-[#d4d4d8] transition-colors hover:bg-white/[0.04] hover:text-white"
                  >
                    <PikaBookMarked
                      className="h-[15px] w-[15px] shrink-0"
                      strokeWidth={1.5}
                      style={{ color: resolveSubjectColor(subject.id, subject.title, subject.color) }}
                    />
                    <span className="truncate">{subject.title}</span>
                  </Link>
                ))
              )}
            </div>

            <div className="mt-6">
              <div className="flex items-center justify-between gap-2 mb-1 px-3">
                <button
                  type="button"
                  onClick={() => setRecentChatsOpen((open) => !open)}
                  aria-expanded={recentChatsOpen}
                  className="py-1 text-[12px] font-normal text-[#8e8e96] transition-colors hover:text-white"
                >
                  Recent
                </button>
                {recentChats.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(true)}
                    className="rounded-[8px] px-2 py-1 text-[12px] font-normal text-[#8e8e96] transition-colors hover:text-[#E05252]"
                  >
                    Clear
                  </button>
                )}
              </div>
              {recentChatsOpen && (
                <div className="mt-1 space-y-0.5">
                  {recentChats.length === 0 ? (
                    <p className="px-3 py-1.5 text-[12px] text-[#71717a]">No previous chats</p>
                  ) : (
                    recentChats.map((chat) => {
                      const isActive = pathname === `/tutor/${chat.id}`;
                      const isEditing = editingId === chat.id;
                      return (
                        <div
                          key={chat.id}
                          className={`group flex items-center gap-1.5 rounded-[8px] px-3 py-2 transition-colors ${
                            isActive ? "bg-white/[0.08] text-white" : "text-[#d4d4d8] hover:bg-white/[0.04] hover:text-white"
                          }`}
                        >
                          {isEditing ? (
                            <>
                              <input
                                autoFocus
                                value={editingTitle}
                                onChange={(event) => setEditingTitle(event.target.value)}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter") void handleSaveRename();
                                  if (event.key === "Escape") setEditingId(null);
                                }}
                                aria-label="Chat title"
                                className="min-w-0 flex-1 rounded-[6px] border border-white/10 bg-[var(--card-surface)] px-2 py-1 text-[12px] text-[#E5E5E5] focus:outline-none focus:border-white/25"
                              />
                              <button
                                type="button"
                                onClick={() => void handleSaveRename()}
                                aria-label="Save chat title"
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[#55C98A] hover:bg-[#1A1A1A]"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                aria-label="Cancel rename"
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[#71717A] hover:bg-[#1A1A1A] hover:text-white"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </>
                          ) : (
                            <>
                              <Link
                                href={`/tutor/${chat.id}`}
                                className={`flex min-w-0 flex-1 items-center gap-2 text-[13px] ${
                                  isActive ? "text-white" : "text-[#ededf0] hover:text-white"
                                }`}
                              >
                                <span className="truncate">{chat.title || "Untitled chat"}</span>
                              </Link>
                              <button
                                type="button"
                                onClick={() => handleStartRename(chat)}
                                aria-label={`Rename chat ${chat.title || "Untitled chat"}`}
                                title="Rename chat"
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[#71717A] opacity-0 transition-opacity hover:bg-[#1A1A1A] hover:text-white group-hover:opacity-100 focus-visible:opacity-100"
                              >
                                <PikaSquarePen className="h-3.5 w-3.5" strokeWidth={1.6} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(chat)}
                                aria-label={`Delete chat ${chat.title || "Untitled chat"}`}
                                title="Delete chat"
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[#71717A] opacity-0 transition-opacity hover:bg-[#1A1A1A] hover:text-[#E05252] group-hover:opacity-100 focus-visible:opacity-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ── Bottom Profile Section ── */}
      <div className="shrink-0 px-3 pb-4 pt-2">
        {isCollapsed ? (
          <div className="flex flex-col items-center gap-2 pb-1">
            <Link
              href="/settings"
              aria-label="Settings"
              title="Settings"
              className="flex h-10 w-10 items-center justify-center rounded-[10px] text-white transition-colors hover:bg-white/[0.04]"
            >
              <PikaSettings className="h-5 w-5" strokeWidth={1.6} />
            </Link>
            <Link
              href="/settings"
              aria-label={displayName}
              title={displayName}
              className="shrink-0"
            >
              <Avatar className="h-9 w-9">
                {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
                <AvatarFallback className="bg-[var(--card-surface)] text-[12px] font-semibold text-white">{avatarInitial}</AvatarFallback>
              </Avatar>
            </Link>
          </div>
        ) : (
          <>
            <Link
              href="/"
              className="flex items-center gap-3 rounded-[10px] px-3 py-2 text-[12px] font-normal text-[#a1a1aa] transition-colors hover:bg-white/[0.04] hover:text-white"
            >
              <Home className="h-4 w-4 shrink-0" strokeWidth={1.6} />
              Comega website
            </Link>
            <div className="flex items-center gap-1">
              <Link
                href="/settings"
                aria-label={displayName}
                title={displayName}
                className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[10px] px-3 py-2 transition-colors hover:bg-white/[0.04]"
              >
                <Avatar className="h-8 w-8 shrink-0">
                  {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
                  <AvatarFallback className="bg-[var(--card-surface)] text-[12px] font-semibold text-white">{avatarInitial}</AvatarFallback>
                </Avatar>
                <span className="truncate text-[13px] font-medium text-white">{displayName}</span>
              </Link>
              <Link
                href="/settings"
                aria-label="Settings"
                title="Settings"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] text-white transition-colors hover:bg-white/[0.04]"
              >
                <PikaSettings className="h-5 w-5" strokeWidth={1.6} />
              </Link>
              {!user && (
                <button
                  type="button"
                  onClick={() => router.push("/login")}
                  aria-label="Sign in / Create account"
                  title="Sign in / Create account"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[#8e8e96] transition-colors hover:bg-white/[0.04] hover:text-white"
                >
                  <PikaLogIn className="h-[16px] w-[16px]" strokeWidth={1.6} />
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {(deleteTarget || confirmClearAll) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            setDeleteTarget(null);
            setConfirmClearAll(false);
          }}
        >
          <div
            className="w-full max-w-sm rounded-[14px] bg-[var(--card-bg)] border border-white/[0.12] p-4 shadow-2xl space-y-4"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[8px] border border-[#E05252]/20 bg-[#E05252]/10 text-[#E05252]">
                <AlertTriangle className="h-4 w-4" />
              </span>
              <div>
                <h4 className="text-[14px] font-semibold text-[#E5E5E5]">
                  {confirmClearAll ? "Clear all chats?" : "Delete this chat?"}
                </h4>
                <p className="mt-0.5 text-[12px] text-[#A1A1AA]">
                  {confirmClearAll
                    ? "All conversations will be permanently removed."
                    : `“${deleteTarget?.title || "Untitled chat"}” will be permanently removed.`}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteTarget(null);
                  setConfirmClearAll(false);
                }}
                className="px-3 py-1.5 text-[12px] font-medium text-[#A1A1AA] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => void (confirmClearAll ? handleClearChats() : handleDeleteChat())}
                className="rounded-[8px] bg-[#E05252] px-3.5 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-[#F97373] disabled:opacity-50"
              >
                {isDeleting ? "Deleting…" : confirmClearAll ? "Clear all" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
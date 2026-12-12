"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ExternalLink,
  Plus,
  Trash2,
  AlertTriangle,
  Check,
  X,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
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
import { resolveSubjectColor } from "@/lib/ui/subject-color";
import type { Subject } from "@/types";
import { navTransitionTypes } from "@/components/layout/top-nav";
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
  { label: "Settings", href: "/settings", icon: PikaSettings },
];

export function DesktopSidebar({ isCollapsed = false, onToggleCollapse }: DesktopSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { startNewChat } = useTutorChat();
  const { user, signOut } = useAuth();
  const [subjects, setSubjects] = useState<Subject[]>(() => getStoredSubjects());
  const [recentChatsOpen, setRecentChatsOpen] = useState(false);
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
      className={`desktop-sidebar hidden lg:flex fixed inset-y-0 left-0 z-40 flex-col overflow-hidden border-r border-white/\[0.08\] bg-[rgba(13,13,15,0.82)] backdrop-blur-xl transition-[width] duration-[800ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isCollapsed ? "w-[68px]" : "w-[264px]"
      }`}
    >
      {/* ── Header ── */}
      <div
        className={`flex h-16 shrink-0 items-center justify-between ${
          isCollapsed ? "flex-col justify-center gap-2 px-0 pt-2" : "flex-row gap-4 px-6 py-2"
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
            <PanelLeftOpen className="absolute h-5 w-5 stroke-[2] text-[#E5E5E5] opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
          </button>
        ) : (
          <>
            <Link
              href="/tutor"
              aria-label="Comega home"
              className="flex shrink-0 items-center justify-center"
            >
              <div className="flex items-center gap-3">
                <ComegaLogo height={28} />
              </div>
            </Link>
            <div className="ml-auto flex items-center gap-1.5">
              <Link
                href="/"
                aria-label="Back to website"
                title="Back to website"
                className="w-8 h-8 rounded-[9px] flex items-center justify-center text-[#8e8e96] transition-colors hover:bg-[var(--card-bg)] hover:text-white"
              >
                <ExternalLink className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="Close sidebar"
                title="Close sidebar"
                className="w-8 h-8 rounded-[9px] flex items-center justify-center text-[#8e8e96] transition-colors hover:bg-[var(--card-bg)] hover:text-white"
              >
                <PanelLeftClose className="h-4 w-4 stroke-[2]" />
              </button>
            </div>
          </>
        )}
      </div>

      {/* ── Scrollable Content ── */}
      <div className="flex-1 overflow-y-auto custom-scrollbar py-4">
        <div className={isCollapsed ? "px-2 mb-4" : "px-6 mb-4"}>
          {isCollapsed ? (
            <button
              type="button"
              onClick={handleNewChat}
              aria-label="New Chat"
              title="New Chat"
              className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-[12px] text-white transition-colors hover:bg-white/[0.06]"
            >
              <PikaSquarePen className="h-[18px] w-[18px]" strokeWidth={1.6} />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleNewChat}
              className="mb-5 flex h-11 w-full items-center gap-3 rounded-[14px] border border-white/[0.08] bg-[var(--card-surface)] px-4 text-[15px] font-medium text-white transition-colors hover:bg-[var(--card-bg)] active:scale-[0.99]"
            >
              <PikaSquarePen className="h-[18px] w-[18px] shrink-0" strokeWidth={1.6} />
              New chat
            </button>
          )}
          {!isCollapsed && (
            <p className="mb-2 px-3.5 text-[13px] font-normal text-[#8e8e96]">
              Workspace
            </p>
          )}
          <nav className="space-y-1" aria-label="Main navigation">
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
                  className={`group flex items-center rounded-[12px] text-[15px] transition-colors ${
                    isCollapsed ? "mx-auto h-10 w-10 justify-center" : "gap-3.5 px-3.5 py-2.5"
                  } ${
                    isActive
                      ? "bg-[var(--card-surface)] font-medium text-white"
                      : "font-normal text-[#ededf0] hover:bg-[var(--card-bg)] hover:text-white"
                  }`}
                >
                  {item.href === "/tutor" ? (
                    <ComegaIcon className={isCollapsed ? "h-[18px] w-[18px]" : "h-5 w-5"} />
                  ) : (
                    <Icon className={`${
                      isCollapsed ? "h-[18px] w-[18px]" : "h-5 w-5"
                    } shrink-0`} strokeWidth={1.6} />
                  )}
                  <span className={isCollapsed ? "sr-only" : "truncate"}>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {!isCollapsed && (
          <div className="px-6">
            <p className="mb-2 px-3 text-[13px] font-normal text-[#8e8e96]">
              Your Subjects
            </p>
            <div className="space-y-0.5">
              {subjects.length === 0 ? (
                <Link
                  href="/library"
                  className="flex items-center gap-3 rounded-[12px] px-3 py-2.5 text-[14px] text-[#c9c9ce] transition-colors hover:bg-[var(--card-bg)] hover:text-white"
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/[0.06]">
                    <Plus className="h-3 w-3" />
                  </span>
                  Add your first subject
                </Link>
              ) : (
                subjects.map((subject) => (
                  <Link
                    key={subject.id}
                    href={`/library/${subject.id}`}
                    className="flex items-center gap-3.5 rounded-[12px] px-3.5 py-2.5 text-[14px] text-[#ededf0] transition-colors hover:bg-[var(--card-bg)] hover:text-white"
                  >
                    <PikaBookMarked
                      className="h-[18px] w-[18px] shrink-0"
                      strokeWidth={1.6}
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
                  className="flex items-center gap-1.5 py-1 text-[13px] font-normal text-[#8e8e96] transition-colors hover:text-white"
                >
                  Chat History
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform duration-200 ${recentChatsOpen ? "rotate-180" : ""}`}
                    aria-hidden="true"
                  />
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
                    <p className="px-3.5 py-1.5 text-[13px] text-[#71717a]">No previous chats</p>
                  ) : (
                    recentChats.map((chat) => {
                      const isActive = pathname === `/tutor/${chat.id}`;
                      const isEditing = editingId === chat.id;
                      return (
                        <div
                          key={chat.id}
                          className={`group flex items-center gap-1.5 rounded-[10px] px-3.5 py-2.5 transition-colors ${
                            isActive ? "bg-[var(--card-surface)]" : "hover:bg-[var(--card-bg)]"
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
                                className={`flex min-w-0 flex-1 items-center gap-2 text-[14px] ${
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
      <div className="shrink-0 px-6 pb-5 pt-3">
        {isCollapsed ? (
          <div className="flex flex-col items-center gap-2 pb-1">
            <Link
              href="/settings"
              aria-label="Settings"
              title="Settings"
              className="flex h-10 w-10 items-center justify-center rounded-[10px] text-[#8e8e96] transition-colors hover:bg-[var(--card-bg)] hover:text-white"
            >
              <PikaSettings className="h-5 w-5" strokeWidth={1.6} />
            </Link>
            <Link
              href="/settings"
              aria-label={displayName}
              title={displayName}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--card-surface)] text-[12px] font-semibold text-white"
            >
              {displayName.charAt(0).toUpperCase()}
            </Link>
          </div>
        ) : (
          <>
            {/* Profile row */}
            <Link
              href="/settings"
              className="flex items-center gap-3 rounded-[12px] px-3.5 py-2.5 transition-colors hover:bg-[var(--card-bg)]"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--card-surface)] text-[13px] font-semibold text-white">
                {displayName.charAt(0).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium text-white">{displayName}</span>
                <span className="block truncate text-[12px] text-[#8e8e96]">
                  {user ? user.email : "Guest mode"}
                </span>
              </span>
              <PikaSettings className="h-[18px] w-[18px] shrink-0 text-[#8e8e96]" strokeWidth={1.6} />
            </Link>

            {user ? (
              <button
                type="button"
                onClick={() => void signOut()}
                className="flex w-full items-center gap-3 rounded-[12px] px-3.5 py-2.5 text-[14px] font-normal text-[#c9c9ce] transition-colors hover:bg-[var(--card-bg)] hover:text-white"
              >
                <PikaLogOut className="h-[18px] w-[18px] shrink-0 text-[#8e8e96]" strokeWidth={1.6} />
                Sign out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => router.push("/login")}
                className="flex w-full items-center gap-3 rounded-[12px] px-3.5 py-2.5 text-[14px] font-normal text-[#c9c9ce] transition-colors hover:bg-[var(--card-bg)] hover:text-white"
              >
                <PikaLogIn className="h-[18px] w-[18px] shrink-0 text-[#8e8e96]" strokeWidth={1.6} />
                Sign in / Create account
              </button>
            )}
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
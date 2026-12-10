"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BotMessageSquare,
  ClipboardCheck,
  LayoutDashboard,
  LibraryBig,
  Layers,
  Settings,
  CalendarDays,
  LogOut,
  ExternalLink,
  Plus,
  BadgeCheck,
  CalendarClock,
  GalleryVerticalEnd,
  Sparkles,
  MessageSquare,
  BookOpen,
  Trash2,
  AlertTriangle,
  Pencil,
  Check,
  X,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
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
  { label: "AI Tutor", href: "/tutor", icon: Sparkles },
  { label: "Study Library", href: "/library", icon: LibraryBig },
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Skill Assessment", href: "/assessment", icon: BadgeCheck },
  { label: "Planner", href: "/planner", icon: CalendarClock },
  { label: "AI Flashcards", href: "/flashcards", icon: GalleryVerticalEnd },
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
      className={`desktop-sidebar hidden lg:flex fixed inset-y-0 left-0 z-40 flex-col overflow-hidden border-r border-white/\[0.08\] bg-[#050505] transition-[width] duration-[800ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isCollapsed ? "w-[68px]" : "w-[264px]"
      }`}
    >
      {/* ── Header ── */}
      <div
        className={`flex h-20 shrink-0 items-center justify-between ${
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
                <ComegaLogo height={32} />
              </div>
            </Link>
            <div className="ml-auto flex items-center gap-1.5">
              <Link
                href="/"
                aria-label="Back to website"
                title="Back to website"
                className="w-8 h-8 rounded-[9px] flex items-center justify-center text-white transition-colors hover:bg-[#242424] hover:text-white"
              >
                <ExternalLink className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="Close sidebar"
                title="Close sidebar"
                className="w-8 h-8 rounded-[9px] flex items-center justify-center text-white transition-colors hover:bg-[#242424] hover:text-white"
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
          {!isCollapsed && (
            <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white">
              Workspace
            </p>
          )}
          <nav className="space-y-0.5" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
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
                  className={`group flex items-center rounded-[12px] text-[14px] font-medium transition-colors ${
                    isCollapsed ? "mx-auto h-10 w-10 justify-center" : "gap-3 px-4 py-2.5"
                  } ${
                    isActive
                      ? "bg-[#1c1c1e] text-white shadow-sm"
                      : "text-white hover:bg-[#1a1a1a] hover:text-white hover:border-white/10 border-transparent"
                  }`}
                >
                  <Icon className={`${
                    isCollapsed ? "h-[18px] w-[18px]" : "h-5 w-5"
                  } shrink-0 ${
                    item.label === "AI Tutor" && !isActive ? "text-[#55C98A]" : "text-white group-hover:text-white"
                  }`} />
                  <span className={isCollapsed ? "sr-only" : "truncate"}>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {isCollapsed ? (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={handleNewChat}
              aria-label="New Chat"
              title="New Chat"
              className="flex h-11 w-11 items-center justify-center rounded-[12px] text-white transition-colors hover:bg-[#242424] hover:text-white"
            >
              <Plus className="h-5 w-5" />
            </button>
          </div>
        ) : (
          <div className="px-6">
            <button
              type="button"
              onClick={handleNewChat}
              className="flex w-full items-center gap-3 rounded-[12px] border border-white/[0.08] bg-[#111113] px-4 py-3 text-[14px] font-medium text-white transition-colors hover:bg-[#1c1c1e] hover:text-white active:scale-[0.99]"
            >
              <Plus className="h-5 w-5 shrink-0 text-white" />
              New Chat
            </button>

            <p className="mt-8 mb-2 px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A1A1AA]">
              Your subjects
            </p>
            <div className="space-y-0.5">
              {subjects.length === 0 ? (
                <p className="px-3 py-1.5 text-[12px] text-[#71717A]">No subjects yet</p>
              ) : (
                subjects.map((subject) => (
                  <Link
                    key={subject.id}
                    href={`/library/${subject.id}`}
                    className="flex items-center gap-3 rounded-[12px] px-3 py-2 text-[13px] text-white transition-colors hover:bg-[#1a1a1a] hover:text-white"
                  >
                    <BookOpen
                      className="h-4 w-4 shrink-0"
                      style={{ color: resolveSubjectColor(subject.id, subject.title, subject.color) }}
                    />
                    <span className="truncate">{subject.title}</span>
                  </Link>
                ))
              )}
            </div>

            <div className="mt-6">
              <div className="flex items-center justify-between gap-2 mb-1">
                <button
                  type="button"
                  onClick={() => setRecentChatsOpen((open) => !open)}
                  aria-expanded={recentChatsOpen}
                  className="flex items-center gap-2 rounded-[10px] px-3 py-1.5 text-[12px] font-semibold uppercase tracking-[0.12em] text-[#A1A1AA] transition-colors hover:text-white"
                >
                  <span className="inline-flex items-center gap-1.5">
                    Recent chats
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform duration-200 ${recentChatsOpen ? "rotate-180" : ""}`}
                      aria-hidden="true"
                    />
                  </span>
                </button>
                {recentChats.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(true)}
                    className="rounded-[8px] px-2.5 py-1 text-[11px] font-medium text-[#A1A1AA] transition-colors hover:bg-[#1a1a1a] hover:text-[#E05252]"
                  >
                    Clear
                  </button>
                )}
              </div>
              {recentChatsOpen && (
                <div className="mt-1 space-y-0.5">
                  {recentChats.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-4 text-center">
                      <div className="w-8 h-8 rounded-full bg-[#111113] flex items-center justify-center text-[#71717A] mb-2">
                        <MessageSquare className="h-4 w-4" />
                      </div>
                      <p className="text-[12px] text-[#71717A]">No recent chats yet</p>
                      <p className="text-[11px] text-[#71717A]/70 mt-0.5">Start a new conversation</p>
                    </div>
                  ) : (
                    recentChats.map((chat) => {
                      const isActive = pathname === `/tutor/${chat.id}`;
                      const isEditing = editingId === chat.id;
                      return (
                        <div
                          key={chat.id}
                          className={`group flex items-center gap-1.5 rounded-[10px] px-2 py-1.5 transition-colors ${
                            isActive ? "bg-[#1c1c1e]" : "hover:bg-[#1a1a1a]"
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
                                className="min-w-0 flex-1 rounded-[6px] border border-white/10 bg-[#0F0F0F] px-2 py-1 text-[12px] text-[#E5E5E5] focus:outline-none focus:border-white/25"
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
                                className={`flex min-w-0 flex-1 items-center gap-2 text-[12px] ${
                                  isActive ? "text-white" : "text-white hover:text-white"
                                }`}
                              >
                                <MessageSquare className="h-3.5 w-3.5 shrink-0 text-white" />
                                <span className="truncate">{chat.title || "Untitled chat"}</span>
                              </Link>
                              <button
                                type="button"
                                onClick={() => handleStartRename(chat)}
                                aria-label={`Rename chat ${chat.title || "Untitled chat"}`}
                                title="Rename chat"
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[#71717A] opacity-0 transition-opacity hover:bg-[#1A1A1A] hover:text-white group-hover:opacity-100 focus-visible:opacity-100"
                              >
                                <Pencil className="h-3.5 w-3.5" />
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
      <div className="shrink-0 border-t border-white/[0.06] pt-4">
        {isCollapsed ? (
          <div className="flex flex-col items-center gap-2 px-2 pb-3">
            <Link
              href="/settings"
              aria-label="Settings"
              title="Settings"
              className="flex h-10 w-10 items-center justify-center rounded-[10px] text-[#71717A] transition-colors hover:bg-[#242424] hover:text-white"
            >
              <Settings className="h-5 w-5" />
            </Link>
            <Link
              href="/settings"
              aria-label={displayName}
              title={displayName}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#E2E8F0] to-[#94A3B8] text-[11px] font-bold text-[#0F172A]"
            >
              {displayName.charAt(0).toUpperCase()}
            </Link>
          </div>
        ) : (
          <>
            {/* Profile row */}
            <Link
              href="/settings"
              className="flex items-center gap-3 rounded-[12px] px-4 py-2.5 transition-colors hover:bg-[#242424] hover:text-white"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#E2E8F0] to-[#94A3B8] text-[12px] font-bold text-[#0F172A]">
                {displayName.charAt(0).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-[#E5E5E5]">{displayName}</span>
                <span className="block truncate text-[11px] text-[#71717A]">
                  {user ? user.email : "Guest mode"}
                </span>
              </span>
              <Settings className="h-4 w-4 text-[#8E8E9E]" />
            </Link>

            {user ? (
              <button
                type="button"
                onClick={() => void signOut()}
                className="flex w-full items-center justify-center gap-3 rounded-[12px] border border-white/[0.08] px-4 py-2.5 text-[13px] font-medium text-[#A1A1AA] transition-colors hover:bg-[#242424] hover:text-white mt-2"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => router.push("/login")}
                className="flex w-full items-center justify-center gap-3 rounded-[12px] border border-white/[0.10] bg-[#242424] px-4 py-2.5 text-[13px] font-medium text-[#E5E5E5] transition-colors hover:bg-[#303030] mt-2"
              >
                <Plus className="h-4 w-4" />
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
            className="w-full max-w-sm rounded-[14px] bg-[#181818] border border-white/[0.12] p-4 shadow-2xl space-y-4"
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
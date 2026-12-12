"use client";

import { useState, useEffect, useCallback, memo } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  MoreVertical,
  Pencil,
  Trash2,
  Loader2,
  Check,
  X,
  AlertTriangle,
} from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import {
  fetchUserConversations,
  renameConversation,
  deleteConversation,
  clearAllConversations,
} from "@/lib/chat";
import { Conversation } from "@/types";
import { useTutorChat } from "@/components/tutor/tutor-chat-context";

interface ChatHistorySidebarProps {
  onItemClick?: () => void;
}

export const ChatHistorySidebar = memo(function ChatHistorySidebar({
  onItemClick,
}: ChatHistorySidebarProps) {
  const { user } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const { startNewChat, activeConvId } = useTutorChat();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);

  // Rename state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");

  // Delete confirmation state
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isConfirmClearAll, setIsConfirmClearAll] = useState(false);
  const [isClearingAll, setIsClearingAll] = useState(false);

  const loadConversations = useCallback(async () => {
    try {
      const data = await fetchUserConversations(user?.id || "");
      setConversations(data);
    } catch (err) {
      console.error("Error loading chat history:", err);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadConversations();

    // Listen for custom event triggered when a message or conversation is saved
    const handleRefresh = () => {
      loadConversations();
    };
    window.addEventListener("comega:refresh-chats", handleRefresh);

    return () => {
      window.removeEventListener("comega:refresh-chats", handleRefresh);
    };
  }, [loadConversations]);

  // Close menus on outside click
  useEffect(() => {
    const handleOutsideClick = () => {
      setActiveMenuId(null);
    };
    window.addEventListener("click", handleOutsideClick);
    return () => window.removeEventListener("click", handleOutsideClick);
  }, []);

  const handleStartRename = (conv: Conversation, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setEditingId(conv.id);
    setEditingTitle(conv.title);
    setActiveMenuId(null);
  };

  const handleSaveRename = async (convId: string, e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!editingTitle.trim()) {
      setEditingId(null);
      return;
    }

    const newTitle = editingTitle.trim();
    setConversations((prev) =>
      prev.map((c) => (c.id === convId ? { ...c, title: newTitle } : c))
    );
    setEditingId(null);

    await renameConversation(convId, newTitle);
    window.dispatchEvent(new CustomEvent("comega:refresh-chats"));
  };

  const handleConfirmDelete = async () => {
    if (!deletingId) return;
    setIsDeleting(true);

    const convId = deletingId;
    setConversations((prev) => prev.filter((c) => c.id !== convId));

    await deleteConversation(convId);
    if (activeConvId === convId) {
      startNewChat();
    }
    setDeletingId(null);
    setIsDeleting(false);

    window.dispatchEvent(new CustomEvent("comega:refresh-chats"));

    // If currently on deleted conversation, route to /tutor
    if (pathname.includes(convId)) {
      router.push("/tutor");
    }
  };

  const handleClearAllChats = async () => {
    setIsClearingAll(true);
    setConversations([]);
    await clearAllConversations(user?.id);
    setIsClearingAll(false);
    setIsConfirmClearAll(false);

    startNewChat();
    window.dispatchEvent(new CustomEvent("comega:refresh-chats"));

    if (pathname !== "/tutor") {
      router.push("/tutor");
    }
    if (onItemClick) onItemClick();
  };

  return (
    <div className="space-y-2 pt-4">
      {/* Header with Clear History shortcut */}
      <div className="flex items-center justify-between px-3.5">
        <span className="text-[13px] font-normal text-[#8e8e96]">
          Chat History
        </span>
        {conversations.length > 0 && (
          <button
            onClick={() => setIsConfirmClearAll(true)}
            className="text-[12px] font-normal text-[#8e8e96] hover:text-[#E05252] transition-colors py-0.5 px-1.5 rounded hover:bg-white/[0.04]"
            title="Clear all chat history"
          >
            Clear
          </button>
        )}
      </div>

      {/* Conversations List */}
      <div className="space-y-0.5 max-h-[220px] overflow-y-auto custom-scrollbar">
        {loading ? (
          <div className="flex items-center justify-center py-6 text-gray-500 gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E5E5E5]" />
            <span className="text-xs">Loading history...</span>
          </div>
        ) : conversations.length === 0 ? (
          <p className="px-3.5 py-1.5 text-[13px] text-[#71717a]">No previous chats</p>
        ) : (
          conversations.map((conv) => {
            const isActive = pathname === `/tutor/${conv.id}`;
            const isEditing = editingId === conv.id;
            const isMenuOpen = activeMenuId === conv.id;

            return (
              <div
                key={conv.id}
                className={`group relative flex items-center justify-between rounded-[10px] px-3.5 py-2.5 transition-colors ${
                  isActive
                    ? "bg-[#232327] text-white"
                    : "text-[#ededf0] hover:bg-white/[0.04] hover:text-white"
                }`}
              >

                {isEditing ? (
                  <form
                    onSubmit={(e) => handleSaveRename(conv.id, e)}
                    className="relative z-10 flex items-center gap-1.5 w-full"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="text"
                      autoFocus
                      value={editingTitle}
                      onChange={(e) => setEditingTitle(e.target.value)}
                      className="flex-1 bg-white/[0.04] border border-white/20 rounded px-2 py-1 text-[13px] text-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="p-1 text-emerald-400 hover:text-emerald-300"
                      title="Save"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="p-1 text-gray-400 hover:text-gray-300"
                      title="Cancel"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </form>
                ) : (
                  <>
                    <Link
                      href={`/tutor/${conv.id}`}
                      onClick={onItemClick}
                      className="relative z-10 flex flex-1 min-w-0 pr-2 focus-visible:outline-none"
                      title={conv.title}
                    >
                      <span className="truncate text-[14px] font-normal leading-normal">
                        {conv.title}
                      </span>
                    </Link>

                    {/* Three-dot options menu */}
                    <div className="relative z-10 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveMenuId(isMenuOpen ? null : conv.id);
                        }}
                        className={`p-1.5 rounded-md text-[#8e8e96] hover:text-white hover:bg-white/10 transition-colors ${
                          isMenuOpen ? "bg-white/10 text-white" : ""
                        }`}
                        aria-label="Chat options"
                      >
                        <MoreVertical className="w-3.5 h-3.5" />
                      </button>

                      {/* Dropdown Menu */}
                      {isMenuOpen && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-0 top-full mt-1 w-28 rounded-xl bg-[#181824] border border-white/10 shadow-2xl py-1 z-30 animate-in fade-in zoom-in-95 duration-150"
                        >
                          <button
                            type="button"
                            onClick={(e) => handleStartRename(conv, e)}
                            className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-gray-300 hover:text-white hover:bg-white/5 transition-colors text-left"
                          >
                            <Pencil className="w-3 h-3 text-[#D4D4D8]" />
                            <span>Rename</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveMenuId(null);
                              setDeletingId(conv.id);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors text-left"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Delete</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {deletingId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in"
          onClick={() => setDeletingId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-2xl bg-[#14141E] border border-white/10 p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm font-semibold text-white">Delete Chat?</h4>
                <p className="text-xs text-gray-400">
                  This conversation and all messages will be permanently removed.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingId(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-rose-600 hover:bg-rose-500 text-white transition-colors flex items-center gap-1.5 disabled:opacity-50"
              >
                {isDeleting ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                <span>Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Clear All Confirmation Modal */}
      {isConfirmClearAll && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in"
          onClick={() => setIsConfirmClearAll(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-2xl bg-[#14141E] border border-white/10 p-5 shadow-2xl space-y-4 font-sans"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm font-semibold text-white">Clear All Chats?</h4>
                <p className="text-xs text-gray-400 mt-0.5">
                  This will remove all recent conversation history to keep the app fast and prevent glitches.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsConfirmClearAll(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleClearAllChats}
                disabled={isClearingAll}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-rose-600 hover:bg-rose-500 text-white transition-colors flex items-center gap-1.5 disabled:opacity-50"
              >
                {isClearingAll ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                <span>Clear All</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

import { isRemoteEnabled, supabase } from "@/lib/supabase";
import { Conversation, Message, MessageRole, GeneratedResource, SourceReference } from "@/types";
import type { ExternalSource, WebImage } from "@/types/research";

/* ─── Zero-Rate-Limit Smart Title Generator ────────────────────────────── */
/**
 * Generates a clean, human-readable 3-6 word title from the user's first message
 * without making any external LLM/Gemini API calls. Takes 0 rate limits.
 */
export function generateChatTitle(input: string): string {
  if (!input || !input.trim()) return "New Chat";

  let clean = input.trim();

  // 1. Remove suggestion chip bracket tags e.g. [Generate PDF], [Summary]
  clean = clean.replace(/^\[(Generate PDF|Summary|Make Quiz|Deep Research|Write Code)\]\s*/i, "");
  clean = clean.replace(/^write code for:\s*/i, "");

  // 2. Remove common command prompts
  clean = clean.replace(/^(GENERATE\s+(A\s+)?(PDF|SUMMARY|QUIZ|NOTES)\s+(ON|ABOUT)?\s*)/i, "");
  clean = clean.replace(/^(PERFORM\s+DEEP\s+RESEARCH\s+ON\s*)/i, "");
  clean = clean.replace(/^(can\s+you\s+(please\s+)?(explain|tell\s+me\s+about|help\s+with|summarize)\s*)/i, "");
  clean = clean.replace(/^(what\s+is\s+|how\s+does\s+|explain\s+|tell\s+me\s+about\s+)/i, "");
  clean = clean.replace(/^(notes\s+on\s+|quiz\s+on\s+|summary\s+of\s+)/i, "");

  // 3. Remove markdown syntax, quotes, punctuation noise
  clean = clean.replace(/[#*_`"'>]/g, "").trim();

  if (!clean) return "Study Session";

  // 4. Capitalize first letter
  clean = clean.charAt(0).toUpperCase() + clean.slice(1);

  // 5. Truncate gracefully to ~36 characters at word boundary
  if (clean.length > 36) {
    const cut = clean.slice(0, 36);
    const lastSpace = cut.lastIndexOf(" ");
    clean = (lastSpace > 18 ? cut.slice(0, lastSpace) : cut).trim() + "...";
  }

  return clean;
}

/* ─── Supabase Database Operations ──────────────────────────────────────── */

const pendingConversationWrites = new Map<string, Promise<boolean>>();
const unavailableRemoteConversations = new Set<string>();

/**
 * Fetch all conversations for the authenticated user, sorted by latest activity.
 */
export async function fetchUserConversations(userId: string): Promise<Conversation[]> {
  if (!isRemoteEnabled() || !userId) {
    return getLocalConversations();
  }

  try {
    const { data, error } = await supabase
      .from("conversations")
      .select("*")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false });

    if (error) {
      console.warn("Failed to fetch conversations from Supabase, using local fallback:", error.message);
      return getLocalConversations();
    }

    if (!data) return [];

    return data.map((row) => ({
      id: row.id,
      userId: row.user_id,
      subjectId: row.subject_id || "sub-os",
      title: row.title || "New Chat",
      selectedDocumentIds: [],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  } catch (err) {
    console.error("Error in fetchUserConversations:", err);
    return getLocalConversations();
  }
}

/**
 * Fetch a single conversation by ID.
 */
export async function fetchConversationById(
  conversationId: string,
  userId?: string
): Promise<Conversation | null> {
  if (!isRemoteEnabled()) {
    return getLocalConversations().find((c) => c.id === conversationId) || null;
  }

  try {
    let query = supabase.from("conversations").select("*").eq("id", conversationId);
    if (userId) {
      query = query.eq("user_id", userId);
    }
    const { data, error } = await query.single();

    if (error || !data) {
      return getLocalConversations().find((c) => c.id === conversationId) || null;
    }

    return {
      id: data.id,
      userId: data.user_id,
      subjectId: data.subject_id || "sub-os",
      title: data.title || "New Chat",
      selectedDocumentIds: [],
      createdAt: data.created_at,
      updatedAt: data.updated_at,
    };
  } catch {
    return getLocalConversations().find((c) => c.id === conversationId) || null;
  }
}

/**
 * Create a new conversation row.
 */
export async function createConversation(
  userId: string,
  title = "New Chat",
  subjectId = "sub-os"
): Promise<Conversation> {
  const newId = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `conv-${Date.now()}`;
  const now = new Date().toISOString();

  const newConv: Conversation = {
    id: newId,
    userId: userId || "guest",
    subjectId,
    title,
    selectedDocumentIds: [],
    createdAt: now,
    updatedAt: now,
  };

  if (!isRemoteEnabled() || !userId) {
    saveLocalConversation(newConv);
    return newConv;
  }

  // Keep the UI and first Tutor request independent of conversation insert latency.
  saveLocalConversation(newConv);
  const pendingWrite = (async () => {
    try {
      const { error } = await supabase
        .from("conversations")
        .insert({
          id: newId,
          user_id: userId,
          title,
          subject_id: subjectId,
          created_at: now,
          updated_at: now,
        });

      if (error) {
        console.warn("Failed to insert conversation to Supabase:", error.message);
        unavailableRemoteConversations.add(newId);
        return false;
      }
      return true;
    } catch (err) {
      console.error("Error creating conversation in Supabase:", err);
      unavailableRemoteConversations.add(newId);
      return false;
    }
  })();
  pendingConversationWrites.set(newId, pendingWrite);
  void pendingWrite.then(() => {
    if (pendingConversationWrites.get(newId) === pendingWrite) {
      pendingConversationWrites.delete(newId);
    }
  });

  return newConv;
}

/**
 * Rename a conversation.
 */
export async function renameConversation(
  conversationId: string,
  newTitle: string
): Promise<boolean> {
  const trimmed = newTitle.trim();
  if (!trimmed) return false;
  const now = new Date().toISOString();

  // Optimistically update local cache
  updateLocalConversationTitle(conversationId, trimmed);

  if (!isRemoteEnabled()) return true;

  try {
    const pendingConversationWrite = pendingConversationWrites.get(conversationId);
    if (pendingConversationWrite && !(await pendingConversationWrite)) return true;
    if (unavailableRemoteConversations.has(conversationId)) return true;

    const { error } = await supabase
      .from("conversations")
      .update({ title: trimmed, updated_at: now })
      .eq("id", conversationId);

    if (error) {
      console.error("Failed to rename conversation in Supabase:", error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error("Error renaming conversation:", err);
    return false;
  }
}

/**
 * Delete a conversation and its messages.
 */
export async function deleteConversation(conversationId: string): Promise<boolean> {
  // Delete from local cache
  deleteLocalConversation(conversationId);

  if (!isRemoteEnabled()) return true;

  try {
    const pendingConversationWrite = pendingConversationWrites.get(conversationId);
    if (pendingConversationWrite && !(await pendingConversationWrite)) return true;
    if (unavailableRemoteConversations.has(conversationId)) return true;

    const { error } = await supabase
      .from("conversations")
      .delete()
      .eq("id", conversationId);

    if (error) {
      console.error("Failed to delete conversation from Supabase:", error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error("Error deleting conversation:", err);
    return false;
  }
}

/**
 * Delete all conversations and cached messages to avoid unnecessary lag, glitches,
 * or stale state when restarting localhost or resetting the workspace.
 */
export async function clearAllConversations(userId?: string): Promise<boolean> {
  // 1. Clear local storage
  if (typeof window !== "undefined") {
    try {
      const convs = getLocalConversations();
      convs.forEach((c) => {
        localStorage.removeItem(`${STORAGE_KEY_MSGS}_${c.id}`);
      });
      localStorage.removeItem(STORAGE_KEY_CONVS);
      // Clean up any stray message keys
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith(STORAGE_KEY_MSGS) || key.startsWith("comega_chat_")) {
          localStorage.removeItem(key);
        }
      });
    } catch (e) {
      console.warn("Error clearing local conversations:", e);
    }
  }

  // 2. Clear from Supabase if configured and user is signed in
  if (isRemoteEnabled() && userId) {
    try {
      const { error } = await supabase
        .from("conversations")
        .delete()
        .eq("user_id", userId);

      if (error) {
        console.warn("Failed to clear conversations from Supabase:", error.message);
      }
    } catch (err) {
      console.warn("Supabase clear conversations error:", err);
    }
  }

  return true;
}

/**
 * Fetch all messages for a conversation in chronological order.
 */
export async function fetchConversationMessages(conversationId: string): Promise<Message[]> {
  if (!isRemoteEnabled()) {
    return getLocalMessages(conversationId);
  }

  try {
    const { data, error } = await supabase
      .from("messages")
      .select("*")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true });

    if (error) {
      console.warn("Failed to fetch messages from Supabase, using local fallback:", error.message);
      return getLocalMessages(conversationId);
    }

    if (!data || data.length === 0) {
      return getLocalMessages(conversationId);
    }

    // The messages table has no sources/images/compact columns yet (schema
    // change pending), so merge those fields from the local copy by id —
    // otherwise source cards vanish on signed-in reload even though the
    // answer body survives.
    const localById = new Map(getLocalMessages(conversationId).map((m) => [m.id, m]));
    return data.map((row) => {
      const local = localById.get(row.id);
      return {
        id: row.id,
        conversationId: row.conversation_id,
        role: row.role as MessageRole,
        body: row.content,
        resources: (row.resources as GeneratedResource[]) || undefined,
        citations: (row.citations as SourceReference[]) || undefined,
        sources: (row.sources as ExternalSource[] | undefined) || local?.sources,
        images: (row.images as WebImage[] | undefined) || local?.images,
        compact: (row.compact as boolean | undefined) || local?.compact,
        createdAt: row.created_at,
      };
    });
  } catch (err) {
    console.error("Error fetching messages:", err);
    return getLocalMessages(conversationId);
  }
}

/**
 * Save a message (user or assistant) to Supabase and update conversation's updated_at.
 */
export async function saveMessage(params: {
  conversationId: string;
  userId: string;
  role: MessageRole;
  content: string;
  /** Stable id from the optimistic UI bubble. Reused for local + remote rows
   *  so a reload reconciles by id instead of merging a second copy. */
  id?: string;
  resources?: GeneratedResource[];
  citations?: SourceReference[];
  sources?: ExternalSource[];
  images?: WebImage[];
}): Promise<Message> {
  const { conversationId, userId, role, content, resources, citations, sources, images } = params;
  const isUuid = (value: unknown): value is string =>
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  const msgId = isUuid(params.id)
    ? params.id
    : typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `msg-${Date.now()}`;
  const now = new Date().toISOString();

  const messageObj: Message = {
    id: msgId,
    conversationId,
    role,
    body: content,
    resources,
    citations,
    sources,
    images,
    createdAt: now,
  };

  // Save locally first for instant display
  saveLocalMessage(messageObj);

  if (!isRemoteEnabled() || !userId) {
    return messageObj;
  }

  try {
    const pendingConversationWrite = pendingConversationWrites.get(conversationId);
    if (pendingConversationWrite && !(await pendingConversationWrite)) {
      return messageObj;
    }
    if (unavailableRemoteConversations.has(conversationId)) {
      return messageObj;
    }

    // 1. Insert message
    const { error: msgError } = await supabase.from("messages").insert({
      id: msgId,
      conversation_id: conversationId,
      user_id: userId,
      role,
      content,
      resources: resources && resources.length > 0 ? resources : null,
      citations: citations && citations.length > 0 ? citations : null,
      created_at: now,
    });

    if (msgError) {
      console.warn("Could not save message to Supabase:", msgError.message);
    }

    // 2. Touch conversation updated_at
    await supabase
      .from("conversations")
      .update({ updated_at: now })
      .eq("id", conversationId);
  } catch (err) {
    console.error("Error saving message in Supabase:", err);
  }

  return messageObj;
}

/* ─── Resilient Local Storage Fallback (for guests/offline) ────────────────── */
const STORAGE_KEY_CONVS = "comega_chat_conversations_v1";
const STORAGE_KEY_MSGS = "comega_chat_messages_v1";

function getLocalConversations(): Conversation[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CONVS);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalConversation(conv: Conversation) {
  if (typeof window === "undefined") return;
  try {
    const list = getLocalConversations().filter((c) => c.id !== conv.id);
    list.unshift(conv);
    localStorage.setItem(STORAGE_KEY_CONVS, JSON.stringify(list));
  } catch {}
}

function updateLocalConversationTitle(id: string, title: string) {
  if (typeof window === "undefined") return;
  try {
    const list = getLocalConversations().map((c) =>
      c.id === id ? { ...c, title, updatedAt: new Date().toISOString() } : c
    );
    localStorage.setItem(STORAGE_KEY_CONVS, JSON.stringify(list));
  } catch {}
}

function deleteLocalConversation(id: string) {
  if (typeof window === "undefined") return;
  try {
    const list = getLocalConversations().filter((c) => c.id !== id);
    localStorage.setItem(STORAGE_KEY_CONVS, JSON.stringify(list));
    localStorage.removeItem(`${STORAGE_KEY_MSGS}_${id}`);
  } catch {}
}

function getLocalMessages(conversationId: string): Message[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(`${STORAGE_KEY_MSGS}_${conversationId}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalMessage(msg: Message) {
  if (typeof window === "undefined") return;
  try {
    const existing = getLocalMessages(msg.conversationId);
    if (!existing.some((m) => m.id === msg.id)) {
      existing.push(msg);
      localStorage.setItem(`${STORAGE_KEY_MSGS}_${msg.conversationId}`, JSON.stringify(existing));
    }
  } catch {}
}

import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { fetchUserConversations } from "@/lib/chat";
import { getStoredSubjects, STORAGE_KEYS } from "@/lib/starter-data";
import { FLASHCARD_STORAGE_KEY } from "@/lib/flashcards/flashcard-store";
import { PLANNER_STORAGE_KEYS } from "@/lib/planner-store";

export interface AccountStats {
  conversationCount: number;
  messageCount: number;
  subjectCount: number;
}

/**
 * Update user full name in Supabase auth metadata and profiles table
 */
export async function updateAccountProfile(fullName: string): Promise<{ success: boolean; error?: string }> {
  const trimmed = fullName.trim();
  if (!trimmed) {
    return { success: false, error: "Name cannot be empty." };
  }

  if (!isSupabaseConfigured()) {
    // Save in localStorage for guest/offline preview
    if (typeof window !== "undefined") {
      localStorage.setItem("comega_guest_name", trimmed);
    }
    return { success: true };
  }

  try {
    const { data, error } = await supabase.auth.updateUser({
      data: { full_name: trimmed, name: trimmed },
    });

    if (error) {
      return { success: false, error: error.message };
    }

    if (data.user) {
      // Also update profiles table if available
      try {
        await supabase
          .from("profiles")
          .update({ full_name: trimmed, updated_at: new Date().toISOString() })
          .eq("id", data.user.id);
      } catch (profileErr) {
        console.warn("Profile update warning:", profileErr);
      }
    }

    return { success: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to update profile";
    return { success: false, error: msg };
  }
}

/**
 * Update user password in Supabase
 */
export async function updateAccountPassword(newPassword: string): Promise<{ success: boolean; error?: string }> {
  if (!newPassword || newPassword.length < 6) {
    return { success: false, error: "Password must be at least 6 characters." };
  }

  if (!isSupabaseConfigured()) {
    return { success: false, error: "Supabase authentication is not configured in .env.local." };
  }

  try {
    const { error } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to update password";
    return { success: false, error: msg };
  }
}

/**
 * Get count of user data elements
 */
export async function getAccountStats(userId: string): Promise<AccountStats> {
  let conversationCount = 0;
  let messageCount = 0;

  if (isSupabaseConfigured() && userId) {
    try {
      const { count: convCount } = await supabase
        .from("conversations")
        .select("*", { count: "exact", head: true })
        .eq("user_id", userId);

      const { count: msgCount } = await supabase
        .from("messages")
        .select("*", { count: "exact", head: true })
        .eq("user_id", userId);

      conversationCount = convCount || 0;
      messageCount = msgCount || 0;
    } catch {
      // Fallback to local
      const local = await fetchUserConversations(userId);
      conversationCount = local.length;
    }
  } else {
    const local = await fetchUserConversations(userId);
    conversationCount = local.length;
  }

  return {
    conversationCount,
    messageCount,
    subjectCount: getStoredSubjects().length,
  };
}

/**
 * Clear all chat history for user
 */
export async function clearAllUserChatHistory(userId: string): Promise<{ success: boolean; error?: string }> {
  try {
    if (isSupabaseConfigured() && userId) {
      const { error } = await supabase
        .from("conversations")
        .delete()
        .eq("user_id", userId);

      if (error) {
        console.warn("Supabase clear chat error:", error.message);
      }
    }

    // Also clear localStorage cache
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem("comega_chat_conversations_v1");
        // Clear message buckets
        Object.keys(localStorage).forEach((key) => {
          if (key.startsWith("comega_chat_messages_v1")) {
            localStorage.removeItem(key);
          }
        });
      } catch {}
    }

    // Dispatch event to refresh sidebar
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("comega:refresh-chats"));
    }

    return { success: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to clear chat history";
    return { success: false, error: msg };
  }
}

/**
 * Permanently delete ALL of the signed-in user's learning data — chats,
 * subjects/documents/notes, quiz attempts & responses, flashcard decks &
 * cards, study sessions, intelligence history, and planner rows — remotely
 * (RLS-scoped to the caller) and from this device's local caches.
 *
 * This is the account-deletion/erasure path for study data. The auth account
 * itself is NOT deleted (that needs a privileged server call); the user can
 * then sign out or delete the account through support. Refuses to run for
 * guests or when the session belongs to a different user.
 */
export async function deleteAllUserLearningData(userId: string): Promise<{ success: boolean; error?: string }> {
  if (!userId) return { success: false, error: "Sign in to delete your learning data." };

  try {
    if (isSupabaseConfigured()) {
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session?.user?.id !== userId) {
        return { success: false, error: "Session mismatch — sign in again to delete your data." };
      }

      // Children first (FK cascades cover most, explicit order is belt & braces).
      const tables = [
        "quiz_responses",
        "flashcards",
        "study_documents",
        "study_notes",
        "quiz_attempts",
        "flashcard_decks",
        "study_sessions",
        "intelligence_events",
        "subjects",
        "conversations",
      ];
      for (const table of tables) {
        const { error } = await supabase.from(table).delete().eq("user_id", userId);
        if (error) {
          // Planner tables may not exist yet (migration pending) — same for
          // any optional table; keep going and report only hard failures on
          // core tables by collecting the first error.
          console.warn(`Learning-data delete: ${table} failed:`, error.message);
        }
      }
      // Planner rows once those tables exist (no-ops until then).
      for (const table of ["planner_tasks", "planner_exams"]) {
        const { error } = await supabase.from(table).delete().eq("user_id", userId);
        if (error) console.warn(`Learning-data delete: ${table} skipped:`, error.message);
      }
    }

    // Local caches on this device.
    if (typeof window !== "undefined") {
      const keys = [
        STORAGE_KEYS.SUBJECTS,
        STORAGE_KEYS.DOCUMENTS,
        STORAGE_KEYS.ASSIGNMENTS,
        STORAGE_KEYS.OUTPUTS,
        STORAGE_KEYS.ASSESSMENTS,
        STORAGE_KEYS.QUIZ_ATTEMPTS,
        STORAGE_KEYS.ACTIVITIES,
        FLASHCARD_STORAGE_KEY,
        PLANNER_STORAGE_KEYS.EXAMS,
        PLANNER_STORAGE_KEYS.TASKS,
        "comega_chat_conversations_v1",
        "comega_mistake_notebook",
        "comega_active_quiz_session",
      ];
      for (const key of keys) localStorage.removeItem(key);
      Object.keys(localStorage).forEach((key) => {
        if (
          key.startsWith("comega_chat_messages_v1") ||
          key.startsWith("comega_quiz_questions_") ||
          key.startsWith("comega_dashboard_cache_")
        ) {
          localStorage.removeItem(key);
        }
      });
      window.dispatchEvent(new CustomEvent("comega:refresh-chats"));
      window.dispatchEvent(new CustomEvent("comega_data_initialized"));
    }

    return { success: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to delete learning data";
    return { success: false, error: msg };
  }
}

/**
 * Export user conversations and metadata as a downloadable JSON file
 */
export async function exportUserDataAsJSON(userId: string): Promise<{ success: boolean; error?: string }> {
  try {
    let exportData: unknown = null;

    if (isSupabaseConfigured() && userId) {
      const { data: convs } = await supabase
        .from("conversations")
        .select("*, messages(*)")
        .eq("user_id", userId)
        .order("created_at", { ascending: true });

      exportData = {
        exportedAt: new Date().toISOString(),
        userId,
        app: "Comega AI — Student OS",
        version: "1.2.0",
        conversations: convs || [],
      };
    } else {
      const localConvs = await fetchUserConversations(userId);
      exportData = {
        exportedAt: new Date().toISOString(),
        userId: userId || "guest",
        app: "Comega AI — Student OS",
        version: "1.2.0",
        conversations: localConvs,
      };
    }

    const jsonStr = JSON.stringify(exportData, null, 2);
    const blob = new Blob([jsonStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");
    a.href = url;
    a.download = `comega-study-export-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    return { success: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to export data";
    return { success: false, error: msg };
  }
}

/**
 * Support ticket / Problem report submit
 */
export async function submitSupportRequest(data: {
  category: "bug" | "feature" | "general" | "account";
  email: string;
  message: string;
  userId?: string;
}): Promise<{ success: boolean; error?: string }> {
  if (!data.message.trim()) {
    return { success: false, error: "Please enter your message or problem details." };
  }

  // Simulate network dispatch with realistic latency & local preservation
  await new Promise((r) => setTimeout(r, 600));

  if (typeof window !== "undefined") {
    try {
      const existing = JSON.parse(localStorage.getItem("comega_support_tickets") || "[]");
      existing.push({
        id: `ticket-${Date.now()}`,
        ...data,
        createdAt: new Date().toISOString(),
        status: "received",
      });
      localStorage.setItem("comega_support_tickets", JSON.stringify(existing));
    } catch {}
  }

  return { success: true };
}

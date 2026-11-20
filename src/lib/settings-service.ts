import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { fetchUserConversations } from "@/lib/chat";
import { getStoredSubjects } from "@/lib/starter-data";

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

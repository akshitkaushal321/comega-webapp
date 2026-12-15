import { STORAGE_KEYS } from "@/lib/starter-data";
import { FLASHCARD_STORAGE_KEY } from "@/lib/flashcards/flashcard-store";
import { PLANNER_STORAGE_KEYS } from "@/lib/planner-store";

/**
 * Guest/session data boundary.
 *
 * Rules:
 * - A guest's learning data is NEVER permanent: it lives only for the current
 *   browser-tab session (marked in sessionStorage). Opening the app fresh
 *   (new tab/browser session) wipes every local learning record, so a guest
 *   always starts brand-new and one person's guest work never carries over
 *   to the next person on the same browser.
 * - Guest data is NEVER uploaded or merged into a signed-in account. Signing
 *   in discards the guest box and loads only that account's server records.
 * - Signing out wipes the local caches too, so the next account on this
 *   browser cannot see the previous account's local leftovers. Server data
 *   itself is untouched and returns on that account's next login.
 */

export const GUEST_SESSION_KEY = "comega_guest_session_v1";

const LOCAL_LEARNING_KEYS: string[] = [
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
  "comega_guest_name",
];

const LOCAL_LEARNING_PREFIXES = [
  "comega_chat_messages_v1",
  "comega_quiz_questions_",
  "comega_dashboard_cache_",
];

function removePrefixed(storage: Storage, prefixes: string[]): void {
  const doomed: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key && prefixes.some((prefix) => key.startsWith(prefix))) doomed.push(key);
  }
  for (const key of doomed) storage.removeItem(key);
}

/** Remove every locally cached learning record (server data unaffected). */
export function clearLocalLearningData(): void {
  if (typeof window === "undefined") return;
  try {
    for (const key of LOCAL_LEARNING_KEYS) localStorage.removeItem(key);
    removePrefixed(localStorage, LOCAL_LEARNING_PREFIXES);
    // Dashboard caches live in sessionStorage on some platforms.
    removePrefixed(sessionStorage, LOCAL_LEARNING_PREFIXES);
  } catch {
    /* storage unavailable */
  }
}

export function hasActiveGuestSession(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return sessionStorage.getItem(GUEST_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Start (or continue) a guest session. On the FIRST open of a fresh browser
 * session this wipes any learning data left in localStorage by a previous
 * guest session, then marks the new session so reloads/navigations within
 * it keep working normally.
 */
export function startGuestSessionIfNeeded(): void {
  if (typeof window === "undefined") return;
  try {
    if (sessionStorage.getItem(GUEST_SESSION_KEY) === "1") return;
    clearLocalLearningData();
    sessionStorage.setItem(GUEST_SESSION_KEY, "1");
  } catch {
    /* storage unavailable — guest keeps working in-memory */
  }
}

/** Signing in ends the guest box: discard it, never merge it into the account. */
export function discardGuestSession(): void {
  if (typeof window === "undefined") return;
  try {
    if (sessionStorage.getItem(GUEST_SESSION_KEY) === "1") {
      clearLocalLearningData();
    }
    sessionStorage.removeItem(GUEST_SESSION_KEY);
  } catch {
    /* storage unavailable */
  }
}

"use client";

import { useCallback, useEffect, useRef } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { createStudySessionTracker, type StudySessionTracker } from "@/lib/study-session-tracker";
import type { StudySection } from "@/types/study-session";

/**
 * Wires the existing StudySessionTracker into a section page.
 *
 * The tracker is the single source of study-time truth: it claims a server
 * session (begin RPC) on the first meaningful action, heartbeats active
 * seconds while the student keeps interacting, and pauses/completes
 * cleanly — all deduped server-side. Guests are a no-op (the tracker
 * requires an authenticated user by design, matching the rule that guest
 * data is never persisted).
 *
 * Call the returned `recordLearningActivity` after meaningful actions
 * (sending a tutor message, uploading/opening a file, answering a quiz
 * question). Merely opening a page records nothing.
 */
export function useStudySessionTracker(section: StudySection, subjectId?: string | null) {
  const { user } = useAuth();
  const trackerRef = useRef<StudySessionTracker | null>(null);
  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId) return;
    let tracker: StudySessionTracker;
    try {
      tracker = createStudySessionTracker({ userId, section, subjectId: subjectId ?? null });
    } catch {
      // Non-browser environment or invalid options — tracking is best-effort.
      return;
    }
    trackerRef.current = tracker;
    return () => {
      tracker.dispose();
      if (trackerRef.current === tracker) trackerRef.current = null;
    };
  }, [userId, section, subjectId]);

  const recordLearningActivity = useCallback(() => {
    void trackerRef.current?.recordLearningActivity().catch(() => undefined);
  }, []);

  return recordLearningActivity;
}

import type { AssessmentAttempt, QuizQuestion } from "@/types/assessment";
import type { FlashcardDeck } from "@/types/flashcard";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";

/**
 * Durable study data.
 *
 * LocalStorage remains the offline cache, but signed-in users also write to the
 * existing Supabase tables (`quiz_attempts`, `quiz_responses`,
 * `flashcard_decks`, `flashcards`) so results survive a device or browser
 * reset and CPIE can read them server-side.
 *
 * Every function is best-effort and never throws into the UI.
 */

async function currentUserId(): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user?.id ?? null;
  } catch {
    return null;
  }
}

function safeErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Persist a completed quiz attempt and its per-question responses. */
export async function persistQuizAttempt(
  attempt: AssessmentAttempt,
  questions?: QuizQuestion[]
): Promise<boolean> {
  const userId = await currentUserId();
  if (!userId) return false;

  const attemptId = crypto.randomUUID();
  try {
    const { error: attemptError } = await supabase.from("quiz_attempts").insert({
      id: attemptId,
      user_id: userId,
      subject_id: attempt.subjectId || "general",
      assessment_id: attempt.assessmentId,
      score: attempt.score,
      total_questions: attempt.total,
      completed_at: attempt.completedAt,
      metadata: {
        localAttemptId: attempt.id,
        weakTopics: attempt.weakTopics,
        topicAccuracy: attempt.topicAccuracy ?? {},
        subjectTitle: attempt.subjectTitle ?? "",
        feedbackSummary: attempt.feedbackSummary,
        timeSpentSeconds: attempt.timeSpentSeconds ?? null,
        mode: attempt.mode ?? null,
      },
    });
    if (attemptError) {
      console.warn("Could not persist quiz attempt:", attemptError.message);
      return false;
    }

    const byQuestionId = new Map((questions ?? []).map((question) => [question.id, question]));
    const responses = Object.entries(attempt.responses ?? {}).map(([questionId, selectedChoice]) => {
      const question = byQuestionId.get(questionId);
      let isCorrect = false;
      if (question) {
        if (question.questionType === "long_form") {
          const explanation = attempt.explainSubmissions?.[questionId];
          isCorrect = (explanation?.score ?? 0) >= 60;
        } else {
          isCorrect = selectedChoice === question.answerKey;
        }
      }
      return {
        attempt_id: attemptId,
        user_id: userId,
        question_id: questionId,
        selected_choice: Number.isInteger(selectedChoice) ? selectedChoice : null,
        is_correct: isCorrect,
        confidence: attempt.confidences?.[questionId] ?? null,
      };
    });

    if (responses.length > 0) {
      const { error: responseError } = await supabase.from("quiz_responses").insert(responses);
      if (responseError) console.warn("Could not persist quiz responses:", responseError.message);
    }
    return true;
  } catch (error) {
    console.warn("Quiz persistence failed:", safeErrorMessage(error));
    return false;
  }
}

/** Persist a flashcard deck and all of its cards. */
export async function persistFlashcardDeck(deck: FlashcardDeck): Promise<boolean> {
  const userId = await currentUserId();
  if (!userId) return false;

  try {
    const { error: deckError } = await supabase.from("flashcard_decks").upsert(
      {
        id: deck.id,
        user_id: userId,
        subject_id: deck.subjectId || "general",
        title: deck.title,
        description: deck.description,
        created_at: deck.createdAt,
      },
      { onConflict: "id" }
    );
    if (deckError) {
      console.warn("Could not persist flashcard deck:", deckError.message);
      return false;
    }

    const cards = deck.cards.map((card, ordinal) => ({
      id: card.id,
      deck_id: deck.id,
      user_id: userId,
      topic: card.topic ?? null,
      front: card.front,
      back: card.back,
      explanation: card.explanation ?? null,
      source_note: card.sourceNote ?? null,
      ordinal,
    }));
    if (cards.length > 0) {
      const { error: cardError } = await supabase
        .from("flashcards")
        .upsert(cards, { onConflict: "id" });
      if (cardError) {
        console.warn("Could not persist flashcards:", cardError.message);
        return false;
      }
    }

    const keepIds = new Set(cards.map((card) => card.id));
    const { data: existing } = await supabase
      .from("flashcards")
      .select("id")
      .eq("user_id", userId)
      .eq("deck_id", deck.id);
    const stale = (existing ?? []).map((row) => row.id).filter((id) => !keepIds.has(id));
    if (stale.length > 0) {
      await supabase.from("flashcards").delete().eq("user_id", userId).in("id", stale);
    }
    return true;
  } catch (error) {
    console.warn("Flashcard persistence failed:", safeErrorMessage(error));
    return false;
  }
}

/** Delete a deck remotely (cards cascade). */
export async function deleteFlashcardDeckRemote(deckId: string): Promise<void> {
  const userId = await currentUserId();
  if (!userId) return;
  try {
    const { error } = await supabase
      .from("flashcard_decks")
      .delete()
      .eq("user_id", userId)
      .eq("id", deckId);
    if (error) console.warn("Could not delete flashcard deck:", error.message);
  } catch (error) {
    console.warn("Flashcard deletion failed:", safeErrorMessage(error));
  }
}

/* ─── Cross-device reads ───────────────────────────────────────────────────
 * Write-side persistence above is not enough for sync: a deck or attempt
 * created on another device must also be *readable* here. These readers map
 * Supabase rows back into the local store shapes. They never overwrite a
 * local record with the same id (local data may carry ratings/mastery that
 * the remote tables do not store) — merging missing rows is the caller's job.
 */

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function asTopicAccuracy(value: unknown): Record<string, number> {
  const result: Record<string, number> = {};
  for (const [key, raw] of Object.entries(asRecord(value))) {
    if (typeof raw === "number" && Number.isFinite(raw)) result[key] = raw;
  }
  return result;
}

interface RemoteDeckRow {
  id: string;
  subject_id: string | null;
  title: string | null;
  description: string | null;
  created_at: string | null;
}

interface RemoteCardRow {
  id: string;
  deck_id: string;
  topic: string | null;
  front: string;
  back: string;
  explanation: string | null;
  source_note: string | null;
  ordinal: number | null;
}

/** Fetch every flashcard deck + card owned by the signed-in user. */
export async function fetchRemoteFlashcardDecks(): Promise<FlashcardDeck[]> {
  const userId = await currentUserId();
  if (!userId) return [];
  try {
    const [decksResult, cardsResult] = await Promise.all([
      supabase
        .from("flashcard_decks")
        .select("id,subject_id,title,description,created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
      supabase
        .from("flashcards")
        .select("id,deck_id,topic,front,back,explanation,source_note,ordinal")
        .eq("user_id", userId)
        .order("ordinal", { ascending: true }),
    ]);
    if (decksResult.error) {
      console.warn("Could not fetch remote decks:", decksResult.error.message);
      return [];
    }
    if (cardsResult.error) {
      console.warn("Could not fetch remote cards:", cardsResult.error.message);
      return [];
    }

    const cardsByDeck = new Map<string, RemoteCardRow[]>();
    for (const card of (cardsResult.data ?? []) as RemoteCardRow[]) {
      const list = cardsByDeck.get(card.deck_id) ?? [];
      list.push(card);
      cardsByDeck.set(card.deck_id, list);
    }

    return ((decksResult.data ?? []) as RemoteDeckRow[]).map((deck) => {
      const cards = (cardsByDeck.get(deck.id) ?? []).map((card) => ({
        id: card.id,
        deckId: deck.id,
        topic: card.topic ?? "",
        front: card.front,
        back: card.back,
        ...(card.explanation ? { explanation: card.explanation } : {}),
        ...(card.source_note ? { sourceNote: card.source_note } : {}),
      }));
      return {
        id: deck.id,
        // Remote rows do not store the subject title; callers resolve it from
        // the synced subjects list.
        subjectId: deck.subject_id && deck.subject_id !== "general" ? deck.subject_id : "",
        subjectTitle: "",
        title: deck.title ?? "Untitled deck",
        description: deck.description ?? "",
        cardCount: cards.length,
        cards,
        source: "custom" as const,
        createdAt: deck.created_at ?? new Date().toISOString(),
      };
    });
  } catch (error) {
    console.warn("Remote deck fetch failed:", safeErrorMessage(error));
    return [];
  }
}

interface RemoteAttemptRow {
  id: string;
  assessment_id: string | null;
  subject_id: string | null;
  score: number | null;
  total_questions: number | null;
  completed_at: string | null;
  metadata: Record<string, unknown> | null;
}

/** Fetch the signed-in user's quiz attempts (newest first). */
export async function fetchRemoteQuizAttempts(): Promise<AssessmentAttempt[]> {
  const userId = await currentUserId();
  if (!userId) return [];
  try {
    const { data, error } = await supabase
      .from("quiz_attempts")
      .select("id,assessment_id,subject_id,score,total_questions,completed_at,metadata")
      .eq("user_id", userId)
      .order("completed_at", { ascending: false })
      .limit(200);
    if (error) {
      console.warn("Could not fetch remote quiz attempts:", error.message);
      return [];
    }

    const attempts: AssessmentAttempt[] = [];
    for (const row of (data ?? []) as RemoteAttemptRow[]) {
      if (!row.completed_at || typeof row.score !== "number" || !Number.isFinite(row.score)) continue;
      const metadata = asRecord(row.metadata);
      attempts.push({
        id: typeof metadata.localAttemptId === "string" ? metadata.localAttemptId : row.id,
        assessmentId: row.assessment_id ?? "",
        userId,
        responses: {},
        score: row.score,
        total: typeof row.total_questions === "number" ? row.total_questions : 0,
        weakTopics: asStringArray(metadata.weakTopics),
        feedbackSummary: typeof metadata.feedbackSummary === "string" ? metadata.feedbackSummary : "",
        completedAt: row.completed_at,
        topicAccuracy: asTopicAccuracy(metadata.topicAccuracy),
        ...(row.subject_id && row.subject_id !== "general" ? { subjectId: row.subject_id } : {}),
        ...(typeof metadata.subjectTitle === "string" && metadata.subjectTitle.trim()
          ? { subjectTitle: metadata.subjectTitle.trim() }
          : {}),
        ...(typeof metadata.timeSpentSeconds === "number" ? { timeSpentSeconds: metadata.timeSpentSeconds } : {}),
      });
    }
    return attempts;
  } catch (error) {
    console.warn("Remote attempt fetch failed:", safeErrorMessage(error));
    return [];
  }
}

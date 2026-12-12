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

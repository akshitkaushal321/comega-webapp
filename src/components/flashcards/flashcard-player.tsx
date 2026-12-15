"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  RotateCcw,
  Shuffle,
  Sparkles,
  Award,
  ChevronLeft,
  ChevronRight,
  Keyboard,
  ClipboardCheck,
} from "lucide-react";
import type { FlashcardDeck, FlashcardConfidence } from "@/types/flashcard";
import { rateFlashcard } from "@/lib/flashcards/flashcard-store";

interface FlashcardPlayerProps {
  deck: FlashcardDeck;
  onDeckUpdated?: (updatedDeck: FlashcardDeck) => void;
}

const RATING_HINTS: Record<FlashcardConfidence, { label: string; key: string; className: string }> = {
  hard: { label: "Hard", key: "1", className: "border-[#E05252]/25 bg-[#E05252]/10 text-[#F87171] hover:bg-[#E05252]/20" },
  good: { label: "Good", key: "2", className: "border-[#E8C65A]/25 bg-[#E8C65A]/10 text-[#E8C65A] hover:bg-[#E8C65A]/20" },
  easy: { label: "Easy", key: "3", className: "border-[#55C98A]/25 bg-[#55C98A]/10 text-[#55C98A] hover:bg-[#55C98A]/20" },
};

export function FlashcardPlayer({ deck, onDeckUpdated }: FlashcardPlayerProps) {
  const [currentIdx, setCurrentIdx] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [activeDeck, setActiveDeck] = useState(deck);
  const [sessionCompleted, setSessionCompleted] = useState(false);
  const [ratings, setRatings] = useState<Record<string, FlashcardConfidence>>({});
  const [order, setOrder] = useState<number[]>(() => activeDeck.cards.map((_, index) => index));

  const total = activeDeck.cards.length;
  const card = useMemo(
    () => activeDeck.cards[order[currentIdx]] ?? activeDeck.cards[currentIdx],
    [activeDeck.cards, order, currentIdx]
  );

  const handleFlip = useCallback(() => setIsFlipped((previous) => !previous), []);

  const handleNext = useCallback(() => {
    if (currentIdx < total - 1) {
      setCurrentIdx((previous) => previous + 1);
      setIsFlipped(false);
    } else {
      setSessionCompleted(true);
    }
  }, [currentIdx, total]);

  const handlePrevious = useCallback(() => {
    if (currentIdx > 0) {
      setCurrentIdx((previous) => previous - 1);
      setIsFlipped(false);
    }
  }, [currentIdx]);

  const handleRate = useCallback(
    (confidence: FlashcardConfidence) => {
      if (!card) return;
      setRatings((previous) => ({ ...previous, [card.id]: confidence }));
      const updated = rateFlashcard(activeDeck.id, card.id, confidence);
      if (updated) {
        setActiveDeck(updated);
        onDeckUpdated?.(updated);
      }
      handleNext();
    },
    [card, activeDeck.id, onDeckUpdated, handleNext]
  );

  const handleShuffle = useCallback(() => {
    const next = [...order];
    for (let index = next.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(Math.random() * (index + 1));
      [next[index], next[swap]] = [next[swap], next[index]];
    }
    setOrder(next);
    setCurrentIdx(0);
    setIsFlipped(false);
  }, [order]);

  // Keyboard navigation — ignore keys aimed at buttons/links so pressing Space
  // or Enter on a focused control never double-fires the flip.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (sessionCompleted || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.closest("button, a, [role='button']"))
      ) {
        return;
      }

      if (event.code === "Space" || event.key === "Enter") {
        event.preventDefault();
        handleFlip();
      } else if (event.code === "ArrowRight") {
        event.preventDefault();
        handleNext();
      } else if (event.code === "ArrowLeft") {
        event.preventDefault();
        handlePrevious();
      } else if (isFlipped && ["1", "2", "3"].includes(event.key)) {
        event.preventDefault();
        handleRate((["hard", "good", "easy"] as const)[Number(event.key) - 1]);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleFlip, handleNext, handlePrevious, handleRate, isFlipped, sessionCompleted]);

  const handleRestart = () => {
    setCurrentIdx(0);
    setIsFlipped(false);
    setSessionCompleted(false);
    setRatings({});
    setOrder(activeDeck.cards.map((_, index) => index));
  };

  const progress = total ? Math.round(((currentIdx + 1) / total) * 100) : 0;
  const ratedCount = Object.keys(ratings).length;

  if (sessionCompleted) {
    const values = Object.values(ratings);
    const easyCount = values.filter((rating) => rating === "easy").length;
    const goodCount = values.filter((rating) => rating === "good").length;
    const hardCount = values.filter((rating) => rating === "hard").length;
    const sessionMastery = values.length ? Math.round(((easyCount + goodCount) / values.length) * 100) : 0;

    return (
      <div className="mx-auto max-w-xl space-y-5 px-1 pt-4 text-center font-sans animate-gemini-in">
        <div className="space-y-5 rounded-[18px] border border-white/[0.08] bg-[var(--card-bg)] p-6 backdrop-blur-md shadow-xl sm:p-8">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-full border border-[#55C98A]/20 bg-[#55C98A]/10">
            <Award className="h-7 w-7 text-[#55C98A]" />
          </div>
          <div className="space-y-1">
            <h2 className="text-[22px] font-semibold tracking-tight text-[#E5E5E5]">Deck completed!</h2>
            <p className="text-[13px] text-[#A1A1AA]">
              You reviewed <span className="font-medium text-white">{total} cards</span> in {activeDeck.title}.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {(["hard", "good", "easy"] as const).map((rating) => (
              <div key={rating} className="rounded-[12px] border border-white/[0.06] bg-[var(--card-surface)] p-3.5">
                <div className={`text-[10px] font-semibold uppercase tracking-wider ${rating === "hard" ? "text-[#E05252]" : rating === "good" ? "text-[#E8C65A]" : "text-[#55C98A]"}`}>
                  {RATING_HINTS[rating].label}
                </div>
                <div className="mt-1 text-[20px] font-semibold tabular-nums text-white">
                  {rating === "hard" ? hardCount : rating === "good" ? goodCount : easyCount}
                </div>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between gap-4 rounded-[12px] border border-white/[0.06] bg-[var(--card-bg)] p-4 text-left">
            <div>
              <div className="text-[12px] text-[#A1A1AA]">Session mastery rate</div>
              <div className="mt-0.5 text-[12px] text-[#8E8E9E]">Recorded to your CPIE profile</div>
            </div>
            <div className="text-[26px] font-bold tabular-nums text-[#579BFF]">{sessionMastery}%</div>
          </div>
          <div className="flex flex-col gap-2.5 pt-1 sm:flex-row">
            <button
              onClick={handleRestart}
              className="flex h-11 flex-1 items-center justify-center gap-2 rounded-[10px] bg-white/[0.08] text-[13px] font-medium text-[#E5E5E5] transition-colors hover:bg-white/[0.14]"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Practice again
            </button>
            <Link
              href="/flashcards"
              className="flex h-11 flex-1 items-center justify-center rounded-[10px] bg-[#E5E5E5] text-[13px] font-semibold text-[#121212] shadow-sm transition-colors hover:bg-white"
            >
              Back to flashcards
            </Link>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Link
              href={`/assessment?subjectId=${encodeURIComponent(activeDeck.subjectId || "")}`}
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-white/[0.08] bg-white/[0.04] px-3.5 py-2 text-[13px] font-medium text-[#E5E5E5] transition-colors hover:bg-white/[0.08]"
            >
              <ClipboardCheck className="h-3.5 w-3.5 text-[#579BFF]" /> Test yourself with a quiz
            </Link>
            <Link
              href={`/tutor?topic=${encodeURIComponent(activeDeck.title)}`}
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#579BFF]/25 bg-[#579BFF]/10 px-3.5 py-2 text-[13px] font-medium text-[#8FBEFF] transition-colors hover:bg-[#579BFF]/20"
            >
              <Sparkles className="h-3.5 w-3.5" /> Ask Tutor about this deck
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!card) {
    return (
      <div className="mx-auto max-w-xl space-y-4 pt-8 text-center font-sans">
        <h2 className="text-[18px] font-semibold text-[#E5E5E5]">No cards in this deck</h2>
        <Link href="/flashcards" className="inline-flex items-center gap-1.5 text-[13px] text-[#579BFF] hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" /> Return to flashcards
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 font-sans animate-gemini-in">
      {/* ── Top bar ── */}
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
        <Link
          href="/flashcards"
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#A1A1AA] transition-colors hover:text-[#E5E5E5]"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Exit
        </Link>
        <div className="flex items-center gap-2">
          <span className="rounded-[7px] border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 text-[12px] font-medium tabular-nums text-[#E5E5E5]">
            Card {currentIdx + 1} of {total}
          </span>
          <button
            type="button"
            onClick={handleShuffle}
            aria-label="Shuffle cards"
            title="Shuffle cards"
            className="grid h-8 w-8 place-items-center rounded-[8px] border border-white/[0.08] bg-white/[0.04] text-[#A1A1AA] transition-colors hover:bg-white/[0.09] hover:text-white"
          >
            <Shuffle className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* ── Progress ── */}
      <div className="space-y-1.5">
        <div className="h-1.5 w-full overflow-hidden rounded-full border border-white/[0.08] bg-[var(--card-surface)">
          <div
            className="h-full rounded-full bg-[#579BFF] transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className="flex justify-between text-[10.5px] text-[#71717A]">
          <span>{progress}% complete</span>
          <span>{ratedCount} of {total} rated</span>
        </div>
      </div>

      {/* ── Flip card ── */}
      <button
        type="button"
        onClick={handleFlip}
        aria-label={isFlipped ? "Show question" : "Show answer"}
        className="block min-h-[260px] w-full cursor-pointer rounded-[16px] text-left perspective-[1200px] transition-transform duration-200 active:scale-[0.995] sm:min-h-[300px]"
      >
        <span
          className="relative block h-full min-h-[260px] w-full rounded-[16px] border border-white/[0.09] bg-[var(--card-bg)] shadow-xl shadow-black/30 transition-transform duration-500 sm:min-h-[300px]"
          style={{
            transformStyle: "preserve-3d",
            transform: isFlipped ? "rotateY(180deg)" : "rotateY(0deg)",
            transition: "transform 0.45s cubic-bezier(0.16, 1, 0.3, 1)",
          }}
        >
          {/* Front */}
          <span
            className="absolute inset-0 flex flex-col rounded-[16px] bg-[var(--card-bg)] p-5 backdrop-blur-md sm:p-8"
            style={{ backfaceVisibility: "hidden" }}
          >
            <span className="flex items-start justify-between gap-3">
              <span className="max-w-[70%] truncate rounded-[6px] border border-[#579BFF]/25 bg-[#579BFF]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#8FC0FF]">
                {card.topic}
              </span>
              <span className="flex shrink-0 items-center gap-1 text-[10.5px] text-[#8E8E9E]">
                <Sparkles className="h-3 w-3" /> Question
              </span>
            </span>
            <span className="my-auto block py-6 break-words text-center text-[17px] font-medium leading-relaxed text-[#F4F4F5] sm:text-[21px]">
              {card.front}
            </span>
          </span>

          {/* Back */}
          <span
            className="absolute inset-0 flex flex-col rounded-[16px] bg-[var(--card-bg)] p-5 backdrop-blur-md sm:p-8"
            style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}
          >
            <span className="flex min-w-0 items-center justify-between gap-2">
              <span className="shrink-0 rounded-[6px] border border-[#55C98A]/25 bg-[#55C98A]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#55C98A]">
                Answer
              </span>
              <span className="min-w-0 truncate text-[10.5px] text-[#8E8E9E]">
                {card.sourceNote}
              </span>
            </span>
            <span className="my-auto block space-y-3 py-4">
              <span className="block break-words text-center text-[15px] font-medium leading-relaxed text-white sm:text-[18px]">
                {card.back}
              </span>
              {card.explanation && (
                <span className="block rounded-[10px] border border-white/[0.06] bg-[var(--card-surface)] p-3 text-center text-[12px] leading-relaxed text-[#D1D5DB]">
                  {card.explanation}
                </span>
              )}
            </span>
          </span>
        </span>
      </button>

      {/* ── Hint ── */}
      {!isFlipped && (
        <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#8E8E9E]">
          <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
          Tap the card or press
          <kbd className="rounded border border-white/[0.12] bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-semibold text-white">Space</kbd>
          to flip
        </div>
      )}

      {/* ── Controls ── */}
      {isFlipped ? (
        <div className="space-y-2 animate-gemini-in">
          {card.sourceUrl && /^https?:\/\//.test(card.sourceUrl) && (
            <a
              href={card.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mx-auto flex w-fit items-center gap-1 text-[11px] text-[#A78BFA] hover:underline"
            >
              View source ↗
            </a>
          )}
          <p className="text-center text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
            How well did you know this?
          </p>
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(RATING_HINTS) as FlashcardConfidence[]).map((rating) => (
              <button
                key={rating}
                type="button"
                onClick={() => handleRate(rating)}
                className={`flex h-12 flex-col items-center justify-center gap-0.5 rounded-[11px] border text-[12.5px] font-semibold transition-all active:scale-[0.98] ${RATING_HINTS[rating].className}`}
              >
                {RATING_HINTS[rating].label}
                <span className="text-[9px] font-normal opacity-70">Press {RATING_HINTS[rating].key}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handlePrevious}
            disabled={currentIdx === 0}
            className="inline-flex h-11 items-center justify-center gap-1 rounded-[10px] border border-white/[0.08] bg-white/[0.03] text-[12.5px] font-medium text-[#C4C4CA] transition-colors hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ChevronLeft className="h-4 w-4" /> Previous
          </button>
          <button
            type="button"
            onClick={handleFlip}
            className="h-11 rounded-[10px] bg-[#E5E5E5] px-5 text-[12.5px] font-semibold text-[#121212] shadow-sm transition-all hover:bg-white active:scale-[0.98]"
          >
            Flip card
          </button>
          <button
            type="button"
            onClick={handleNext}
            className="inline-flex h-11 items-center justify-center gap-1 rounded-[10px] border border-[#579BFF]/20 bg-[#579BFF]/10 text-[12.5px] font-semibold text-[#8FC0FF] transition-colors hover:bg-[#579BFF]/20"
          >
            {currentIdx === total - 1 ? "Finish" : "Next"} <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}

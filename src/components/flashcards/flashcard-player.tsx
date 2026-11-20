"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  RotateCcw,
  Sparkles,
  Award,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import type { FlashcardDeck, FlashcardConfidence } from "@/types/flashcard";
import { rateFlashcard } from "@/lib/flashcards/flashcard-store";

interface FlashcardPlayerProps {
  deck: FlashcardDeck;
  onDeckUpdated?: (updatedDeck: FlashcardDeck) => void;
}

export function FlashcardPlayer({ deck, onDeckUpdated }: FlashcardPlayerProps) {
  const [currentIdx, setCurrentIdx] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [activeDeck, setActiveDeck] = useState(deck);
  const [sessionCompleted, setSessionCompleted] = useState(false);
  const [ratings, setRatings] = useState<Record<string, FlashcardConfidence>>({});

  const card = activeDeck.cards[currentIdx];
  const total = activeDeck.cards.length;

  const handleFlip = useCallback(() => {
    setIsFlipped((prev) => !prev);
  }, []);

  const handleNext = useCallback(() => {
    if (currentIdx < total - 1) {
      setCurrentIdx((prev) => prev + 1);
      setIsFlipped(false);
    } else {
      setSessionCompleted(true);
    }
  }, [currentIdx, total]);

  const handlePrevious = useCallback(() => {
    if (currentIdx > 0) {
      setCurrentIdx((prev) => prev - 1);
      setIsFlipped(false);
    }
  }, [currentIdx]);

  const handleRate = useCallback(
    (confidence: FlashcardConfidence) => {
      if (!card) return;
      setRatings((prev) => ({ ...prev, [card.id]: confidence }));
      const updated = rateFlashcard(activeDeck.id, card.id, confidence);
      if (updated) {
        setActiveDeck(updated);
        onDeckUpdated?.(updated);
      }
      handleNext();
    },
    [card, activeDeck.id, onDeckUpdated, handleNext]
  );

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (sessionCompleted) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.code === "Space" || e.code === "Enter") {
        e.preventDefault();
        handleFlip();
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        handleNext();
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        handlePrevious();
      } else if (isFlipped) {
        if (e.key === "1") {
          e.preventDefault();
          handleRate("hard");
        } else if (e.key === "2") {
          e.preventDefault();
          handleRate("good");
        } else if (e.key === "3") {
          e.preventDefault();
          handleRate("easy");
        }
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
  };

  // Completion Screen
  if (sessionCompleted) {
    const ratedCount = Object.keys(ratings).length;
    const easyCount = Object.values(ratings).filter((r) => r === "easy").length;
    const goodCount = Object.values(ratings).filter((r) => r === "good").length;
    const hardCount = Object.values(ratings).filter((r) => r === "hard").length;
    const sessionMastery = ratedCount > 0 ? Math.round(((easyCount + goodCount) / ratedCount) * 100) : 0;

    return (
      <div className="max-w-xl mx-auto space-y-6 pt-4 text-center font-sans animate-gemini-in">
        <div className="p-8 rounded-[var(--radius-card-outer)] bg-[#242424]/75 backdrop-blur-md border border-white/[0.08] space-y-5 shadow-lg">
          <div className="w-14 h-14 mx-auto rounded-full bg-[#55C98A]/10 border border-[#55C98A]/20 flex items-center justify-center">
            <Award className="w-7 h-7 text-[#55C98A]" />
          </div>

          <div className="space-y-1">
            <h2 className="text-[22px] font-semibold text-[#E5E5E5] tracking-tight">
              Deck Completed!
            </h2>
            <p className="text-[14px] text-[#A1A1AA]">
              You reviewed {total} flashcards in <span className="text-white font-medium">{activeDeck.title}</span>.
            </p>
          </div>

          {/* Stats Bar */}
          <div className="grid grid-cols-3 gap-2.5 pt-2">
            <div className="p-3.5 rounded-[12px] bg-[#181818]/80 border border-white/[0.06]">
              <div className="text-[11px] font-medium text-[#E05252] uppercase tracking-wider">Hard</div>
              <div className="text-[20px] font-semibold text-white mt-1">{hardCount}</div>
            </div>
            <div className="p-3.5 rounded-[12px] bg-[#181818]/80 border border-white/[0.06]">
              <div className="text-[11px] font-medium text-[#E8C65A] uppercase tracking-wider">Good</div>
              <div className="text-[20px] font-semibold text-white mt-1">{goodCount}</div>
            </div>
            <div className="p-3.5 rounded-[12px] bg-[#181818]/80 border border-white/[0.06]">
              <div className="text-[11px] font-medium text-[#55C98A] uppercase tracking-wider">Easy</div>
              <div className="text-[20px] font-semibold text-white mt-1">{easyCount}</div>
            </div>
          </div>

          {/* Mastery Rate */}
          <div className="p-4 rounded-[12px] bg-[#181818]/60 border border-white/[0.06] flex items-center justify-between text-left">
            <div>
              <div className="text-[12px] text-[#A1A1AA]">Session Mastery Rate</div>
              <div className="text-[13px] text-[#E5E5E5] font-medium mt-0.5">Recorded to your CPIE profile</div>
            </div>
            <div className="text-[26px] font-bold text-[#579BFF] tabular-nums">
              {sessionMastery}%
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <button
              onClick={handleRestart}
              className="flex-1 h-11 rounded-[10px] bg-white/[0.08] hover:bg-white/[0.14] text-[#E5E5E5] text-[13px] font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Practice Again
            </button>
            <Link
              href="/flashcards"
              className="flex-1 h-11 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[#121212] text-[13px] font-medium flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              Back to Flashcards Hub
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!card) {
    return (
      <div className="max-w-xl mx-auto space-y-4 pt-8 text-center font-sans">
        <h2 className="text-[18px] font-semibold text-[#E5E5E5]">No cards in this deck</h2>
        <Link href="/flashcards" className="inline-flex items-center gap-1.5 text-[13px] text-[#579BFF] hover:underline">
          <ArrowLeft className="w-3.5 h-3.5" /> Return to Flashcards
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-4 font-sans animate-gemini-in select-none">
      {/* ── Top Bar Navigation ── */}
      <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
        <Link
          href="/flashcards"
          className="inline-flex items-center gap-1.5 text-[13px] text-[#A1A1AA] hover:text-[#E5E5E5] transition-colors font-medium"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Exit
        </Link>

        <div className="text-[12px] font-medium text-[#E5E5E5] bg-white/[0.04] px-2.5 py-1 rounded-[6px] border border-white/[0.08] tabular-nums">
          Card {currentIdx + 1} of {total}
        </div>
      </div>

      {/* ── Progress Bar ── */}
      <div className="w-full bg-[#181818] h-1.5 rounded-full overflow-hidden border border-white/[0.08]">
        <div
          className="h-full bg-[#579BFF] transition-all duration-300 rounded-full"
          style={{ width: `${((currentIdx + 1) / total) * 100}%` }}
        />
      </div>

      {/* ── 3D Flip Card Container ── */}
      <div
        onClick={handleFlip}
        className="w-full min-h-[340px] sm:min-h-[380px] cursor-pointer rounded-[var(--radius-card-outer)] perspective-[1000px] relative transition-transform duration-200 active:scale-[0.995]"
      >
        <div
          className={`w-full h-full min-h-[340px] sm:min-h-[380px] rounded-[var(--radius-card-outer)] transition-transform duration-500 transform-style-3d border border-white/[0.08] shadow-lg relative ${
            isFlipped ? "rotate-y-180" : ""
          }`}
          style={{
            transformStyle: "preserve-3d",
            transform: isFlipped ? "rotateY(180deg)" : "rotateY(0deg)",
            transition: "transform 0.45s cubic-bezier(0.16, 1, 0.3, 1)",
          }}
        >
          {/* ── FRONT SIDE ── */}
          <div
            className="absolute inset-0 w-full h-full p-6 sm:p-8 rounded-[var(--radius-card-outer)] bg-[#242424]/85 backdrop-blur-md flex flex-col justify-between"
            style={{ backfaceVisibility: "hidden" }}
          >
            <div className="flex items-center justify-between">
              <span className="px-2.5 py-0.5 rounded-[6px] bg-[#579BFF]/10 border border-[#579BFF]/25 text-[11px] font-medium text-[#579BFF] uppercase tracking-wider">
                {card.topic}
              </span>
              <span className="text-[11px] text-[#71717A] flex items-center gap-1 font-normal">
                <Sparkles className="w-3 h-3 text-[#A1A1AA]" />
                Question
              </span>
            </div>

            <div className="my-auto py-6">
              <h2 className="text-[18px] sm:text-[22px] font-medium text-[#E5E5E5] leading-relaxed text-center">
                {card.front}
              </h2>
            </div>

            <div className="flex items-center justify-center text-[12px] text-[#A1A1AA] gap-2 pt-2 border-t border-white/[0.06]">
              <span>Click or press</span>
              <kbd className="px-2 py-0.5 text-[11px] font-semibold bg-white/[0.08] border border-white/[0.12] rounded text-white shadow-sm">
                Space
              </kbd>
              <span>to flip card</span>
            </div>
          </div>

          {/* ── BACK SIDE (Answer) ── */}
          <div
            className="absolute inset-0 w-full h-full p-6 sm:p-8 rounded-[var(--radius-card-outer)] bg-[#222228]/95 backdrop-blur-md flex flex-col justify-between"
            style={{
              backfaceVisibility: "hidden",
              transform: "rotateY(180deg)",
            }}
          >
            <div className="flex items-center justify-between">
              <span className="px-2.5 py-0.5 rounded-[6px] bg-[#55C98A]/10 border border-[#55C98A]/25 text-[11px] font-medium text-[#55C98A] uppercase tracking-wider">
                Answer
              </span>
              {card.sourceNote && (
                <span className="text-[11px] text-[#A1A1AA] truncate max-w-[200px]">
                  {card.sourceNote}
                </span>
              )}
            </div>

            <div className="my-auto py-4 space-y-3">
              <p className="text-[16px] sm:text-[18px] font-medium text-[#FFFFFF] leading-relaxed text-center">
                {card.back}
              </p>
              {card.explanation && (
                <div className="p-3 rounded-[10px] bg-[#181818]/60 border border-white/[0.06] text-[12px] text-[#D1D5DB] leading-normal text-center">
                  {card.explanation}
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between text-[11px] text-[#71717A]">
              <span>Rate below to record to CPIE</span>
              <span>Flip back anytime</span>
            </div>
          </div>
        </div>
      </div>

      {/* ── Action Controls ── */}
      {isFlipped ? (
        /* SRS Rating Buttons */
        <div className="space-y-2 pt-1 animate-gemini-in">
          <div className="text-[11px] text-center uppercase tracking-wider text-[#A1A1AA] font-medium">
            How well did you know this?
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <button
              onClick={() => handleRate("hard")}
              className="p-3 rounded-[10px] bg-[#E05252]/10 hover:bg-[#E05252]/20 border border-[#E05252]/25 text-[#E05252] text-[13px] font-medium flex flex-col items-center gap-1 transition-all active:scale-[0.98] cursor-pointer"
            >
              <span className="font-semibold">Hard</span>
              <span className="text-[10px] opacity-75">Press 1</span>
            </button>
            <button
              onClick={() => handleRate("good")}
              className="p-3 rounded-[10px] bg-[#E8C65A]/10 hover:bg-[#E8C65A]/20 border border-[#E8C65A]/25 text-[#E8C65A] text-[13px] font-medium flex flex-col items-center gap-1 transition-all active:scale-[0.98] cursor-pointer"
            >
              <span className="font-semibold">Good</span>
              <span className="text-[10px] opacity-75">Press 2</span>
            </button>
            <button
              onClick={() => handleRate("easy")}
              className="p-3 rounded-[10px] bg-[#55C98A]/10 hover:bg-[#55C98A]/20 border border-[#55C98A]/25 text-[#55C98A] text-[13px] font-medium flex flex-col items-center gap-1 transition-all active:scale-[0.98] cursor-pointer"
            >
              <span className="font-semibold">Easy</span>
              <span className="text-[10px] opacity-75">Press 3</span>
            </button>
          </div>
        </div>
      ) : (
        /* Flip & Next Nav */
        <div className="flex items-center justify-between pt-2">
          <button
            onClick={handlePrevious}
            disabled={currentIdx === 0}
            className="inline-flex items-center gap-1 text-[13px] text-[#A1A1AA] hover:text-[#E5E5E5] disabled:opacity-30 transition-colors px-3 py-1.5 cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-4 h-4" />
            Previous
          </button>

          <button
            onClick={handleFlip}
            className="px-5 py-2 rounded-[8px] bg-white/[0.08] hover:bg-white/[0.12] text-[#E5E5E5] text-[13px] font-medium border border-white/[0.1] transition-all cursor-pointer shadow-sm active:scale-[0.98]"
          >
            Flip Card
          </button>

          <button
            onClick={handleNext}
            className="inline-flex items-center gap-1 text-[13px] text-[#579BFF] hover:text-[#7EB5FF] transition-colors px-3 py-1.5 cursor-pointer font-medium"
          >
            {currentIdx === total - 1 ? "Finish" : "Next"}
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}

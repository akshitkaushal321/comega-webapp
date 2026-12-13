"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageTransition } from "@/components/layout/page-transition";
import { FlashcardPlayer } from "@/components/flashcards/flashcard-player";
import { getFlashcardDeckById } from "@/lib/flashcards/flashcard-store";
import type { FlashcardDeck } from "@/types/flashcard";

export default function FlashcardStudySessionPage() {
  const params = useParams();
  const deckId = (params?.deckId as string) || "";
  const [deck, setDeck] = useState<FlashcardDeck | null>(() => {
    if (!deckId) return null;
    return getFlashcardDeckById(deckId) ?? null;
  });

  useEffect(() => {
    const handleUpdate = () => {
      if (deckId) {
        setDeck(getFlashcardDeckById(deckId) ?? null);
      }
    };
    window.addEventListener("comega_flashcards_updated", handleUpdate);
    return () => window.removeEventListener("comega_flashcards_updated", handleUpdate);
  }, [deckId]);

  if (!deck) {
    return (
      <div className="max-w-xl mx-auto space-y-4 pt-12 text-center font-sans">
        <h2 className="text-[20px] font-semibold text-[#E5E5E5]">Flashcard Deck Not Found</h2>
        <p className="text-[13px] text-[#A1A1AA]">
          The requested deck could not be loaded or has been deleted.
        </p>
        <Link
          href="/flashcards"
          className="inline-flex items-center gap-1.5 text-[13px] text-[#579BFF] hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Flashcards Hub
        </Link>
      </div>
    );
  }

  return (
    <PageTransition>
      <div className="app-page workspace-jet-page font-sans max-w-4xl pt-2">
        <FlashcardPlayer deck={deck} />
      </div>
    </PageTransition>
  );
}

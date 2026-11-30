export type FlashcardConfidence = "hard" | "good" | "easy";

export interface Flashcard {
  id: string;
  deckId: string;
  topic: string;
  front: string;
  back: string;
  explanation?: string;
  sourceNote?: string;
  sourceUrl?: string;
  confidence?: FlashcardConfidence;
  lastReviewedAt?: string;
  reviewCount?: number;
}

export interface FlashcardDeck {
  id: string;
  title: string;
  description: string;
  subjectId: string;
  subjectTitle: string;
  cardCount: number;
  cards: Flashcard[];
  source: "cpie_weaknesses" | "subject_notes" | "custom";
  createdAt: string;
  lastStudiedAt?: string;
  masteryScore?: number; // 0 - 100%
}

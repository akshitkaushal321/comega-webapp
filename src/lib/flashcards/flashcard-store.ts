import type { Flashcard, FlashcardDeck, FlashcardConfidence } from "@/types/flashcard";
import { isTemporaryDashboardEnabled, recordTemporaryDashboardEvent } from "@/lib/services/temporary-dashboard";
import { getStoredSubjects } from "@/lib/subject-store";
import { deleteFlashcardDeckRemote, persistFlashcardDeck } from "@/lib/persistence/study-data";

export const FLASHCARD_STORAGE_KEY = "comega_flashcard_decks";

const STARTER_DECKS: FlashcardDeck[] = [
  {
    id: "deck-c-prog-core",
    title: "C Programming: Pointers & Memory",
    description: "Core concepts of pointer arithmetic, dynamic memory allocation, and structs in C.",
    subjectId: "c-programming",
    subjectTitle: "C Programming",
    cardCount: 6,
    source: "subject_notes",
    createdAt: new Date().toISOString(),
    masteryScore: 75,
    cards: [
      {
        id: "c-card-1",
        deckId: "deck-c-prog-core",
        topic: "Pointers & Addresses",
        front: "What does the dereference operator (*) do when applied to a pointer variable in C?",
        back: "It accesses the value stored at the memory address currently held by the pointer.",
        explanation: "If `ptr = &x;`, then `*ptr` directly reads or modifies the value of `x`.",
        sourceNote: "C Memory Basics, Page 4",
        confidence: "good",
      },
      {
        id: "c-card-2",
        deckId: "deck-c-prog-core",
        topic: "Dynamic Memory",
        front: "What is the key difference between malloc() and calloc() in stdlib.h?",
        back: "malloc() allocates uninitialized memory (garbage values), while calloc() allocates and initializes all bytes to zero.",
        explanation: "calloc(n, size) also takes two parameters (element count and size), whereas malloc(bytes) takes total bytes.",
        sourceNote: "Dynamic Memory Allocation, Page 12",
        confidence: "good",
      },
      {
        id: "c-card-3",
        deckId: "deck-c-prog-core",
        topic: "Memory Safety",
        front: "What is a 'dangling pointer' in C and how do you prevent it?",
        back: "A pointer pointing to a memory location that has already been deallocated (freed).",
        explanation: "Prevent it by setting the pointer to NULL immediately after calling free(ptr).",
        sourceNote: "Defensive C Programming, Page 8",
        confidence: "hard",
      },
      {
        id: "c-card-4",
        deckId: "deck-c-prog-core",
        topic: "Pointer Arithmetic",
        front: "If `int *p = 1000` on a 64-bit architecture, what is the value of `p + 1`?",
        back: "1004 (or 1000 + sizeof(int), which is typically 4 bytes).",
        explanation: "Pointer arithmetic scales offsets by the byte size of the pointed-to type, not by single bytes.",
        sourceNote: "Pointers & Arrays, Page 19",
        confidence: "good",
      },
      {
        id: "c-card-5",
        deckId: "deck-c-prog-core",
        topic: "Memory Leak",
        front: "What causes a memory leak in C?",
        back: "Allocating heap memory with malloc/calloc without subsequently calling free() before losing all references to it.",
        explanation: "The OS cannot reclaim this memory for other allocations until the entire process terminates.",
        sourceNote: "Memory Leaks & Valgrind, Page 15",
      },
      {
        id: "c-card-6",
        deckId: "deck-c-prog-core",
        topic: "Structs & Pointers",
        front: "When do you use the arrow operator (->) versus the dot operator (.) in C?",
        back: "Use dot (.) when accessing members of a struct variable directly. Use arrow (->) when accessing members through a pointer to a struct.",
        explanation: "`ptr->member` is shorthand syntactic sugar for `(*ptr).member`.",
        sourceNote: "Structs & Unions, Page 22",
      },
    ],
  },
  {
    id: "deck-business-mgmt",
    title: "Principles of Management & Business",
    description: "Fayol's principles, organizational structure, and external business environments.",
    subjectId: "business-studies",
    subjectTitle: "Business Studies",
    cardCount: 5,
    source: "cpie_weaknesses",
    createdAt: new Date().toISOString(),
    masteryScore: 60,
    cards: [
      {
        id: "biz-card-1",
        deckId: "deck-business-mgmt",
        topic: "Principles of Management",
        front: "What does Henri Fayol's principle of 'Unity of Command' dictate?",
        back: "An employee should receive orders from and be accountable to only one direct supervisor.",
        explanation: "Having multiple bosses leads to conflicting orders, accountability dilution, and friction.",
        sourceNote: "Management Foundations, Page 15",
        confidence: "good",
      },
      {
        id: "biz-card-2",
        deckId: "deck-business-mgmt",
        topic: "Business Environment",
        front: "What are the components of the PESTLE framework in strategic analysis?",
        back: "Political, Economic, Social, Technological, Legal, and Environmental factors.",
        explanation: "Used to scan the macro-environment external to an organization before long-term planning.",
        sourceNote: "Strategic Macro Analysis, Page 29",
        confidence: "hard",
      },
      {
        id: "biz-card-3",
        deckId: "deck-business-mgmt",
        topic: "Principles of Management",
        front: "What is the difference between Authority and Responsibility according to management theory?",
        back: "Authority is the right to give orders and command obedience; Responsibility is the obligation to carry out designated duties.",
        explanation: "Management principles state authority and responsibility must be balanced—responsibility without authority leads to paralysis.",
        sourceNote: "Organizational Structure, Page 11",
      },
      {
        id: "biz-card-4",
        deckId: "deck-business-mgmt",
        topic: "Business Environment",
        front: "What distinguishes a dynamic business environment from a stable business environment?",
        back: "A dynamic environment experiences rapid, frequent, and unpredictable changes in technology, consumer taste, or regulation.",
        explanation: "Tech startups operate in dynamic environments; public utilities typically operate in stable environments.",
        sourceNote: "Market Dynamics, Page 33",
      },
      {
        id: "biz-card-5",
        deckId: "deck-business-mgmt",
        topic: "Organizational Culture",
        front: "What is 'Span of Control' in organizational design?",
        back: "The number of subordinates or direct reports a single manager or supervisor directly manages.",
        explanation: "A narrow span creates tall organizational hierarchies; a wide span creates flat organizations.",
        sourceNote: "Organizational Design, Page 40",
      },
    ],
  },
];

export function getStoredFlashcardDecks(): FlashcardDeck[] {
  if (typeof window === "undefined") return STARTER_DECKS;
  try {
    const raw = localStorage.getItem(FLASHCARD_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(FLASHCARD_STORAGE_KEY, JSON.stringify(STARTER_DECKS));
      return STARTER_DECKS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : STARTER_DECKS;
  } catch {
    return STARTER_DECKS;
  }
}

export function getFlashcardDeckById(id: string): FlashcardDeck | undefined {
  const decks = getStoredFlashcardDecks();
  return decks.find((d) => d.id === id);
}

export function saveFlashcardDeck(deck: FlashcardDeck): FlashcardDeck[] {
  if (typeof window === "undefined") return [deck];
  try {
    const decks = getStoredFlashcardDecks();
    const updated = [deck, ...decks.filter((d) => d.id !== deck.id)];
    localStorage.setItem(FLASHCARD_STORAGE_KEY, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent("comega_flashcards_updated"));
    // Mirror the deck to Supabase for signed-in users; failures only warn.
    void persistFlashcardDeck(deck);
    return updated;
  } catch {
    return [deck];
  }
}

export function deleteFlashcardDeck(id: string): FlashcardDeck[] {
  if (typeof window === "undefined") return [];
  try {
    const decks = getStoredFlashcardDecks();
    const updated = decks.filter((d) => d.id !== id);
    localStorage.setItem(FLASHCARD_STORAGE_KEY, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent("comega_flashcards_updated"));
    void deleteFlashcardDeckRemote(id);
    return updated;
  } catch {
    return [];
  }
}

export function rateFlashcard(
  deckId: string,
  cardId: string,
  confidence: FlashcardConfidence
): FlashcardDeck | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const decks = getStoredFlashcardDecks();
    const deckIndex = decks.findIndex((d) => d.id === deckId);
    if (deckIndex === -1) return undefined;

    const deck = decks[deckIndex];
    let ratedCount = 0;
    let positiveCount = 0;

    const updatedCards = deck.cards.map((c) => {
      if (c.id === cardId) {
        const reviewCount = (c.reviewCount || 0) + 1;
        ratedCount++;
        if (confidence === "good" || confidence === "easy") positiveCount++;
        return {
          ...c,
          confidence,
          reviewCount,
          lastReviewedAt: new Date().toISOString(),
        };
      }
      if (c.confidence) {
        ratedCount++;
        if (c.confidence === "good" || c.confidence === "easy") positiveCount++;
      }
      return c;
    });

    const masteryScore = ratedCount > 0 ? Math.round((positiveCount / deck.cards.length) * 100) : 0;
    const updatedDeck: FlashcardDeck = {
      ...deck,
      cards: updatedCards,
      lastStudiedAt: new Date().toISOString(),
      masteryScore,
    };

    decks[deckIndex] = updatedDeck;
    localStorage.setItem(FLASHCARD_STORAGE_KEY, JSON.stringify(decks));
    window.dispatchEvent(new CustomEvent("comega_flashcards_updated"));

    // Record review event to CPIE
    if (isTemporaryDashboardEnabled) {
      const card = deck.cards.find((c) => c.id === cardId);
      void recordTemporaryDashboardEvent({
        type: "topic_studied",
        section: "dashboard",
        subjectId: deck.subjectId,
        resourceId: `flashcard-${cardId}`,
        idempotencyKey: `flashcard-rate:${deckId}:${cardId}:${Date.now()}`,
        metadata: {
          topic: card?.topic || deck.title,
          confidence,
          deckTitle: deck.title,
          masteryScore,
        },
      });
    }

    return updatedDeck;
  } catch (e) {
    console.error("Failed to rate flashcard:", e);
    return undefined;
  }
}

export function generateLocalDeck(params: {
  subjectId: string;
  subjectTitle?: string;
  topic?: string;
  count?: number;
  source?: "cpie_weaknesses" | "subject_notes" | "custom";
}): FlashcardDeck {
  const {
    subjectId,
    subjectTitle = "General Study",
    topic,
    count = 5,
    source = "subject_notes",
  } = params;

  const subjects = getStoredSubjects();
  const matched = subjects.find((s) => s.id === subjectId);
  const resolvedTitle = subjectTitle || matched?.title || "Study Subject";

  const deckId = `deck-${Date.now()}`;
  const cards: Flashcard[] = Array.from({ length: Math.min(10, Math.max(3, count)) }, (_, i) => {
    const cardTopic = topic || `${resolvedTitle} Concept ${i + 1}`;
    return {
      id: `card-${deckId}-${i + 1}`,
      deckId,
      topic: cardTopic,
      front: `What is the core principle behind ${cardTopic} in ${resolvedTitle}?`,
      back: `${cardTopic} establishes foundational rules and mechanisms essential for solving problems in ${resolvedTitle}.`,
      explanation: `Understanding this concept allows direct derivation of higher-level applications and avoids common misconceptions.`,
      sourceNote: `${resolvedTitle} Notes, Section ${i + 1}`,
    };
  });

  const deck: FlashcardDeck = {
    id: deckId,
    title: topic ? `${topic} Flashcards` : `${resolvedTitle} Mastery Deck`,
    description: `Quick active recall deck targeting essential ${resolvedTitle} topics and key definitions.`,
    subjectId,
    subjectTitle: resolvedTitle,
    cardCount: cards.length,
    cards,
    source,
    createdAt: new Date().toISOString(),
    masteryScore: 0,
  };

  return deck;
}

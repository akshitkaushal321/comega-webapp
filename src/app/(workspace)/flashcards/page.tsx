"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Sparkles,
  Layers,
  Play,
  Plus,
  Trash2,
  BookOpen,
  ArrowRight,
  Zap,
  X,
  Loader2,
} from "lucide-react";
import { PageTransition } from "@/components/layout/page-transition";
import type { FlashcardDeck } from "@/types/flashcard";
import {
  getStoredFlashcardDecks,
  saveFlashcardDeck,
  deleteFlashcardDeck,
} from "@/lib/flashcards/flashcard-store";
import { getStoredSubjects } from "@/lib/subject-store";
import { Subject } from "@/types";
import { getTemporaryDashboardSummary, isTemporaryDashboardEnabled } from "@/lib/services/temporary-dashboard";
import { getEffectiveResponseLanguage } from "@/lib/settings";
import { getApiAuthHeaders } from "@/lib/api-auth-client";
import { toast } from "sonner";
import { useAuth } from "@/components/auth/auth-provider";
import { fetchRemoteFlashcardDecks } from "@/lib/persistence/study-data";

export default function FlashcardsHubPage() {
  const router = useRouter();
  const { user } = useAuth();
  // Start empty so the server render and the first client render match; stored
  // decks/subjects are read immediately after hydration.
  const [decks, setDecks] = useState<FlashcardDeck[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [weakTopics, setWeakTopics] = useState<string[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // New deck creation state
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [deckTopic, setDeckTopic] = useState("");
  const [cardCount, setCardCount] = useState<5 | 10 | 15>(5);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);

  useEffect(() => {
    const handleUpdate = () => {
      const nextDecks = getStoredFlashcardDecks();
      const nextSubjects = getStoredSubjects();
      setDecks(nextDecks);
      setSubjects(nextSubjects);
      setSelectedSubjectId((current) => current || nextSubjects[0]?.id || "");
    };
    // Hydration-safe first read: runs after mount, never during render.
    handleUpdate();
    window.addEventListener("comega_flashcards_updated", handleUpdate);
    window.addEventListener("comega_subjects_updated", handleUpdate);
    return () => {
      window.removeEventListener("comega_flashcards_updated", handleUpdate);
      window.removeEventListener("comega_subjects_updated", handleUpdate);
    };
  }, []);

  // Deep links: /flashcards?subjectId=<id> preselects the subject, and
  // /flashcards?topic=<topic> (from quiz results) opens the generator with
  // that weak topic prefilled.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const subjectId = params.get("subjectId");
    if (subjectId) setSelectedSubjectId(subjectId);
    const topic = params.get("topic")?.trim();
    if (topic) {
      setDeckTopic(topic);
      setIsModalOpen(true);
    }
    // Mount-only deep-link read.
  }, []);

  // Cross-device sync: merge decks created on other devices (missing ids
  // only — local decks keep their locally stored ratings/mastery).
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    void fetchRemoteFlashcardDecks().then((remoteDecks) => {
      if (cancelled || remoteDecks.length === 0) return;
      const localIds = new Set(getStoredFlashcardDecks().map((deck) => deck.id));
      const subjectsById = new Map(getStoredSubjects().map((subject) => [subject.id, subject.title]));
      for (const deck of remoteDecks) {
        if (localIds.has(deck.id)) continue;
        saveFlashcardDeck({
          ...deck,
          subjectTitle: deck.subjectTitle || subjectsById.get(deck.subjectId) || "General Study",
        });
      }
    });
    return () => { cancelled = true; };
  }, [user?.id]);

  // Fetch CPIE weak topics
  useEffect(() => {
    if (isTemporaryDashboardEnabled) {
      void getTemporaryDashboardSummary().then((summary) => {
        if (summary.learningInsights?.weaknesses?.length) {
          setWeakTopics(summary.learningInsights.weaknesses.map((w) => w.topic));
        }
      });
    }
  }, []);

  const handleDelete = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const snapshot = decks.find((deck) => deck.id === id);
    deleteFlashcardDeck(id);
    if (snapshot) {
      toast.success(`“${snapshot.title}” deleted`, {
        duration: 5000,
        action: {
          label: "Undo",
          onClick: () => saveFlashcardDeck(snapshot),
        },
      });
    }
  };

  const handleCreateDeck = async (e: React.FormEvent) => {
    e.preventDefault();
    const matchedSubject = subjects.find((s) => s.id === selectedSubjectId) || subjects[0];
    const subjectTitle = matchedSubject?.title || "General Study";

    setIsGenerating(true);
    setGenerationError(null);
    try {
      const res = await fetch("/api/flashcards/generate", {
        method: "POST",
        headers: await getApiAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          subjectId: matchedSubject?.id || "general",
          subjectTitle,
          topic: deckTopic.trim(),
          count: cardCount,
          source: "custom",
          responseLanguage: getEffectiveResponseLanguage(),
        }),
      });

      const data = await res.json().catch(() => null);
      if (res.ok && data?.deck) {
        saveFlashcardDeck(data.deck);
        setIsModalOpen(false);
        setDeckTopic("");
        router.push(`/flashcards/${data.deck.id}`);
        return;
      }
      // Never fabricate cards: report the real failure instead of generating a
      // placeholder deck that looks like study content.
      setGenerationError(
        data?.error || "Could not generate flashcards right now. Please try again."
      );
    } catch {
      setGenerationError("Could not reach the flashcard generator. Check your connection and try again.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerateWeaknessDeck = async (topic: string) => {
    setIsGenerating(true);
    setGenerationError(null);
    try {
      const res = await fetch("/api/flashcards/generate", {
        method: "POST",
        headers: await getApiAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          subjectId: "general",
          subjectTitle: "Weak Topic Review",
          topic,
          count: 5,
          source: "cpie_weaknesses",
          responseLanguage: getEffectiveResponseLanguage(),
        }),
      });

      const data = await res.json().catch(() => null);
      if (res.ok && data?.deck) {
        saveFlashcardDeck(data.deck);
        router.push(`/flashcards/${data.deck.id}`);
        return;
      }
      setGenerationError(
        data?.error || `Could not generate a review deck for ${topic}. Please try again.`
      );
    } catch {
      setGenerationError("Could not reach the flashcard generator. Check your connection and try again.");
    } finally {
      setIsGenerating(false);
    }
  };

  const totalCards = decks.reduce((sum, d) => sum + d.cardCount, 0);

  return (
    <PageTransition>
      <div className="app-page workspace-jet-page font-sans">
        {/* ── 1. Header ── */}
        <div style={{ "--i": 0 } as React.CSSProperties} className="app-page-header cm-reveal">
          <div>
            <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.02em] text-[#E5E5E5]">
              AI Flashcards
            </h1>
            <p className="text-[13px] text-[#A1A1AA] mt-1">
              Active recall & spaced repetition powered by Groq LPU and CPIE.
            </p>
          </div>

          <button
            onClick={() => setIsModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[#121212] text-[13px] font-medium transition-all shadow-sm active:scale-95 cursor-pointer cm-glow cm-sheen"
          >
            <Plus className="w-4 h-4 text-[#121212]" />
            <span>Create Deck</span>
          </button>
        </div>

        {generationError && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 p-3.5 rounded-[12px] border border-[#F87171]/30 bg-[#F87171]/10 text-[13px] text-[#FCA5A5]"
          >
            <span>{generationError}</span>
            <button
              type="button"
              onClick={() => setGenerationError(null)}
              className="text-[#FCA5A5] hover:text-white transition-colors cursor-pointer"
              aria-label="Dismiss error"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* ── 2. CPIE Weakness Action Banner (if weak topics detected) ── */}
        {weakTopics.length > 0 && (
          <div className="p-4 sm:p-5 rounded-[var(--radius-card-outer)] bg-[var(--card-bg)] border border-[#579BFF]/20 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Zap className="w-5 h-5 text-[#579BFF] shrink-0 mt-0.5" />
              <div>
                <div className="text-[14px] font-semibold text-white flex items-center gap-2">
                  <span>CPIE Target Deck:</span>
                  <span className="text-[#579BFF]">{weakTopics[0]}</span>
                </div>
                <p className="text-[12px] text-[#A1A1AA] mt-0.5">
                  Your assessment showed lower accuracy in this topic. Strengthen your recall with 5 rapid cards.
                </p>
              </div>
            </div>

            <button
              onClick={() => handleGenerateWeaknessDeck(weakTopics[0])}
              disabled={isGenerating}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] bg-[#579BFF] hover:bg-[#468AEE] text-white text-[12px] font-medium transition-colors cursor-pointer shrink-0 disabled:opacity-50"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Generating...
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  Generate Deck
                </>
              )}
            </button>
          </div>
        )}

        {/* ── 3. Overview Metrics ── */}
        <div style={{ "--i": 1 } as React.CSSProperties} className="grid grid-cols-2 sm:grid-cols-3 gap-3 cm-reveal ui-stat-grid">
          <div className="p-4 rounded-[var(--radius-card-outer)] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] cm-card ui-card">
            <div className="text-[11px] font-medium text-[#A1A1AA] uppercase tracking-wider flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#579BFF]" />
              Active Decks
            </div>
            <div className="text-[24px] font-semibold text-white mt-1.5 tabular-nums cm-num">
              {decks.length}
            </div>
          </div>

          <div className="p-4 rounded-[var(--radius-card-outer)] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] cm-card ui-card">
            <div className="text-[11px] font-medium text-[#A1A1AA] uppercase tracking-wider flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-[#55C98A]" />
              Total Cards
            </div>
            <div className="text-[24px] font-semibold text-white mt-1.5 tabular-nums cm-num">
              {totalCards}
            </div>
          </div>

          <div className="p-4 rounded-[var(--radius-card-outer)] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] col-span-2 sm:col-span-1 cm-card ui-card">
            <div className="text-[11px] font-medium text-[#A1A1AA] uppercase tracking-wider flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#E8C65A]" />
              Engine
            </div>
            <div className="text-[15px] font-medium text-white mt-2.5 truncate">
              Orion 4.5 (GPT OSS 120B)
            </div>
          </div>
        </div>

        {/* ── 4. Deck Grid ── */}
        <div style={{ "--i": 2 } as React.CSSProperties} className="space-y-3 pt-2 cm-reveal">
          <div className="flex items-center justify-between">
            <h2 className="app-section-label text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">
              Your Flashcard Decks
            </h2>
            <span className="text-[12px] text-[#71717A]">
              {decks.length} {decks.length === 1 ? "deck" : "decks"} available
            </span>
          </div>

          {decks.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center animate-fade-in">
              <Layers className="w-10 h-10 text-[#71717A] mb-3 opacity-75 cm-float" />
              <h2 className="text-[18px] sm:text-[20px] font-semibold text-[#E5E5E5] mb-2">
                No flashcard decks yet
              </h2>
              <p className="text-[13px] text-[#A1A1AA] max-w-[400px] mx-auto mb-6 font-normal leading-relaxed">
                Create your first deck to start practicing!
              </p>
              <button
                onClick={() => setIsModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[#121212] text-[13px] sm:text-[14px] font-medium shadow-sm transition-all duration-200 active:scale-95 cm-glow cm-sheen"
              >
                <Plus className="w-3.5 h-3.5 text-[#121212]" />
                Create Deck
              </button>
            </div>
          ) : (
            <div className="ui-card divide-y divide-white/[0.06] overflow-hidden rounded-[var(--radius-card-outer)] border border-white/[0.08] bg-[var(--card-bg)] shadow-sm backdrop-blur-md">
              {decks.map((deck) => {
                const mastery = deck.masteryScore ?? 0;
                return (
                  <Link
                    key={deck.id}
                    href={`/flashcards/${deck.id}`}
                    className="group flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-white/[0.02] sm:gap-4 sm:px-5"
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] border border-[#579BFF]/20 bg-[#579BFF]/10">
                      <Play className="h-4 w-4 fill-[#579BFF] text-[#579BFF]" />
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[14px] font-medium text-[#E5E5E5] transition-colors group-hover:text-white">
                          {deck.title}
                        </span>
                        {deck.subjectTitle && (
                          <span className="hidden shrink-0 rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-[#A1A1AA] md:inline-flex">
                            {deck.subjectTitle}
                          </span>
                        )}
                      </span>
                      {deck.description && (
                        <span className="mt-0.5 block truncate text-[12px] font-normal text-[#71717A]">
                          {deck.description}
                        </span>
                      )}
                      <span className="mt-1.5 flex items-center gap-2">
                        <span className="h-1 w-20 overflow-hidden rounded-full border border-white/[0.06] bg-[var(--card-surface)] sm:w-28">
                          <span
                            className="block h-full rounded-full bg-[#55C98A] transition-all duration-300 cm-grow"
                            style={{ width: `${Math.max(4, mastery)}%` }}
                          />
                        </span>
                        <span className="text-[10px] font-medium tabular-nums text-[#71717A]">{mastery}% mastery</span>
                      </span>
                    </span>

                    <span className="hidden shrink-0 text-[12px] font-normal tabular-nums text-[#71717A] sm:block">
                      {deck.cardCount} cards
                    </span>
                    <button
                      onClick={(e) => handleDelete(deck.id, e)}
                      className="shrink-0 rounded-[8px] p-1.5 text-[#71717A] transition-colors hover:bg-[#E05252]/10 hover:text-[#E05252]"
                      title="Delete deck"
                      aria-label={`Delete ${deck.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                    <ArrowRight className="h-4 w-4 shrink-0 text-[#52525B] transition-all group-hover:translate-x-0.5 group-hover:text-[#E5E5E5]" />
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        {/* ── 5. Create Deck Modal ── */}
        {isModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
            <div className="w-full max-w-md p-6 rounded-[var(--radius-card-outer)] bg-[var(--card-surface)] border border-white/[0.12] space-y-5 shadow-2xl animate-gemini-in">
              <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#579BFF]" />
                  <h3 className="text-[16px] font-semibold text-white">Create Flashcard Deck</h3>
                </div>
                <button
                  onClick={() => setIsModalOpen(false)}
                  className="p-1 rounded text-[#A1A1AA] hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleCreateDeck} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-[12px] font-medium text-[#A1A1AA]">
                    Subject
                  </label>
                  <select
                    value={selectedSubjectId}
                    onChange={(e) => setSelectedSubjectId(e.target.value)}
                    className="w-full px-3 py-2 rounded-[10px] bg-[var(--card-surface)] border border-white/[0.1] text-white text-[13px] focus:outline-none focus:border-[#579BFF]"
                  >
                    {subjects.length === 0 ? (
                      <option value="general">General Study</option>
                    ) : (
                      subjects.map((sub) => (
                        <option key={sub.id} value={sub.id}>
                          {sub.title}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[12px] font-medium text-[#A1A1AA]">
                    Focus Topic or Concept (Optional)
                  </label>
                  <input
                    type="text"
                    value={deckTopic}
                    onChange={(e) => setDeckTopic(e.target.value)}
                    placeholder="e.g. Pointer arithmetic, PESTLE analysis..."
                    className="w-full px-3 py-2 rounded-[10px] bg-[var(--card-surface)] border border-white/[0.1] text-white text-[13px] placeholder-[#71717A] focus:outline-none focus:border-[#579BFF]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[12px] font-medium text-[#A1A1AA]">
                    Number of Cards
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[5, 10, 15].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setCardCount(cnt as 5 | 10 | 15)}
                        className={`py-2 rounded-[8px] text-[12px] font-medium border transition-all cursor-pointer ${
                          cardCount === cnt
                            ? "bg-white text-black border-white"
                            : "bg-[var(--card-surface)] text-[#A1A1AA] border-white/[0.08] hover:text-white"
                        }`}
                      >
                        {cnt} Cards
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-4 py-2 rounded-[8px] text-[13px] text-[#A1A1AA] hover:text-white transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isGenerating}
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-[8px] bg-[#579BFF] hover:bg-[#468AEE] text-white text-[13px] font-medium transition-colors shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    {isGenerating ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Generating Deck...
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        Generate Deck
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </PageTransition>
  );
}

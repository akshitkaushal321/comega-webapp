"use client";

import { memo } from "react";
import { ArrowUpRight, Compass } from "lucide-react";
import type { KnowledgeCard } from "@/lib/ai/knowledge-cards";

interface KnowledgeCardsPanelProps {
  cards: KnowledgeCard[];
  onOpenCard: (query: string) => void;
}

/**
 * Three compact "go deeper" cards rendered directly below the answer. Each is
 * a one-line pill; clicking sends its topic as a follow-up in the same chat.
 */
export const KnowledgeCardsPanel = memo(function KnowledgeCardsPanel({
  cards,
  onOpenCard,
}: KnowledgeCardsPanelProps) {
  if (cards.length === 0) return null;

  return (
    <div className="ml-auto mt-3 w-full max-w-[300px] animate-fade-in sm:max-w-[340px]" aria-label="Explore more about this answer">
      <div className="mb-2 flex items-center justify-end gap-1.5 text-[11px] font-semibold text-[#C4C4CA]">
        <Compass className="h-3 w-3 text-[#8FC0FF]" aria-hidden="true" />
        Explore next
      </div>
      <div className="flex flex-col gap-2">
        {cards.map((card) => (
          <button
            key={card.id}
            type="button"
            onClick={() => onOpenCard(card.query)}
            title={card.description}
            className="group flex w-full items-center justify-between gap-3 rounded-[11px] border border-white/[0.08] bg-white/[0.025] px-3.5 py-2.5 text-left transition-colors hover:border-white/[0.18] hover:bg-white/[0.05]"
          >
            <span className="min-w-0 flex-1 truncate text-[15px] font-medium leading-[1.3] text-[#E8E8EC]">
              {card.title}
            </span>
            <ArrowUpRight
              className="h-4 w-4 shrink-0 text-[#7C7C88] transition-colors group-hover:text-[#8FC0FF]"
              aria-hidden="true"
            />
          </button>
        ))}
      </div>
    </div>
  );
});

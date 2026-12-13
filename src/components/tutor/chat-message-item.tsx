"use client";

import { memo, useEffect, useRef, useState } from "react";
import { Sparkles, FileText, AlertCircle, RotateCcw, Copy, Pencil, ChevronDown, ChevronUp } from "lucide-react";
import { Message, GeneratedResource } from "@/types";
import type { KnowledgeCard } from "@/lib/ai/knowledge-cards";
import { MarkdownRenderer } from "./markdown-renderer";
import { ResourceCard } from "./resource-card";
import { KnowledgeCardsPanel } from "./knowledge-cards-panel";
import { MessageActions } from "./message-actions";
import { isResourceSaved } from "@/lib/library-service";
import { WebImageGallery } from "./web-image-gallery";
import { ThinkingIndicator } from "./thinking-indicator";
import type { SISMResearchStage } from "@/types/sism";

interface ChatMessageItemProps {
  msg: Message;
  isSaved?: boolean;
  savedResources?: Record<string, boolean>;
  onSaveMessage?: (msg: Message) => void;
  onPreviewResource?: (resource: GeneratedResource) => void;
  onSaveResource?: (resource: GeneratedResource) => void;
  knowledgeCards?: KnowledgeCard[];
  onOpenKnowledgeCard?: (query: string) => void;
  onRegenerate?: () => void;
  onRetry?: () => void;
  onCopyMessage?: (msg: Message) => void;
  onEditMessage?: (msg: Message) => void;
  isStreaming?: boolean;
  onOpenRunner?: (code: string, language: string) => void;
  /** Backend-driven research activity stage, while the indicator is visible. */
  researchStage?: SISMResearchStage | null;
}

const USER_MSG_COLLAPSED_HEIGHT = 112;
const USER_MSG_COLLAPSE_THRESHOLD = 124;

export const ChatMessageItem = memo(function ChatMessageItem({
  msg,
  isSaved = false,
  savedResources = {},
  onSaveMessage,
  onPreviewResource,
  onSaveResource,
  knowledgeCards,
  onOpenKnowledgeCard,
  onRegenerate,
  onRetry,
  onCopyMessage,
  onEditMessage,
  isStreaming = false,
  onOpenRunner,
  researchStage = null,
}: ChatMessageItemProps) {
  const isUser = msg.role === "user";
  const [showUserActions, setShowUserActions] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [contentHeight, setContentHeight] = useState(0);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const streamStartRef = useRef<number | null>(null);
  const [thoughtSeconds, setThoughtSeconds] = useState<number | null>(null);
  const userContentRef = useRef<HTMLDivElement | null>(null);

  // Capture the real thinking duration: stream start -> first streamed token.
  useEffect(() => {
    if (isUser) return;
    if (isStreaming && !msg.body && streamStartRef.current === null) {
      streamStartRef.current = Date.now();
    }
    if (isStreaming && msg.body && thoughtSeconds === null && streamStartRef.current !== null) {
      setThoughtSeconds(Math.max(1, Math.round((Date.now() - streamStartRef.current) / 1000)));
    }
  }, [isUser, isStreaming, msg.body, thoughtSeconds]);

  useEffect(() => {
    if (!isUser) return;
    const el = userContentRef.current;
    if (!el) return;

    const measure = () => {
      setContentHeight(el.scrollHeight);
    };
    measure();

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isUser, msg.body, msg.attachments]);

  const isCollapsible = isUser && contentHeight > USER_MSG_COLLAPSE_THRESHOLD;

  if (isUser) {
    return (
      <div className="group flex flex-col items-end ml-auto max-w-sm sm:max-w-md mb-7 animate-user-msg-in">
        <div
          role="button"
          tabIndex={0}
          aria-expanded={isCollapsible ? isExpanded : undefined}
          aria-label={isCollapsible ? (isExpanded ? "User message, expanded" : "User message, collapsed. Click to show more") : "Message options"}
          onClick={() => {
            const hasSelection = Boolean(window.getSelection()?.toString().trim());
            if (hasSelection) return;
            if (isCollapsible) {
              setIsExpanded((value) => {
                const next = !value;
                if (next) setShowUserActions(true);
                return next;
              });
              return;
            }
            setShowUserActions((value) => !value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              if (isCollapsible) {
                setIsExpanded((value) => !value);
                return;
              }
              setShowUserActions((value) => !value);
            }
          }}
          className="cursor-pointer touch-manipulation px-[18px] py-[10px] rounded-tl-[20px] rounded-tr-[20px] rounded-bl-[6px] rounded-br-[20px] text-[16px] leading-[1.7] font-normal bg-[#1b181e] text-white select-text"
        >
          {msg.attachments && msg.attachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2" aria-label="Attached files">
              {msg.attachments.map((attachment, index) => (
                <div key={`${attachment.name}-${index}`}>
                  {attachment.isImage && attachment.dataUrl ? (
                    <a href={attachment.dataUrl} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-white/10" aria-label={`View attached image ${attachment.name}`}>
                      <img src={attachment.dataUrl} alt={attachment.name} className="max-h-48 max-w-full object-contain" />
                    </a>
                  ) : (
                    <div className="flex max-w-full items-center gap-2 rounded-lg border border-white/10 bg-black/10 px-2.5 py-2 text-xs text-[#D4D4D8]">
                      <FileText className="h-4 w-4 shrink-0 text-[#A1A1AA]" aria-hidden="true" />
                      <span className="max-w-[220px] truncate">{attachment.name}</span>
                      {typeof attachment.size === "number" && <span className="shrink-0 text-[10px] text-[#9CA3AF]">{formatAttachmentSize(attachment.size)}</span>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className="relative">
            <div
              ref={userContentRef}
              style={
                isCollapsible
                  ? {
                      maxHeight: isExpanded ? `${contentHeight}px` : `${USER_MSG_COLLAPSED_HEIGHT}px`,
                      transition: "max-height 160ms cubic-bezier(0.16, 1, 0.3, 1)",
                    }
                  : undefined
              }
              className={`whitespace-pre-line break-words [overflow-wrap:anywhere] ${
                isCollapsible ? "overflow-hidden will-change-[max-height]" : ""
              }`}
            >
              {msg.body}
            </div>
            {isCollapsible && (
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#1b181e] via-[#1b181e]/85 to-transparent transition-opacity duration-150 ${
                  isExpanded ? "opacity-0" : "opacity-100"
                }`}
              />
            )}
          </div>
          {isCollapsible && (
            <div className="mt-1.5 flex justify-end">
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  setIsExpanded((value) => !value);
                }}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] font-medium text-[#A1A1AA] transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                <span>{isExpanded ? "Show less" : "Show more"}</span>
                {isExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          )}
        </div>
        {(onCopyMessage || onEditMessage) && (
          <div className={`mt-1 flex items-center gap-1 transition-opacity duration-150 ${showUserActions ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}>
            {onCopyMessage && (
              <button
                type="button"
                onClick={() => { onCopyMessage(msg); setShowUserActions(false); }}
                aria-label="Copy message"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-white/90 transition-colors hover:bg-white/[0.06] hover:text-white active:scale-[0.92]"
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            {onEditMessage && (
              <button
                type="button"
                onClick={() => { onEditMessage(msg); setShowUserActions(false); }}
                aria-label="Edit message"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-white/90 transition-colors hover:bg-white/[0.06] hover:text-white active:scale-[0.92]"
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  // Assistant Message
  return (
    <div className="flex flex-col items-start mr-auto w-full max-w-none animate-gemini-in">
      <div className="w-full text-[16px] leading-[1.7] font-normal text-[#dcd8de] select-text">
        {/* Error State */}
        {msg.error ? (
          <div className="space-y-2 text-rose-400">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <AlertCircle className="w-4 h-4" />
              <span>A little hiccup</span>
            </div>
            <p className="text-[14px] leading-[1.7] text-[#9b939f]">
              {msg.body || "Could not get an answer right now. Please check your internet and try again."}
            </p>
            {onRetry && (
              <button
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[6px] bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 text-xs font-medium text-rose-300 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Try Again</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Reference status line: live stage while thinking, then
                "Thought for Xs · N sources" (real values) toggling sources. */}
            {(isStreaming || thoughtSeconds !== null || (msg.sources?.length ?? 0) > 0) && (
              <>
                <ThinkingIndicator
                  mode={isStreaming && !msg.body ? "live" : "done"}
                  stage={researchStage}
                  thoughtSeconds={thoughtSeconds}
                  sourceCount={msg.sources?.length ?? 0}
                  sourcesOpen={sourcesOpen}
                  onToggleSources={() => setSourcesOpen((open) => !open)}
                />
                {sourcesOpen && msg.sources && msg.sources.length > 0 && (
                  <div className="my-2 flex flex-wrap gap-2">
                    {msg.sources.map((source) => (
                      <a
                        key={source.id}
                        href={source.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={source.title}
                        className="inline-flex min-h-[28px] max-w-full items-center gap-1.5 rounded-full border border-white/10 px-3 py-[2px] text-[13px] leading-[1.4] text-[#bbb4be] transition-colors hover:border-white/25 hover:text-white focus-visible:outline-2 focus-visible:outline-[#ff6fae] focus-visible:outline-offset-2"
                      >
                        {source.favicon && (
                          <img
                            src={source.favicon}
                            alt=""
                            aria-hidden="true"
                            className="h-3.5 w-3.5 shrink-0 rounded-full"
                            onError={(event) => { event.currentTarget.style.display = "none"; }}
                          />
                        )}
                        <span className="max-w-[220px] truncate">{source.domain}</span>
                      </a>
                    ))}
                  </div>
                )}
              </>
            )}

            {/* Real web images come first after the thinking state. */}
            {msg.images && msg.images.length > 0 && (
              <WebImageGallery images={msg.images} />
            )}

            {/* Rich formatted response */}
            {msg.body && (
              <div className="animate-fade-in">
                <MarkdownRenderer content={msg.body} isStreaming={isStreaming} sources={msg.sources} compact={msg.compact} onOpenRunner={onOpenRunner} />
              </div>
            )}

            {/* Document Source Citations */}
            {msg.citations && msg.citations.length > 0 && (
              <div className="mt-3 pt-2.5 border-t border-white/[0.07] space-y-2 animate-fade-in">
                <div className="text-[11px] font-semibold text-[#D4D4D8] flex items-center gap-1.5">
                  <Sparkles className="w-3 h-3 text-[#D4D4D8]" />
                  <span>Found in your notes:</span>
                </div>
                {msg.citations.map((cite) => (
                  <div
                    key={cite.id}
                    className="p-2.5 rounded-[8px] bg-white/[0.03] border border-white/[0.06] text-[11px] text-[#9CA3AF] space-y-1 transition-all duration-200 hover:border-white/10"
                  >
                    <div className="flex items-center justify-between text-white font-normal">
                      <span className="truncate flex items-center gap-1.5">
                        <FileText className="w-3 h-3 text-[#D4D4D8]" />
                        {cite.documentTitle}
                      </span>
                      <span className="text-[10px] text-[#D4D4D8] px-1.5 py-0.5 rounded bg-zinc-500/15 font-semibold">
                        {cite.pageLocator}
                      </span>
                    </div>
                    <p className="italic text-[10px] text-[#9CA3AF]">&quot;{cite.quote}&quot;</p>
                  </div>
                ))}
              </div>
            )}

            {/* Study-material bar is always the last thing in a study answer. */}
            {msg.resources && msg.resources.length > 0 && (
              <div className="mt-3 pt-2 border-t border-white/[0.07] space-y-2 animate-fade-in">
                <div className="text-[11px] font-semibold text-[#D4D4D8] flex items-center gap-1.5">
                  <Sparkles className="w-3 h-3 text-[#D4D4D8]" />
                  <span>Study Material Created for You:</span>
                </div>
                {msg.resources.map((res) => (
                  <ResourceCard
                    key={res.id}
                    resource={res}
                    onPreview={onPreviewResource || (() => {})}
                    onSaveToLibrary={onSaveResource || (() => {})}
                    isSaved={savedResources[res.id] || isResourceSaved(res.id)}
                  />
                ))}
              </div>
            )}

            {/* Inline "go deeper" cards on narrow screens; desktop uses the
                right-side panel rendered by the tutor page. */}
            {!isStreaming && knowledgeCards && knowledgeCards.length > 0 && onOpenKnowledgeCard && (
              <KnowledgeCardsPanel
                cards={knowledgeCards}
                onOpenCard={onOpenKnowledgeCard}
              />
            )}

            {/* Action Toolbar */}
            {!isStreaming && (
              <MessageActions
                message={msg}
                isSaved={isSaved}
                onSaveToLibrary={() => onSaveMessage?.(msg)}
                onRegenerate={onRegenerate}
              />
            )}
          </>
        )}
      </div>

    </div>
  );
});

function formatAttachmentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

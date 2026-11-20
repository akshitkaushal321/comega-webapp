"use client";

import { memo } from "react";
import { Sparkles, FileText, AlertCircle, RotateCcw } from "lucide-react";
import { Message, GeneratedResource } from "@/types";
import { MarkdownRenderer } from "./markdown-renderer";
import { ResourceCard } from "./resource-card";
import { MessageActions } from "./message-actions";
import { isResourceSaved } from "@/lib/library-service";

interface ChatMessageItemProps {
  msg: Message;
  isSaved?: boolean;
  savedResources?: Record<string, boolean>;
  onSaveMessage?: (msg: Message) => void;
  onPreviewResource?: (resource: GeneratedResource) => void;
  onSaveResource?: (resource: GeneratedResource) => void;
  onRegenerate?: () => void;
  onRetry?: () => void;
  isStreaming?: boolean;
}

export const ChatMessageItem = memo(function ChatMessageItem({
  msg,
  isSaved = false,
  savedResources = {},
  onSaveMessage,
  onPreviewResource,
  onSaveResource,
  onRegenerate,
  onRetry,
  isStreaming = false,
}: ChatMessageItemProps) {
  const isUser = msg.role === "user";

  if (isUser) {
    return (
      <div className="flex flex-col items-end ml-auto max-w-sm sm:max-w-md animate-user-msg-in">
        <div className="p-3.5 sm:p-4 rounded-[10px] text-[15px] sm:text-[16px] leading-[1.6] font-normal bg-[#252535] text-white border border-white/[0.1] shadow-sm select-text">
          {msg.attachments && msg.attachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2" aria-label="Attached files">
              {msg.attachments.map((attachment, index) => (
                <div key={`${attachment.name}-${index}`}>
                  {attachment.isImage && attachment.dataUrl ? (
                    <a href={attachment.dataUrl} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-white/10" aria-label={`View attached image ${attachment.name}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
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
          <div className="whitespace-pre-line">{msg.body}</div>
        </div>
        <span className="text-[12px] text-[#8E8E9E] mt-1 mr-1 font-normal">You</span>
      </div>
    );
  }

  // Assistant Message
  return (
    <div className="flex flex-col items-start mr-auto max-w-sm sm:max-w-md md:max-w-lg w-full animate-gemini-in">
      <div className="w-full text-[15px] sm:text-[16px] leading-[1.65] font-normal text-[#E5E7EB] select-text">
        {/* Error State */}
        {msg.error ? (
          <div className="space-y-2 text-rose-400">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <AlertCircle className="w-4 h-4" />
              <span>Something went wrong</span>
            </div>
            <p className="text-[11px] text-[#9CA3AF]">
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
            {/* Rich Formatted Teacher Response or Streaming Shimmer */}
            {msg.body ? (
              <div className="relative">
              <MarkdownRenderer content={msg.body} isStreaming={isStreaming} />
                {isStreaming && (
                  <span
                    className="inline-block w-2 h-4 ml-1.5 align-middle rounded-full bg-gradient-to-t from-[#579BFF] via-[#818CF8] to-[#C084FC] animate-gemini-caret shadow-[0_0_8px_rgba(87,155,255,0.7)]"
                    aria-hidden="true"
                  />
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-0.5 py-1 text-xs text-[#9CA3AF] animate-fade-in">
                <span className="gemini-thinking-shimmer text-[13px] font-medium tracking-wide">
                  Comega is Thinking
                </span>
              </div>
            )}

            {/* Generated Interactive Resources */}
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

      <div className="flex items-center gap-2 mt-1 ml-1 text-[10px] text-[#6B7280]">
        <span>Comega AI</span>
        <span>•</span>
        <span>{new Date(msg.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
      </div>
    </div>
  );
});

function formatAttachmentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

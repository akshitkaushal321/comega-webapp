"use client";

import { memo, useState } from "react";
import {
  Copy,
  Check,
  RotateCcw,
  BookmarkPlus,
  ThumbsUp,
  ThumbsDown,
} from "lucide-react";
import { Message } from "@/types";
import { VoiceSpeakerButton } from "./voice-speaker-button";

interface MessageActionsProps {
  message: Message;
  onRegenerate?: () => void;
  onSaveToLibrary?: (msg: Message) => void;
  isSaved?: boolean;
}

export const MessageActions = memo(function MessageActions({
  message,
  onRegenerate,
  onSaveToLibrary,
  isSaved = false,
}: MessageActionsProps) {
  const [copied, setCopied] = useState(false);
  const [isRegeneratingLocal, setIsRegeneratingLocal] = useState(false);
  const [feedback, setFeedback] = useState<"helpful" | "unhelpful" | null>(null);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.body);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback if clipboard API is restricted
      const textarea = document.createElement("textarea");
      textarea.value = message.body;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleRegenerateClick = () => {
    if (!onRegenerate || isRegeneratingLocal) return;
    setIsRegeneratingLocal(true);
    onRegenerate();
    setTimeout(() => setIsRegeneratingLocal(false), 1200);
  };

  return (
    <div className="flex flex-wrap items-center gap-1 pt-3 mt-2 text-[#A1A1AA] select-none">
      {/* 1. Voice Speaker Playback (TTS) */}
      <VoiceSpeakerButton messageId={message.id} rawText={message.body} />

      {/* 2. Copy Action with Smooth Transition */}
      <button
        onClick={handleCopy}
        className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-white/[0.06] hover:text-[#D4D4D8] transition-all duration-150 active:scale-[0.92]"
        title="Copy response"
        aria-label="Copy response"
      >
        <span className="inline-flex items-center justify-center">
          {copied ? (
            <>
              <Check className="w-3 h-3 text-[#D4D4D8] animate-fade-in" />
              <span className="sr-only">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3 text-[#9CA3AF] transition-transform duration-200" />
              <span className="sr-only">Copy</span>
            </>
          )}
        </span>
      </button>

      {/* 3. Regenerate Action with Subtle Loading/Spin Transition */}
      {onRegenerate && (
        <button
          onClick={handleRegenerateClick}
          disabled={isRegeneratingLocal}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-white/[0.06] hover:text-[#D4D4D8] transition-all duration-150 active:scale-[0.92] disabled:opacity-50"
          title="Regenerate alternative explanation"
          aria-label="Regenerate response"
        >
          <RotateCcw
            className={`w-3 h-3 text-[#D4D4D8] transition-transform duration-500 ${
              isRegeneratingLocal ? "animate-spin text-[#D4D4D8]" : "hover:rotate-45"
            }`}
          />
          <span className="sr-only">{isRegeneratingLocal ? "Regenerating..." : "Regenerate"}</span>
        </button>
      )}

      {/* 4. Save to Library Action */}
      {onSaveToLibrary && (
        <button
          onClick={() => onSaveToLibrary(message)}
          className={`inline-flex h-8 w-8 items-center justify-center rounded-md transition-all duration-150 active:scale-[0.92] ${
            isSaved
              ? "text-[#D4D4D8] bg-white/[0.08]"
              : "hover:bg-white/[0.06] hover:text-[#D4D4D8]"
          }`}
          title="Save note to Library"
          aria-label="Save response to library"
        >
          {isSaved ? (
            <>
              <Check className="w-4 h-4" />
              <span className="sr-only">Saved</span>
            </>
          ) : (
            <>
              <BookmarkPlus className="w-4 h-4" />
              <span className="sr-only">Save Note</span>
            </>
          )}
        </button>
      )}

      {/* 4. Feedback (Helpful / Unhelpful) */}
      <div className="flex items-center gap-1">
        <button
          onClick={() => setFeedback((prev) => (prev === "helpful" ? null : "helpful"))}
          className={`flex h-8 w-8 items-center justify-center rounded-md hover:bg-white/[0.06] hover:text-[#D4D4D8] transition-colors ${
            feedback === "helpful" ? "text-[#D4D4D8] bg-white/[0.08]" : "text-[#A1A1AA]"
          }`}
          title="Helpful explanation"
          aria-label="Helpful"
        >
          <ThumbsUp className="w-3 h-3" />
        </button>
        <button
          onClick={() => setFeedback((prev) => (prev === "unhelpful" ? null : "unhelpful"))}
          className={`flex h-8 w-8 items-center justify-center rounded-md hover:bg-white/[0.06] hover:text-[#D4D4D8] transition-colors ${
            feedback === "unhelpful" ? "text-[#D4D4D8] bg-white/[0.08]" : "text-[#A1A1AA]"
          }`}
          title="Needs improvement"
          aria-label="Not helpful"
        >
          <ThumbsDown className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
});

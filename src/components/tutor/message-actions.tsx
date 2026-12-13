"use client";

import { memo, useState } from "react";
import {
  Copy,
  Check,
  RotateCcw,
  BookmarkPlus,
  ThumbsUp,
  ThumbsDown,
  FileDown,
} from "lucide-react";
import { Message } from "@/types";
import { VoiceSpeakerButton } from "./voice-speaker-button";
import { stripChartBlocks } from "@/lib/ai/chart-parser";
import {
  copyAsPlainText,
  downloadAsTxtFile,
  toPlainTextForClipboard,
} from "@/lib/tutor/export-text";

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
    const plain = toPlainTextForClipboard(message.body);
    try {
      await copyAsPlainText(plain);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore if clipboard access is blocked
    }
  };

  const handleDownloadTxt = () => {
    const plain = toPlainTextForClipboard(message.body);
    downloadAsTxtFile(plain, `comega-${message.id.slice(0, 12)}.txt`);
  };

  const handleRegenerateClick = () => {
    if (!onRegenerate || isRegeneratingLocal) return;
    setIsRegeneratingLocal(true);
    onRegenerate();
    setTimeout(() => setIsRegeneratingLocal(false), 1200);
  };

  return (
    <div className="mt-5 flex flex-wrap items-center gap-0.5 text-white select-none">
      {/* 1. Voice Speaker Playback (TTS) */}
      <VoiceSpeakerButton messageId={message.id} rawText={stripChartBlocks(message.body)} />

      {/* 2. Copy Action with Smooth Transition */}
      <button
        onClick={handleCopy}
        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-white hover:bg-white/[0.06] hover:text-white transition-all duration-150 active:scale-[0.92]"
        title="Copy plain text"
        aria-label="Copy plain text"
      >
        <span className="inline-flex items-center justify-center">
          {copied ? (
            <>
              <Check className="h-4 w-4 text-white animate-fade-in" strokeWidth={2.5} />
              <span className="sr-only">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-4 w-4 text-white transition-transform duration-200" strokeWidth={2.5} />
              <span className="sr-only">Copy</span>
            </>
          )}
        </span>
      </button>

      {/* 2b. Download as .txt file */}
      <button
        onClick={handleDownloadTxt}
        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-white hover:bg-white/[0.06] hover:text-white transition-all duration-150 active:scale-[0.92]"
        title="Download as .txt file"
        aria-label="Download response as .txt file"
      >
        <FileDown className="h-4 w-4 text-white" strokeWidth={2.5} />
      </button>

      {/* 3. Regenerate Action with Subtle Loading/Spin Transition */}
      {onRegenerate && (
        <button
          onClick={handleRegenerateClick}
          disabled={isRegeneratingLocal}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-white hover:bg-white/[0.06] hover:text-white transition-all duration-150 active:scale-[0.92] disabled:opacity-50"
          title="Regenerate alternative explanation"
          aria-label="Regenerate response"
        >
          <RotateCcw
            className={`h-4 w-4 text-white transition-transform duration-500 ${
              isRegeneratingLocal ? "animate-spin text-white" : "hover:rotate-45"
            }`}
            strokeWidth={2.5}
          />
          <span className="sr-only">{isRegeneratingLocal ? "Regenerating..." : "Regenerate"}</span>
        </button>
      )}

      {/* 4. Save to Library Action */}
      {onSaveToLibrary && (
        <button
          onClick={() => onSaveToLibrary(message)}
          className={`inline-flex h-8 w-8 items-center justify-center rounded-md text-white transition-all duration-150 active:scale-[0.92] ${
            isSaved
              ? "bg-white/[0.08]"
              : "hover:bg-white/[0.06] hover:text-white"
          }`}
          title="Save note to Library"
          aria-label="Save response to library"
        >
          {isSaved ? (
            <>
              <Check className="h-4 w-4 text-white" strokeWidth={2.5} />
              <span className="sr-only">Saved</span>
            </>
          ) : (
            <>
              <BookmarkPlus className="h-4 w-4 text-white" strokeWidth={2.5} />
              <span className="sr-only">Save Note</span>
            </>
          )}
        </button>
      )}

      {/* 4. Feedback (Helpful / Unhelpful) */}
      <div className="flex items-center gap-0.5">
        <button
          onClick={() => setFeedback((prev) => (prev === "helpful" ? null : "helpful"))}
          className={`flex h-8 w-8 items-center justify-center rounded-md text-white hover:bg-white/[0.06] hover:text-white transition-colors ${
            feedback === "helpful" ? "bg-white/[0.08]" : ""
          }`}
          title="Helpful explanation"
          aria-label="Helpful"
        >
          <ThumbsUp className="h-4 w-4 text-white" strokeWidth={2.5} />
        </button>
        <button
          onClick={() => setFeedback((prev) => (prev === "unhelpful" ? null : "unhelpful"))}
          className={`flex h-8 w-8 items-center justify-center rounded-md text-white hover:bg-white/[0.06] hover:text-white transition-colors ${
            feedback === "unhelpful" ? "bg-white/[0.08]" : ""
          }`}
          title="Needs improvement"
          aria-label="Not helpful"
        >
          <ThumbsDown className="h-4 w-4 text-white" strokeWidth={2.5} />
        </button>
      </div>
    </div>
  );
});

"use client";

import { memo, useEffect, useState } from "react";
import { Volume2, Pause, Play, Square, Loader2 } from "lucide-react";
import { ttsEngine, TTSState } from "@/lib/voice/tts";

interface VoiceSpeakerButtonProps {
  messageId: string;
  rawText: string;
}

export const VoiceSpeakerButton = memo(function VoiceSpeakerButton({
  messageId,
  rawText,
}: VoiceSpeakerButtonProps) {
  const [ttsState, setTtsState] = useState<TTSState>(ttsEngine.getState());

  useEffect(() => {
    const unsubscribe = ttsEngine.subscribe((nextState) => {
      setTtsState(nextState);
    });
    return unsubscribe;
  }, []);

  const isCurrent = ttsState.currentMessageId === messageId;
  const isLoading = isCurrent && ttsState.playbackState === "loading";
  const isPlaying = isCurrent && ttsState.playbackState === "playing";
  const isPaused = isCurrent && ttsState.playbackState === "paused";

  const handleTogglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!rawText.trim()) return;

    if (isLoading) return; // prevent double-click while loading

    if (isPlaying) {
      ttsEngine.pause();
    } else if (isPaused) {
      ttsEngine.resume();
    } else {
      void ttsEngine.play(messageId, rawText);
    }
  };

  const handleStop = (e: React.MouseEvent) => {
    e.stopPropagation();
    ttsEngine.stop();
  };

  return (
    <div className="inline-flex items-center gap-1">
      <button
        onClick={handleTogglePlay}
        disabled={isLoading}
        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] border text-[11px] transition-all duration-200 select-none ${
          isLoading
            ? "bg-white/[0.05] border-white/15 text-[#9CA3AF] cursor-wait"
            : isPlaying
            ? "bg-zinc-500/15 border-zinc-400/35 text-[#D4D4D8] shadow-sm shadow-black/20"
            : isPaused
            ? "bg-white/[0.08] border-white/15 text-[#D4D4D8]"
            : "bg-white/[0.03] hover:bg-white/[0.06] border-white/[0.06] hover:border-zinc-300/30 text-[#9CA3AF] hover:text-white"
        }`}
        title={
          isLoading
            ? "Preparing voice..."
            : isPlaying
            ? "Pause voice"
            : isPaused
            ? "Resume voice"
            : "Listen (Ravi)"
        }
        aria-label={
          isLoading
            ? "Preparing voice"
            : isPlaying
            ? "Pause voice"
            : isPaused
            ? "Resume voice"
            : "Listen with Ravi"
        }
      >
        {isLoading ? (
          <>
            <Loader2 className="w-3 h-3 animate-spin text-[#9CA3AF]" />
            <span className="sr-only">Generating voice...</span>
          </>
        ) : isPlaying ? (
          <>
            {/* Animated Audio Equalizer Waveform Bars */}
            <span className="flex items-end gap-[2px] h-3 w-3.5 pb-0.5">
              <span className="w-[2px] h-full bg-[#D4D4D8] rounded-full animate-audio-bar-1" />
              <span className="w-[2px] h-full bg-[#D4D4D8] rounded-full animate-audio-bar-2" />
              <span className="w-[2px] h-full bg-[#D4D4D8] rounded-full animate-audio-bar-3" />
              <span className="w-[2px] h-full bg-[#D4D4D8] rounded-full animate-audio-bar-4" />
            </span>
            <span className="sr-only">Listening</span>
            <Pause className="w-2.5 h-2.5 ml-0.5 text-[#D4D4D8] fill-current opacity-80" />
          </>
        ) : isPaused ? (
          <>
            <Play className="w-3 h-3 text-[#D4D4D8] fill-current" />
            <span className="sr-only">Resume</span>
          </>
        ) : (
          <>
            <Volume2 className="w-3 h-3 text-[#D4D4D8] transition-transform duration-200 group-hover:scale-105" />
            <span className="sr-only">Listen</span>
          </>
        )}
      </button>

      {/* Stop button (visible only when active for this message) */}
      {(isPlaying || isPaused) && (
        <button
          onClick={handleStop}
          className="p-1 rounded-[6px] bg-white/[0.03] hover:bg-rose-500/15 border border-white/[0.06] hover:border-rose-500/30 text-[#9CA3AF] hover:text-rose-400 transition-colors"
          title="Stop playback"
          aria-label="Stop playback"
        >
          <Square className="w-2.5 h-2.5 fill-current" />
        </button>
      )}
    </div>
  );
});

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { sttEngine } from "@/lib/voice/stt";
import { ttsEngine } from "@/lib/voice/tts";
import type { Message } from "@/types";

type VoicePhase = "listening" | "thinking" | "speaking";

interface VoiceModeOverlayProps {
  modelLabel: string;
  messages: Message[];
  isTyping: boolean;
  onSend: (text: string) => void;
  onInterrupt: () => void;
  onClose: () => void;
}

/** Strip markdown/resource syntax so captions read like spoken language. */
function captionText(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\[[^\]]+\]\([^)]*\)/g, "$1")
    .replace(/[*_>`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function VoiceModeOverlay({
  modelLabel,
  messages,
  isTyping,
  onSend,
  onInterrupt,
  onClose,
}: VoiceModeOverlayProps) {
  const [phase, setPhase] = useState<VoicePhase>("listening");
  const [muted, setMuted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [userCaption, setUserCaption] = useState("");
  const [aiCaption, setAiCaption] = useState("");
  const [seconds, setSeconds] = useState(0);

  const mountedRef = useRef(true);
  const closingRef = useRef(false);
  const phaseRef = useRef<VoicePhase>("listening");
  const mutedRef = useRef(false);
  const orbRef = useRef<HTMLButtonElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const frameRef = useRef<number | null>(null);
  const startTimeRef = useRef<number | null>(null);
  const lastSecondRef = useRef(0);
  const levelRef = useRef(0);
  const targetRef = useRef(0);
  const pendingReplyRef = useRef(false);
  const baselineIdRef = useRef<string | null>(null);
  const messagesRef = useRef(messages);
  const startListeningRef = useRef<() => Promise<void>>(async () => undefined);
  // Track if we've already sent a final transcript for this listening session
  const hasSentFinalRef = useRef(false);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const setPhaseState = useCallback((next: VoicePhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const stopAnalyser = useCallback(() => {
    // The visual rAF loop is owned by the overlay effect, not the microphone.
    analyserRef.current = null;
    const context = contextRef.current;
    contextRef.current = null;
    if (context && context.state !== "closed") void context.close().catch(() => undefined);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    levelRef.current = 0;
    targetRef.current = 0;
    orbRef.current?.style.setProperty("--lvl", "0");
  }, []);

  const ensureMicrophone = useCallback(async (): Promise<boolean> => {
    const live = streamRef.current?.getAudioTracks().some((track) => track.readyState === "live");
    if (live) return true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current || closingRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return false;
      }
      streamRef.current = stream;
      try {
        const AudioContextClass =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioContextClass) throw new Error("AudioContext unavailable");
        const context = new AudioContextClass();
        const analyser = context.createAnalyser();
        analyser.fftSize = 512;
        context.createMediaStreamSource(stream).connect(analyser);
        contextRef.current = context;
        analyserRef.current = analyser;
        if (context.state === "suspended") void context.resume();
      } catch (analysisError) {
        console.warn("Voice mode: level analysis unavailable:", analysisError);
      }
      return true;
    } catch {
      setError("Microphone access was denied. Allow microphone access in your browser, then retry.");
      mutedRef.current = true;
      setMuted(true);
      return false;
    }
  }, []);

  const startListening = useCallback(async () => {
    if (!mountedRef.current || closingRef.current || mutedRef.current) return;
    if (!(await ensureMicrophone())) return;
    setError(null);
    if (sttEngine.getIsListening()) sttEngine.stop();

    // Reset the sent-final flag for new listening session
    hasSentFinalRef.current = false;
    setPhaseState("listening");

    if (!sttEngine.getIsSupported()) {
      setError("Speech recognition isn't supported in this browser. Try Chrome or Edge.");
      mutedRef.current = true;
      setMuted(true);
      stopAnalyser();
      return;
    }

    sttEngine.start({
      onTranscript: (transcript, isFinal) => {
        // Update caption in real-time for both interim and final
        setUserCaption(transcript);

        // Only send to backend when we have a FINAL transcript
        // and we haven't already sent one for this session
        if (!isFinal || !transcript.trim() || pendingReplyRef.current || hasSentFinalRef.current) {
          return;
        }

        // Mark as sent to prevent duplicate submissions
        hasSentFinalRef.current = true;
        pendingReplyRef.current = true;

        const previous = [...messagesRef.current].reverse().find((item) => item.role === "assistant");
        baselineIdRef.current = previous?.id ?? null;
        setPhaseState("thinking");
        setAiCaption("");
        onSend(transcript.trim());
      },
      onListeningChange: (listening) => {
        if (
          !listening &&
          phaseRef.current === "listening" &&
          !mutedRef.current &&
          !pendingReplyRef.current &&
          !closingRef.current
        ) {
          // STT engine stopped without sending a final transcript (e.g., user was silent)
          // Restart listening after a brief pause
          window.setTimeout(() => void startListeningRef.current(), 300);
        }
      },
      onError: (reason) => {
        if (reason === "not-allowed" || reason === "service-not-allowed") {
          setError("Microphone access was denied. Allow microphone access in your browser, then retry.");
          mutedRef.current = true;
          setMuted(true);
          stopAnalyser();
        } else if (reason !== "no-speech" && reason !== "aborted" && reason !== "max-time-reached") {
          // max-time-reached is not an error, just a natural timeout
          setError("Voice input stopped unexpectedly. Tap Retry to try again.");
          mutedRef.current = true;
          setMuted(true);
          stopAnalyser();
        }
      },
    });
  }, [ensureMicrophone, onSend, setPhaseState, stopAnalyser]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  // Visual loop: synthesised motion when the mic is unavailable, real analyser
  // data while listening, and the reference's speaking rhythm while replying.
  useEffect(() => {
    const analyserSamples = new Uint8Array(512);
    const loop = (timestamp: number) => {
      if (!mountedRef.current) return;
      if (startTimeRef.current === null) startTimeRef.current = timestamp;
      const elapsed = (timestamp - startTimeRef.current) / 1000;
      const speakingLevel = 0.35 + 0.3 * Math.abs(Math.sin(elapsed * 5.1)) * Math.abs(Math.sin(elapsed * 2.3));
      const idleLevel = 0.15 + 0.25 * Math.abs(Math.sin(elapsed * 3.7)) * Math.abs(Math.sin(elapsed * 1.3));
      const analyser = analyserRef.current;

      if (!analyser) {
        targetRef.current =
          phaseRef.current === "speaking"
            ? speakingLevel
            : phaseRef.current === "listening" && !mutedRef.current
              ? idleLevel
              : 0;
      } else if (phaseRef.current === "listening" && !mutedRef.current) {
        analyser.getByteTimeDomainData(analyserSamples);
        let sum = 0;
        for (let index = 0; index < analyserSamples.length; index += 1) {
          const sample = (analyserSamples[index] - 128) / 128;
          sum += sample * sample;
        }
        targetRef.current = Math.min(
          1,
          Math.sqrt(sum / analyserSamples.length) * 5
        );
      } else if (phaseRef.current === "speaking") {
        targetRef.current = speakingLevel;
      } else {
        targetRef.current = 0;
      }

      levelRef.current += (targetRef.current - levelRef.current) * 0.14;
      if (orbRef.current) {
        orbRef.current.style.setProperty("--lvl", levelRef.current.toFixed(3));
        const className = mutedRef.current
          ? "orb muted"
          : phaseRef.current === "thinking"
            ? "orb thinking"
            : phaseRef.current === "listening" && levelRef.current < 0.05
              ? "orb idle"
              : "orb";
        if (orbRef.current.className !== className) orbRef.current.className = className;
      }

      const wholeSeconds = Math.floor(elapsed);
      if (wholeSeconds !== lastSecondRef.current) {
        lastSecondRef.current = wholeSeconds;
        setSeconds(wholeSeconds);
      }
      frameRef.current = requestAnimationFrame(loop);
    };
    frameRef.current = requestAnimationFrame(loop);
    const enterTimer = window.setTimeout(() => setVisible(true), 20);
    return () => {
      window.clearTimeout(enterTimer);
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    };
  }, []);

  useEffect(() => {
    if (!pendingReplyRef.current || isTyping) return;
    const last = [...messages].reverse().find((item) => item.role === "assistant");
    if (!last || !last.body.trim() || last.error || last.id === baselineIdRef.current) return;
    pendingReplyRef.current = false;
    setAiCaption(captionText(last.body));
    setPhaseState("speaking");
    ttsEngine.play(`voice-${last.id}`, last.body);
  }, [messages, isTyping, setPhaseState]);

  useEffect(() => {
    return ttsEngine.subscribe((tts) => {
      if (tts.playbackState === "idle" && phaseRef.current === "speaking") {
        void startListeningRef.current();
      }
    });
  }, []);

  const retry = useCallback(() => {
    setError(null);
    mutedRef.current = false;
    setMuted(false);
    void startListeningRef.current();
  }, []);

  const toggleMute = useCallback(() => {
    const nextMuted = !mutedRef.current;
    mutedRef.current = nextMuted;
    setMuted(nextMuted);
    if (nextMuted) {
      sttEngine.stop();
      // Stop the tracks outright so the browser's mic indicator turns off.
      stopAnalyser();
      setUserCaption("");
      setAiCaption("");
      setPhaseState("listening");
    } else {
      void startListeningRef.current();
    }
  }, [setPhaseState, stopAnalyser]);

  const interruptAndListen = useCallback(() => {
    ttsEngine.stop();
    onInterrupt();
    pendingReplyRef.current = false;
    setUserCaption("");
    setAiCaption("");
    void startListeningRef.current();
  }, [onInterrupt]);

  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    sttEngine.stop();
    // Release the mic immediately, not after the fade-out.
    stopAnalyser();
    setVisible(false);
    window.setTimeout(() => {
      if (!mountedRef.current) return;
      ttsEngine.stop();
      onClose();
    }, 350);
  }, [onClose, stopAnalyser]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [close]);

  useEffect(() => {
    mountedRef.current = true;
    void startListeningRef.current();
    return () => {
      mountedRef.current = false;
      sttEngine.stop();
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      const context = contextRef.current;
      if (context && context.state !== "closed") void context.close().catch(() => undefined);
      if (!closingRef.current) ttsEngine.stop();
    };
  }, []);

  const stateLabel = muted
    ? "Microphone is muted"
    : phase === "listening"
      ? "Listening…"
      : phase === "thinking"
        ? "Thinking…"
        : "Speaking…";
  const minutes = Math.floor(seconds / 60);
  const timer = `${minutes}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <section
      className={`voice${visible ? " on" : ""}`}
      role="dialog"
      aria-label="Voice mode"
      aria-hidden={!visible}
    >
      <div className="top">
        <span className="model">{modelLabel}</span>
        <span className="timer" aria-label="Call duration">
          {timer}
        </span>
      </div>

      <div className="stage">
        <button
          ref={orbRef}
          type="button"
          className="orb idle"
          onClick={interruptAndListen}
          aria-label="Tap to interrupt and start listening"
        >
          <i className="halo" aria-hidden="true" />
          <i className="core" aria-hidden="true" />
          <i className="sheen" aria-hidden="true" />
        </button>

        <div className="text">
          <div className="state" aria-live="polite">
            {stateLabel}
          </div>
          <div className="cap" aria-live="polite">
            {userCaption ? <em>{userCaption}</em> : null}
            {aiCaption ? (
              <>
                {userCaption ? <br /> : null}
                {aiCaption}
              </>
            ) : null}
          </div>
          {error ? (
            <div role="alert" className="voice-error">
              <span>{error}</span>
              <button type="button" onClick={retry} aria-label="Retry voice input">
                Retry
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <div className="dock">
        <button
          type="button"
          className={`ctl${muted ? " on" : ""}`}
          onClick={toggleMute}
          aria-label={muted ? "Unmute microphone" : "Mute microphone"}
          aria-pressed={muted}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
            {muted ? <path d="M4 4l16 16" /> : null}
          </svg>
        </button>
        <button
          type="button"
          className="ctl end"
          onClick={close}
          aria-label="End voice mode"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
    </section>
  );
}
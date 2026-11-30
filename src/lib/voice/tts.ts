/**
 * Comega Global Text-to-Speech (TTS) Engine
 * Primary Voice: Microsoft Ravi (Indian English / Hinglish Male Voice)
 * Optimized for:
 * - Smart, brisk pacing (rate 1.15) for natural, lively comprehension
 * - Total emoji suppression (emojis, pictographs & symbols completely filtered out)
 * - Accurate English, Hindi, and Hinglish pronunciation
 * - Chunked sentence delivery for zero browser timeout glitches
 */

import { prepareTextForSpeech, detectLanguage } from "./language-detector";

export type TTSPlaybackState = "idle" | "loading" | "playing" | "paused";

export interface TTSState {
  currentMessageId: string | null;
  playbackState: TTSPlaybackState;
  activeVoiceName: string | null;
  error: string | null;
}

type StateListener = (state: TTSState) => void;

class TTSEngine {
  private currentMessageId: string | null = null;
  private playbackState: TTSPlaybackState = "idle";
  private activeVoiceName: string | null = null;
  private error: string | null = null;
  private listeners: Set<StateListener> = new Set();

  private voices: SpeechSynthesisVoice[] = [];
  private sentenceQueue: string[] = [];
  private currentSentenceIndex = 0;
  private selectedVoice: SpeechSynthesisVoice | null = null;
  private playbackId = 0;
  private keepAliveTimer: number | null = null;

  constructor() {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      this.loadVoices();
      window.speechSynthesis.onvoiceschanged = () => {
        this.loadVoices();
      };
    }
  }

  private loadVoices() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    this.voices = window.speechSynthesis.getVoices();
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getState(): TTSState {
    return {
      currentMessageId: this.currentMessageId,
      playbackState: this.playbackState,
      activeVoiceName: this.activeVoiceName,
      error: this.error,
    };
  }

  private notify() {
    const state = this.getState();
    this.listeners.forEach((fn) => {
      try {
        fn(state);
      } catch (e) {
        console.error("TTS listener error:", e);
      }
    });
  }

  /**
   * Static Voice Selection:
   * 1. Microsoft Ravi (Primary: Indian English / Hinglish male voice)
   * 2. Any Ravi variation (Natural / Online / Local)
   * 3. Fallback: Indian English (en-IN) or Microsoft Hemant/Prabhat
   */
  private getBestVoice(): SpeechSynthesisVoice | null {
    if (this.voices.length === 0) {
      this.loadVoices();
    }

    // 1. Static Match: Microsoft Ravi
    const ravi = this.voices.find(
      (v) =>
        v.name.toLowerCase().includes("ravi")
    );
    if (ravi) return ravi;

    // 2. High-quality Indian English voice (e.g., en-IN Natural / Heera / Neerja)
    const indianEnglish = this.voices.find(
      (v) =>
        v.lang.toLowerCase().replace("_", "-") === "en-in" ||
        (v.name.toLowerCase().includes("india") && v.lang.toLowerCase().startsWith("en"))
    );
    if (indianEnglish) return indianEnglish;

    // 3. Indian Hindi voice (Hemant / Prabhat)
    const indianHindi = this.voices.find(
      (v) =>
        v.name.toLowerCase().includes("hemant") ||
        v.name.toLowerCase().includes("prabhat")
    );
    if (indianHindi) return indianHindi;

    // 4. Any English Natural/Neural voice
    const naturalVoice = this.voices.find(
      (v) =>
        v.lang.toLowerCase().startsWith("en") &&
        (v.name.toLowerCase().includes("natural") || v.name.toLowerCase().includes("neural"))
    );
    return naturalVoice || this.voices[0] || null;
  }

  /**
   * Cleans text and splits into concise sentence chunks
   */
  private prepareSpeechChunks(text: string): string[] {
    const cleaned = prepareTextForSpeech(text);
    if (!cleaned) return [];

    // Additional security layer to guarantee NO emojis ever reach the speech synthesizer
    const noEmojis = cleaned
      .replace(/\p{Extended_Pictographic}/gu, "")
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
      .trim();

    if (!noEmojis) return [];

    // Split on sentence boundaries (. ! ? \n)
    const matches = noEmojis.match(/[^.!?\n]+[.!?\n]*/g);
    if (!matches || matches.length === 0) {
      return [noEmojis];
    }
    return matches.map((s) => s.trim()).filter((s) => s.length > 0);
  }

  /**
   * Play the message text with Microsoft Ravi
   */
  public play(messageId: string, rawText: string): void {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      console.warn("Speech Synthesis is not supported in this browser.");
      return;
    }

    if (!rawText.trim()) return;

    // Stop previous utterance cleanly
    this.stop();

    const chunks = this.prepareSpeechChunks(rawText);
    if (chunks.length === 0) return;

    this.selectedVoice = this.getBestVoice();
    this.activeVoiceName = this.selectedVoice ? this.selectedVoice.name : "Microsoft Ravi (or System)";
    this.sentenceQueue = chunks;
    this.currentSentenceIndex = 0;
    this.currentMessageId = messageId;
    this.playbackState = "playing";
    this.error = null;
    const playbackId = ++this.playbackId;
    this.notify();

    this.speakAll(chunks, playbackId);
  }

  /**
   * Queue every chunk up front. Waiting for each utterance's onend before
   * speaking the next one introduces a visible pause between sentences; the
   * browser's own queue plays them back-to-back without that JS gap.
   */
  private speakAll(chunks: string[], playbackId: number) {
    chunks.forEach((sentence, index) => {
      const utter = new SpeechSynthesisUtterance(sentence);

      if (this.selectedVoice) {
        utter.voice = this.selectedVoice;
        utter.lang = this.selectedVoice.lang || "en-IN";
      } else {
        const detected = detectLanguage(sentence);
        utter.lang = detected === "hi-IN" ? "hi-IN" : detected === "en-IN" ? "en-IN" : "en-US";
      }

      // Brisk, human-like pace — no drawn-out pauses between sentences.
      utter.rate = 1.28;
      utter.pitch = 1.0;

      const isLast = index === chunks.length - 1;
      utter.onend = () => {
        if (playbackId !== this.playbackId || !isLast) return;
        this.resetState();
      };
      utter.onerror = (event) => {
        if (playbackId !== this.playbackId) return;
        if (event.error !== "interrupted" && event.error !== "canceled") {
          console.error("TTS playback error:", event);
        }
        if (isLast) this.resetState();
      };

      window.speechSynthesis.speak(utter);
    });

    // Chromium silently stops long utterances unless speech is nudged awake.
    this.startKeepAlive(playbackId);
  }

  private startKeepAlive(playbackId: number) {
    this.clearKeepAlive();
    this.keepAliveTimer = window.setInterval(() => {
      if (playbackId !== this.playbackId) {
        this.clearKeepAlive();
        return;
      }
      if (
        this.playbackState === "playing" &&
        window.speechSynthesis.speaking &&
        !window.speechSynthesis.paused
      ) {
        window.speechSynthesis.resume();
      }
    }, 8000);
  }

  private clearKeepAlive() {
    if (this.keepAliveTimer !== null) {
      window.clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
  }

  public pause() {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      if (this.playbackState === "playing") {
        window.speechSynthesis.pause();
        this.playbackState = "paused";
        this.notify();
      }
    }
  }

  public resume() {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      if (this.playbackState === "paused") {
        window.speechSynthesis.resume();
        this.playbackState = "playing";
        this.notify();
      }
    }
  }

  public stop() {
    this.playbackId += 1;
    this.clearKeepAlive();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    this.resetState();
  }

  private resetState() {
    this.clearKeepAlive();
    this.currentMessageId = null;
    this.playbackState = "idle";
    this.activeVoiceName = null;
    this.sentenceQueue = [];
    this.currentSentenceIndex = 0;
    this.error = null;
    this.notify();
  }
}

// Global Singleton
export const ttsEngine = new TTSEngine();

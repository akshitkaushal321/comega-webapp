/**
 * Comega Speech-to-Text (STT) Client Controller
 * Native real-time streaming speech recognition with multilingual support (Hindi, English, Hinglish).
 * Enhanced with intelligent endpoint detection, auto-finalization, and pause handling.
 */

export interface STTCallbacks {
  onTranscript: (transcript: string, isFinal: boolean) => void;
  onListeningChange: (isListening: boolean) => void;
  onError?: (error: string) => void;
}

interface SpeechRecognitionItem {
  transcript: string;
}

interface SpeechRecognitionResultItem {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionItem;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultItem;
  };
}

interface SpeechRecognitionErrorLike {
  error: string;
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

/**
 * Configuration for STT endpoint detection and auto-finalization.
 */
interface STTEndpointConfig {
  /** Minimum silence duration (ms) after final result before auto-finalizing. */
  silenceTimeout: number;
  /** Maximum time (ms) to wait for a final result after interim results stop. */
  maxInterimWait: number;
  /** Minimum speech duration (ms) before considering it valid. */
  minSpeechDuration: number;
  /** Maximum total recording time (ms) before forced finalization. */
  maxRecordingTime: number;
}

const DEFAULT_ENDPOINT_CONFIG: STTEndpointConfig = {
  silenceTimeout: 1200,      // 1.2s of silence after final result
  maxInterimWait: 2500,      // 2.5s max wait after last interim
  minSpeechDuration: 500,    // 0.5s minimum speech
  maxRecordingTime: 60000,   // 60s hard limit
};

export class STTEngine {
  private recognition: BrowserSpeechRecognition | null = null;
  private isListening = false;
  private callbacks: STTCallbacks | null = null;
  private isSupported = false;
  private currentLanguage = "en-IN";

  // Endpoint detection state
  private finalResultReceived = false;
  private lastResultTime = 0;
  private speechStartTime = 0;
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private interimWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private maxRecordingTimer: ReturnType<typeof setTimeout> | null = null;
  private endpointConfig: STTEndpointConfig = DEFAULT_ENDPOINT_CONFIG;
  private accumulatedFinalTranscript = "";
  private pendingInterimTranscript = "";
  private hasEmittedFinal = false;

  constructor(config?: Partial<STTEndpointConfig>) {
    if (config) {
      this.endpointConfig = { ...DEFAULT_ENDPOINT_CONFIG, ...config };
    }

    if (typeof window !== "undefined") {
      const windowWithSpeech = window as unknown as {
        SpeechRecognition?: SpeechRecognitionConstructor;
        webkitSpeechRecognition?: SpeechRecognitionConstructor;
      };

      const SpeechRecognition =
        windowWithSpeech.SpeechRecognition ||
        windowWithSpeech.webkitSpeechRecognition;

      if (SpeechRecognition) {
        this.isSupported = true;
        this.recognition = new SpeechRecognition();
        this.recognition.continuous = true;
        this.recognition.interimResults = true;
        this.recognition.lang = this.currentLanguage;
        this.setupRecognitionListeners();
      }
    }
  }

  public getIsSupported(): boolean {
    return this.isSupported;
  }

  public getIsListening(): boolean {
    return this.isListening;
  }

  public setLanguage(lang: "en-IN" | "hi-IN" | "en-US") {
    this.currentLanguage = lang;
    if (this.recognition) {
      this.recognition.lang = lang;
    }
  }

  public setEndpointConfig(config: Partial<STTEndpointConfig>) {
    this.endpointConfig = { ...this.endpointConfig, ...config };
  }

  private clearTimers() {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    if (this.interimWaitTimer) {
      clearTimeout(this.interimWaitTimer);
      this.interimWaitTimer = null;
    }
    if (this.maxRecordingTimer) {
      clearTimeout(this.maxRecordingTimer);
      this.maxRecordingTimer = null;
    }
  }

  private resetEndpointState() {
    this.finalResultReceived = false;
    this.lastResultTime = 0;
    this.speechStartTime = 0;
    this.accumulatedFinalTranscript = "";
    this.pendingInterimTranscript = "";
    this.hasEmittedFinal = false;
    this.clearTimers();
  }

  private startMaxRecordingTimer() {
    this.maxRecordingTimer = setTimeout(() => {
      if (this.isListening && this.recognition) {
        this.finalizeAndStop("max-time-reached");
      }
    }, this.endpointConfig.maxRecordingTime);
  }

  private scheduleAutoFinalize(reason: "silence" | "interim-timeout") {
    if (this.hasEmittedFinal) return;

    const delay = reason === "silence"
      ? this.endpointConfig.silenceTimeout
      : this.endpointConfig.maxInterimWait;

    this.silenceTimer = setTimeout(() => {
      if (this.isListening && !this.hasEmittedFinal) {
        this.finalizeAndStop(reason);
      }
    }, delay);
  }

  private finalizeAndStop(_reason: string) {
    if (!this.recognition || !this.isListening) return;

    // Emit the accumulated final transcript if we have one
    const finalTranscript = this.accumulatedFinalTranscript.trim();
    if (finalTranscript && !this.hasEmittedFinal) {
      this.callbacks?.onTranscript(finalTranscript, true);
      this.hasEmittedFinal = true;
    }

    this.clearTimers();
    try {
      this.recognition.stop();
    } catch {
      // Ignored
    }
    this.isListening = false;
    this.callbacks?.onListeningChange(false);
  }

  private setupRecognitionListeners() {
    if (!this.recognition) return;

    this.recognition.onstart = () => {
      this.isListening = true;
      this.resetEndpointState();
      this.speechStartTime = Date.now();
      this.startMaxRecordingTimer();
      this.callbacks?.onListeningChange(true);
    };

    this.recognition.onresult = (event: SpeechRecognitionEventLike) => {
      const now = Date.now();
      this.lastResultTime = now;

      let newFinalTranscript = "";
      let newInterimTranscript = "";

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (!result || !result[0]) continue;
        const text = result[0].transcript;
        if (result.isFinal) {
          newFinalTranscript += text;
        } else {
          newInterimTranscript += text;
        }
      }

      // Handle final results
      if (newFinalTranscript.trim()) {
        this.finalResultReceived = true;
        this.accumulatedFinalTranscript += newFinalTranscript;
        this.pendingInterimTranscript = "";

        // Clear interim wait timer since we got a final result
        if (this.interimWaitTimer) {
          clearTimeout(this.interimWaitTimer);
          this.interimWaitTimer = null;
        }

        // Schedule silence-based auto-finalization
        this.scheduleAutoFinalize("silence");
      }

      // Handle interim results
      if (newInterimTranscript.trim()) {
        this.pendingInterimTranscript = newInterimTranscript;

        // If we had a final result before, extend the silence timer
        if (this.finalResultReceived) {
          this.scheduleAutoFinalize("silence");
        } else {
          // No final result yet - schedule interim timeout
          if (this.interimWaitTimer) {
            clearTimeout(this.interimWaitTimer);
          }
          this.interimWaitTimer = setTimeout(() => {
            if (this.isListening && !this.hasEmittedFinal && this.pendingInterimTranscript.trim()) {
              // Treat accumulated interim as final after timeout
              this.finalResultReceived = true;
              this.accumulatedFinalTranscript = this.pendingInterimTranscript;
              this.pendingInterimTranscript = "";
              this.scheduleAutoFinalize("silence");
            }
          }, this.endpointConfig.maxInterimWait);
        }
      }

      // Emit transcripts to callback
      const finalText = this.accumulatedFinalTranscript.trim();
      const interimText = this.pendingInterimTranscript.trim();

      if (finalText) {
        this.callbacks?.onTranscript(finalText, true);
      } else if (interimText) {
        this.callbacks?.onTranscript(interimText, false);
      }
    };

    this.recognition.onerror = (event: SpeechRecognitionErrorLike) => {
      // Don't treat user silence ("no-speech") or abort as fatal errors
      if (event.error !== "no-speech" && event.error !== "aborted") {
        console.warn("Speech recognition error:", event.error);
        this.callbacks?.onError?.(event.error);
      }
      this.clearTimers();
      this.isListening = false;
      this.callbacks?.onListeningChange(false);
    };

    this.recognition.onend = () => {
      this.clearTimers();
      this.isListening = false;
      this.callbacks?.onListeningChange(false);
    };
  }

  public start(callbacks: STTCallbacks) {
    if (!this.recognition) {
      callbacks.onError?.("Speech recognition is not supported in this browser.");
      return;
    }

    this.callbacks = callbacks;

    if (this.isListening) {
      this.stop();
      return;
    }

    try {
      this.recognition.start();
    } catch {
      // If already started or browser throws, restart safely
      try {
        this.recognition.stop();
        setTimeout(() => {
          this.recognition?.start();
        }, 150);
      } catch {
        // Ignored
      }
    }
  }

  public stop() {
    if (this.recognition && this.isListening) {
      try {
        this.recognition.stop();
      } catch {
        // Ignored
      }
    }
    this.clearTimers();
    this.isListening = false;
    this.callbacks?.onListeningChange(false);
  }

  public toggle(callbacks: STTCallbacks) {
    if (this.isListening) {
      this.stop();
    } else {
      this.start(callbacks);
    }
  }
}

export const sttEngine = new STTEngine();
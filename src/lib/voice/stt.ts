/**
 * Comega Speech-to-Text (STT) Client Controller
 * Native real-time streaming speech recognition with multilingual support (Hindi, English, Hinglish).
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

export class STTEngine {
  private recognition: BrowserSpeechRecognition | null = null;
  private isListening = false;
  private callbacks: STTCallbacks | null = null;
  private isSupported = false;
  private currentLanguage = "en-IN"; // en-IN handles Indian English and Hinglish seamlessly

  constructor() {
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

  private setupRecognitionListeners() {
    if (!this.recognition) return;

    this.recognition.onstart = () => {
      this.isListening = true;
      this.callbacks?.onListeningChange(true);
    };

    this.recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let finalTranscript = "";
      let interimTranscript = "";

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (!result || !result[0]) continue;
        const text = result[0].transcript;
        if (result.isFinal) {
          finalTranscript += text;
        } else {
          interimTranscript += text;
        }
      }

      if (finalTranscript.trim()) {
        this.callbacks?.onTranscript(finalTranscript.trim(), true);
      } else if (interimTranscript.trim()) {
        this.callbacks?.onTranscript(interimTranscript.trim(), false);
      }
    };

    this.recognition.onerror = (event: SpeechRecognitionErrorLike) => {
      // Don't treat user silence ("no-speech") or abort as fatal errors
      if (event.error !== "no-speech" && event.error !== "aborted") {
        console.warn("Speech recognition error:", event.error);
        this.callbacks?.onError?.(event.error);
      }
      this.isListening = false;
      this.callbacks?.onListeningChange(false);
    };

    this.recognition.onend = () => {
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

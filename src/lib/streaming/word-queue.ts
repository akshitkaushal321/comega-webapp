/**
 * ChatGPT-style streaming reveal.
 *
 * Provider chunks often contain several words (sometimes whole paragraphs).
 * This queue holds everything that arrived and releases exactly ONE word per
 * tick, so each new word mounts as its own keyed span and runs its fade-in.
 * There is deliberately no batch catch-up: the visual rhythm takes priority
 * over how fast the provider emitted the text.
 *
 * Pure timer logic — no React, no DOM — so it can be unit tested.
 */

/** Take the next complete word (with its trailing whitespace) off the buffer. */
export function takeCompleteWord(buffer: string): { word: string; rest: string } | null {
  // A word only counts as complete once the whitespace after it has arrived, so
  // a half-written word is never flashed on screen and then re-rendered.
  const match = buffer.match(/^(\s*\S+\s+)/);
  if (!match) return null;
  return { word: match[0], rest: buffer.slice(match[0].length) };
}

export interface WordQueueOptions {
  /** Called with the full revealed text whenever a word is added. */
  onReveal: (visible: string) => void;
  /** Milliseconds per word while streaming. 46ms ≈ 22 words/second. */
  wordDelayMs?: number;
  /** Milliseconds per word for the final tail. Slightly quicker than streaming. */
  flushWordDelayMs?: number;
}

export class WordRevealQueue {
  private pending = "";
  private visible = "";
  private timer: ReturnType<typeof setTimeout> | null = null;
  private flushing = false;
  private stopped = false;
  private readonly drainResolvers: Array<() => void> = [];
  private readonly options: WordQueueOptions;
  private readonly wordDelayMs: number;
  private readonly flushWordDelayMs: number;

  constructor(options: WordQueueOptions) {
    this.options = options;
    // A relaxed cadence: each word gets enough time to finish its fade-in
    // before the next one starts, which is what gives the Gemini-style rhythm.
    this.wordDelayMs = options.wordDelayMs ?? 46;
    this.flushWordDelayMs = options.flushWordDelayMs ?? 32;
  }

  /** Queue a provider chunk. */
  push(chunk: string) {
    if (this.stopped || !chunk) return;
    this.pending += chunk;
    this.ensureTimer();
  }

  /** Drop everything shown so far (used when a response is restarted). */
  reset() {
    this.clearTimer();
    this.pending = "";
    this.visible = "";
    this.flushing = false;
    this.options.onReveal("");
  }

  /**
   * Switch to the tail cadence. Still one word per tick — the last words keep
   * fading in individually instead of appearing all at once.
   */
  flushFast() {
    if (this.stopped) return;
    this.flushing = true;
    this.ensureTimer();
  }

  /** Resolves once every queued word has been revealed, or the signal aborts. */
  drain(signal?: AbortSignal): Promise<void> {
    if (this.stopped || !this.pending) return Promise.resolve();
    return new Promise<void>((resolve) => {
      if (signal?.aborted) { this.stop(); return; }
      const onAbort = () => this.stop();
      signal?.addEventListener("abort", onAbort, { once: true });
      this.drainResolvers.push(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      });
    });
  }

  /** Stop pacing and forget any queued text. Safe to call more than once. */
  stop() {
    this.stopped = true;
    this.clearTimer();
    this.pending = "";
    this.resolveDrain();
  }

  /**
   * One exact timeout per word instead of a 16ms polling interval. Polling
   * woke the main thread ~60×/second even when no word was due; scheduling the
   * next reveal directly is cheaper and keeps the cadence perfectly even while
   * the rest of the page is streaming.
   */
  private ensureTimer() {
    if (this.timer !== null || this.stopped) return;
    const perWord = this.flushing ? this.flushWordDelayMs : this.wordDelayMs;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.tick();
    }, perWord);
  }

  private clearTimer() {
    if (this.timer === null) return;
    clearTimeout(this.timer);
    this.timer = null;
  }

  private tick() {
    if (this.stopped) return;

    const word = takeCompleteWord(this.pending);
    if (word) {
      this.pending = word.rest;
      this.visible += word.word;
    } else if (!this.flushing && this.pending.length >= 24) {
      // Languages without spaces (or a very long unbroken token) would
      // otherwise stay invisible until the stream ends.
      this.visible += this.pending;
      this.pending = "";
    } else if (this.flushing && this.pending) {
      // Last word of the answer: no trailing whitespace will ever arrive.
      this.visible += this.pending;
      this.pending = "";
    } else {
      // Only a partial word buffered — wait for its whitespace to arrive.
      if (this.pending) this.ensureTimer();
      return;
    }

    this.options.onReveal(this.visible);
    if (this.flushing && !this.pending) {
      this.resolveDrain();
      return;
    }
    if (this.pending) this.ensureTimer();
  }

  private resolveDrain() {
    if (!this.drainResolvers.length) return;
    this.options.onReveal(this.visible);
    for (const resolve of this.drainResolvers.splice(0)) resolve();
  }
}

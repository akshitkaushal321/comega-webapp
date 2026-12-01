/**
 * Pure utilities for Comega's AI Tutor input composer.
 * Kept framework-agnostic so height clamping, IME guards, and prompt
 * formatting can be unit-tested directly without a DOM or React tree.
 */

export const COMPOSER_MIN_HEIGHT = 60;
export const COMPOSER_MAX_HEIGHT = 196;

export interface ComposerHeightMetrics {
  height: number;
  overflowY: "hidden" | "auto";
}

/**
 * Computes the clamped textarea height and overflow mode from its measured
 * `scrollHeight`. Always stays at least `minHeight` (~60px) and enables
 * internal vertical scrolling once content exceeds `maxHeight` (~196px).
 */
export function computeComposerHeight(
  scrollHeight: number,
  minHeight: number = COMPOSER_MIN_HEIGHT,
  maxHeight: number = COMPOSER_MAX_HEIGHT
): ComposerHeightMetrics {
  const safeScrollHeight = Number.isFinite(scrollHeight) && scrollHeight > 0 ? scrollHeight : minHeight;
  const height = Math.max(minHeight, Math.min(safeScrollHeight, maxHeight));
  return {
    height,
    overflowY: safeScrollHeight > maxHeight ? "auto" : "hidden",
  };
}

/**
 * Measures and updates a controlled `<textarea>` element's height.
 * Resets height to `"auto"` before reading `scrollHeight` so deleting lines
 * or clearing text after sending shrinks the box back to `COMPOSER_MIN_HEIGHT`.
 */
export function syncTextareaHeight(
  element: HTMLTextAreaElement | null,
  minHeight: number = COMPOSER_MIN_HEIGHT,
  maxHeight: number = COMPOSER_MAX_HEIGHT
): ComposerHeightMetrics | null {
  if (!element) return null;
  element.style.height = "auto";
  const metrics = computeComposerHeight(element.scrollHeight, minHeight, maxHeight);
  element.style.height = `${metrics.height}px`;
  element.style.overflowY = metrics.overflowY;
  return metrics;
}

export interface KeyDownDecisionInput {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
  nativeIsComposing?: boolean;
  keyCode?: number;
}

/**
 * Returns true when a keydown event should submit the composer message:
 * - `Enter` without `Shift` submits
 * - `Shift+Enter` inserts a newline
 * - Active IME composition (`isComposing`, `nativeIsComposing`, or `keyCode === 229`)
 *   never submits accidentally.
 */
export function shouldSubmitOnKeyDown({
  key,
  shiftKey,
  isComposing,
  nativeIsComposing = false,
  keyCode,
}: KeyDownDecisionInput): boolean {
  if (key !== "Enter" || shiftKey) return false;
  if (isComposing || nativeIsComposing || keyCode === 229) return false;
  return true;
}

export interface BuildComposerPromptInput {
  text: string;
  chip?: { id: string; label: string } | null;
  attachmentCount: number;
}

/**
 * Formats the final prompt string from the trimmed draft, optional suggestion
 * chip, and attachment presence. Returns `""` when there is nothing to send.
 */
export function buildComposerPrompt({
  text,
  chip,
  attachmentCount,
}: BuildComposerPromptInput): string {
  const trimmed = text.trim();
  if (!trimmed && !chip && attachmentCount === 0) return "";

  if (chip) {
    if (chip.id === "Write Code") {
      return trimmed ? `[${chip.label}] Write code for: ${trimmed}` : `[${chip.label}]`;
    }
    return trimmed ? `[${chip.label}] ${trimmed}` : `[${chip.label}]`;
  }

  return trimmed || (attachmentCount > 0 ? "Please analyse these attachments." : "");
}

/**
 * Display-layer cleanup for AI Tutor responses.
 *
 * Verification/epistemic tags are used internally by the validator but must
 * never be shown in the response UI. Likewise, raw URLs are never rendered as
 * visible text — sources are shown through compact citation badges instead.
 *
 * This module is display-only: it does not alter validation or retrieval.
 */

/** Inline epistemic/verification labels emitted by generation prompts. */
const VERIFICATION_TAG_PATTERN =
  /\[(?:Verified\s*Fact|Unverified|Estimate|Strategic\s*Judgment|Verified|Partially\s*Verified)\]\s*/gi;

/** Bare URLs in prose (https://example.org/path?x=1). */
const BARE_URL_PATTERN = /https?:\/\/[^\s<>"'`)}\]]+/gi;

/** Markdown links: keep the readable label, drop the raw URL target. */
const MARKDOWN_LINK_PATTERN = /\[([^\]]+)\]\(https?:\/\/[^)]+\)/gi;

/**
 * Removes verification labels and raw URLs from response text before it is
 * rendered. Citation markers like [1] and [2] are preserved.
 */
export function sanitizeResponseForDisplay(content: string): string {
  return content
    .replace(MARKDOWN_LINK_PATTERN, "$1")
    .replace(BARE_URL_PATTERN, "")
    .replace(VERIFICATION_TAG_PATTERN, "")
    .replace(/\s+([.,!?;:])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ *\n/g, "\n")
    .trim();
}

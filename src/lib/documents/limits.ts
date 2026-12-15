/**
 * Shared document upload limits for the Comega document pipeline.
 *
 * One source of truth for web + mobile so client validation and the server
 * (`/api/rag/ingest`, `/api/tutor`) can never drift apart. Increase the
 * constants here to raise the limit everywhere; the pipeline is designed so a
 * bigger limit only widens validation, not the processing architecture.
 */

export const BYTES_PER_MB = 1024 * 1024;
export const BYTES_PER_KB = 1024;

/**
 * Maximum size of a single library/study document upload (PDF, DOCX, …).
 * Raised from 12 MB to 20 MB for large academic textbooks.
 */
export const MAX_UPLOAD_BYTES = 20 * BYTES_PER_MB;

/** Human-readable form of {@link MAX_UPLOAD_BYTES}, e.g. "20 MB". */
export const MAX_UPLOAD_LABEL = `${Math.round(MAX_UPLOAD_BYTES / BYTES_PER_MB)} MB`;

/** Maximum size of a single PDF/document attached to a tutor chat message. */
export const MAX_CHAT_ATTACHMENT_BYTES = 8 * BYTES_PER_MB;

/** Maximum combined size of all attachments in one tutor chat message. */
export const MAX_CHAT_TOTAL_ATTACHMENT_BYTES = 12 * BYTES_PER_MB;

export interface UploadSizeCheck {
  ok: boolean;
  /** Present only when `ok` is false. */
  error?: string;
}

/** Formats a byte count for UI display (e.g. 3.2 MB, 480 KB). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < BYTES_PER_MB) return `${Math.max(1, Math.round(bytes / BYTES_PER_KB))} KB`;
  return `${(bytes / BYTES_PER_MB).toFixed(1)} MB`;
}

/**
 * Validates a single upload against the shared limit.
 * Returns a ready-to-show error message when the file is too large.
 */
export function validateUploadSize(bytes: number, label = MAX_UPLOAD_LABEL): UploadSizeCheck {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return { ok: false, error: "That file looks empty or unreadable. Try re-exporting it." };
  }
  if (bytes > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      error: `“${label}” is larger than the ${MAX_UPLOAD_LABEL} upload limit. Split it or compress it and try again.`,
    };
  }
  return { ok: true };
}

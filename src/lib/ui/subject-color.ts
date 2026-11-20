/**
 * lib/ui/subject-color.ts
 *
 * One shared palette for subject identity, so a subject looks the same in the
 * Library, the Dashboard, and anywhere else it appears.
 *
 * Colors are assigned per subject once (never per render), which keeps a bar
 * from changing color as study time reorders the dashboard list.
 */

export const SUBJECT_COLOR_PALETTE = [
  "#E8C65A", // amber
  "#E05252", // red
  "#579BFF", // blue
  "#55C98A", // green
  "#D97757", // orange
  "#A78BFA", // violet
] as const;

export const DEFAULT_SUBJECT_COLOR: string = SUBJECT_COLOR_PALETTE[0];

/** Sequential assignment: 1st subject amber, 2nd red, 3rd blue, then repeat. */
export function getSubjectColorAt(index: number): string {
  if (!Number.isFinite(index) || index < 0) return DEFAULT_SUBJECT_COLOR;
  return SUBJECT_COLOR_PALETTE[Math.floor(index) % SUBJECT_COLOR_PALETTE.length];
}

/**
 * Fallback for subjects that were stored before colors existed (or whose
 * record isn't available): a stable hash so the color never flickers between
 * renders, reloads or devices.
 */
export function getStableSubjectColor(subjectId: string, subjectTitle = ""): string {
  const key = `${subjectTitle.trim().toLowerCase()}|${subjectId}`;
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return SUBJECT_COLOR_PALETTE[hash % SUBJECT_COLOR_PALETTE.length];
}

/** A stored color wins; otherwise fall back to the stable hash. */
export function resolveSubjectColor(
  subjectId: string,
  subjectTitle: string,
  storedColor?: string
): string {
  if (storedColor && /^#[0-9a-f]{3,8}$/i.test(storedColor)) return storedColor;
  return getStableSubjectColor(subjectId, subjectTitle);
}

export type HistoryTurn = { role: "user" | "assistant"; content: string };

/**
 * Repair client history into the strict alternating user/assistant sequence
 * providers require. Previously the route used a no-op validator and rejected
 * the whole request with "Conversation history is not in a valid user/assistant
 * order". Instead we drop junk, merge consecutive same-role turns and start at
 * the student, so a malformed client never loses its useful context.
 */
export function normaliseHistory(history: unknown): HistoryTurn[] {
  if (!Array.isArray(history)) return [];
  const turns: HistoryTurn[] = [];

  for (const raw of history) {
    if (!raw || typeof raw !== "object") continue;
    const { role, content } = raw as { role?: unknown; content?: unknown };
    if (role !== "user" && role !== "assistant") continue;
    if (typeof content !== "string" || !content.trim()) continue;

    const clean = content.trim().slice(0, 12_000);
    const previous = turns[turns.length - 1];
    if (previous && previous.role === role) {
      previous.content = `${previous.content}\n\n${clean}`;
    } else {
      turns.push({ role, content: clean });
    }
  }

  // A provider conversation must begin with the student, never the tutor.
  while (turns.length && turns[0].role !== "user") turns.shift();
  return turns.slice(-12);
}

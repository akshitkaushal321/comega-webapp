/**
 * Deterministic visual-relevance rules for the Response Architecture System.
 * No imports, no LLM, no network — pure and unit-testable.
 */

export interface VisualRelevanceInput {
  question: string;
  requestKind: "research" | "conversation";
  intent: string;
}

const EXPLICIT_VISUAL =
  /\b(image|images|picture|pictures|photo|photos|photograph|visual|visuals|diagram|diagrams|screenshot|illustration|poster|canvas|sketch|show me|what does .{1,60} look like|depict|example image|reference image|map of|layout of|ui design|website design)\b/i;

const VISUAL_TOPIC =
  /\b(anatomy|histology|cell structure|cell division|mitosis|meiosis|photosynthesis|respiration|water cycle|solar system|atom|molecule|dna|immune system|neural networks?|machine learning|black holes?|dark matter|quantum tunneling|organism|animal|bird|flower|plant species|landmark|monument|building|architecture|painting|artwork|sculpture|museum|historical site|revolution|war|civilization|empire|costume|vehicle|rocket|spacecraft|launch(?:es)?|machine|apparatus|circuit board|interface|dashboard mockup|product design)\b/i;

/**
 * True only when a real web image genuinely adds value. Casual chats and pure
 * calculations never request images.
 */
export function isVisuallyRelevant(input: VisualRelevanceInput): boolean {
  if (input.requestKind !== "research") return false;
  if (input.intent === "calculation") return false;
  const text = input.question.trim();
  if (!text) return false;
  return EXPLICIT_VISUAL.test(text) || VISUAL_TOPIC.test(text);
}

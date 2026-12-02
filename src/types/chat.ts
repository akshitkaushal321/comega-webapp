import type { ExternalSource, WebImage } from "./research";

export interface SourceReference {
  id: string;
  messageId: string;
  documentId: string;
  documentTitle: string;
  chunkId: string;
  quote: string;
  pageLocator: number | string;
}

export type MessageRole = "user" | "assistant" | "system";

export type GeneratedResourceType =
  | "pdf"
  | "note"
  | "quiz"
  | "flashcard"
  | "diagram"
  | "summary";

export interface GeneratedResource {
  id: string;
  type: GeneratedResourceType;
  title: string;
  description: string;
  subjectId: string;
  conversationId: string;
  content: string;
  pageCount?: number;
  itemCount?: number;
  /** Short topic labels shown on the resource card. */
  topics?: string[];
  /** Difficulty/level label, e.g. "Beginner". */
  level?: string;
  /** Estimated reading time in minutes. */
  readMinutes?: number;
  createdAt: string;
}

export interface MessageFeedback {
  type: "helpful" | "unhelpful";
  comment?: string;
}

export interface MessageAttachment {
  name: string;
  isImage: boolean;
  dataUrl?: string;
  mimeType?: string;
  size?: number;
}

export interface Message {
  id: string;
  conversationId: string;
  role: MessageRole;
  body: string;
  citations?: SourceReference[];
  sources?: ExternalSource[];
  /** Real web images shown alongside a visually relevant answer. */
  images?: WebImage[];
  /** Normal chat replies render in compact, plain text (no study formatting). */
  compact?: boolean;
  /** Deterministic post-generation verification verdict from the SISM validator. */
  evidenceStatus?: "verified" | "partial" | "insufficient" | "unchecked";
  resources?: GeneratedResource[];
  feedback?: MessageFeedback;
  isSavedAsOutput?: boolean;
  error?: boolean;
  createdAt: string;
  attachments?: MessageAttachment[];
}

export interface Conversation {
  id: string;
  userId: string;
  subjectId: string;
  title: string;
  selectedDocumentIds: string[];
  createdAt: string;
  updatedAt: string;
}

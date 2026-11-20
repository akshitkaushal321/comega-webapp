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

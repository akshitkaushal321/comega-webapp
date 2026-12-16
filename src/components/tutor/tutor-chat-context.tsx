"use client";

import React, { createContext, useContext, useState, useCallback, useMemo, useRef } from "react";
import type { Message, Conversation } from "@/types";
import type { KnowledgeCard } from "@/lib/ai/knowledge-cards";
import type { SISMResearchStage } from "@/types/sism";

export type TutorReasoningLevel = "low" | "medium" | "high";

export interface AttachedFile {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  dataUrl: string; // base64 data URL passed to the Tutor API
  previewDataUrl?: string;
  isImage: boolean;
}

export interface SuggestionChip {
  id: string;
  label: string;
  color: string;
  bg: string;
  border: string;
  icon?: React.ReactNode;
}

export interface TutorChatContextType {
  // Messages & active conversation
  messages: Message[];
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  activeConvId: string | null;
  setActiveConvId: (id: string | null) => void;
  conversationTitle: string;
  setConversationTitle: (title: string) => void;

  // Input composer state
  inputValue: string;
  setInputValue: (val: string) => void;
  attachments: AttachedFile[];
  setAttachments: React.Dispatch<React.SetStateAction<AttachedFile[]>>;
  selectedChip: SuggestionChip | null;
  setSelectedChip: (chip: SuggestionChip | null) => void;
  selectedCardTitle: string | null;
  setSelectedCardTitle: (title: string | null) => void;
  selectedSubjectId: string;
  setSelectedSubjectId: (id: string) => void;

  // Streaming & prompt state
  isTyping: boolean;
  setIsTyping: (typing: boolean) => void;
  lastPrompt: string;
  setLastPrompt: (prompt: string) => void;
  researchStage: SISMResearchStage | null;
  setResearchStage: React.Dispatch<React.SetStateAction<SISMResearchStage | null>>;
  cardsByMessage: Record<string, KnowledgeCard[]>;
  setCardsByMessage: React.Dispatch<React.SetStateAction<Record<string, KnowledgeCard[]>>>;
  activeModelId: string;
  setActiveModelId: React.Dispatch<React.SetStateAction<string>>;
  reasoningLevel: TutorReasoningLevel;
  setReasoningLevel: React.Dispatch<React.SetStateAction<TutorReasoningLevel>>;

  // In-flight generation refs (kept in provider so section switches never orphan an active stream)
  abortControllerRef: React.MutableRefObject<AbortController | null>;
  generationActiveRef: React.MutableRefObject<boolean>;
  sendInFlightRef: React.MutableRefObject<boolean>;

  // Saved indicators
  savedMessages: Record<string, boolean>;
  setSavedMessages: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  savedResources: Record<string, boolean>;
  setSavedResources: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;

  // History cache in-memory
  conversations: Conversation[];
  setConversations: React.Dispatch<React.SetStateAction<Conversation[]>>;

  // Actions
  startNewChat: () => void;
  loadConversation: (convId: string, title?: string, msgs?: Message[]) => void;
}

const TutorChatContext = createContext<TutorChatContextType | null>(null);

export function TutorChatProvider({ children }: { children: React.ReactNode }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [conversationTitle, setConversationTitle] = useState<string>("");

  const [inputValue, setInputValue] = useState("");
  const [attachments, setAttachments] = useState<AttachedFile[]>([]);
  const [selectedChip, setSelectedChip] = useState<SuggestionChip | null>(null);
  const [selectedCardTitle, setSelectedCardTitle] = useState<string | null>(null);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("");

  const [isTyping, setIsTyping] = useState(false);
  const [lastPrompt, setLastPrompt] = useState("");
  const [researchStage, setResearchStage] = useState<SISMResearchStage | null>(null);
  const [cardsByMessage, setCardsByMessage] = useState<Record<string, KnowledgeCard[]>>({});
  const [activeModelId, setActiveModelId] = useState<string>("orion-4.5");
  const [reasoningLevel, setReasoningLevel] = useState<TutorReasoningLevel>("medium");

  const abortControllerRef = useRef<AbortController | null>(null);
  const generationActiveRef = useRef(false);
  const sendInFlightRef = useRef(false);

  const [savedMessages, setSavedMessages] = useState<Record<string, boolean>>({});
  const [savedResources, setSavedResources] = useState<Record<string, boolean>>({});
  const [conversations, setConversations] = useState<Conversation[]>([]);

  const startNewChat = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    generationActiveRef.current = false;
    sendInFlightRef.current = false;
    setActiveConvId(null);
    setConversationTitle("");
    setMessages([]);
    setInputValue("");
    setAttachments([]);
    setSelectedChip(null);
    setSelectedCardTitle(null);
    setLastPrompt("");
    setIsTyping(false);
    setResearchStage(null);
    setCardsByMessage({});
    // Let the active tutor page cancel its in-flight generation and stop the
    // URL-sync effect from restoring the previous conversation.
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("comega:new-chat"));
    }
  }, []);

  const loadConversation = useCallback((convId: string, title = "", msgs: Message[] = []) => {
    setActiveConvId(convId);
    setConversationTitle(title);
    setMessages(msgs);
    setInputValue("");
    setAttachments([]);
    setSelectedChip(null);
    setSelectedCardTitle(null);
    setIsTyping(false);
    setResearchStage(null);
  }, []);

  const value = useMemo(
    () => ({
      messages,
      setMessages,
      activeConvId,
      setActiveConvId,
      conversationTitle,
      setConversationTitle,
      inputValue,
      setInputValue,
      attachments,
      setAttachments,
      selectedChip,
      setSelectedChip,
      selectedCardTitle,
      setSelectedCardTitle,
      selectedSubjectId,
      setSelectedSubjectId,
      isTyping,
      setIsTyping,
      lastPrompt,
      setLastPrompt,
      researchStage,
      setResearchStage,
      cardsByMessage,
      setCardsByMessage,
      activeModelId,
      setActiveModelId,
      reasoningLevel,
      setReasoningLevel,
      abortControllerRef,
      generationActiveRef,
      sendInFlightRef,
      savedMessages,
      setSavedMessages,
      savedResources,
      setSavedResources,
      conversations,
      setConversations,
      startNewChat,
      loadConversation,
    }),
    [
      messages,
      activeConvId,
      conversationTitle,
      inputValue,
      attachments,
      selectedChip,
      selectedCardTitle,
      selectedSubjectId,
      isTyping,
      lastPrompt,
      researchStage,
      cardsByMessage,
      activeModelId,
      reasoningLevel,
      savedMessages,
      savedResources,
      conversations,
      startNewChat,
      loadConversation,
    ]
  );

  return <TutorChatContext.Provider value={value}>{children}</TutorChatContext.Provider>;
}

export function useTutorChat() {
  const context = useContext(TutorChatContext);
  if (!context) {
    throw new Error("useTutorChat must be used within a TutorChatProvider");
  }
  return context;
}

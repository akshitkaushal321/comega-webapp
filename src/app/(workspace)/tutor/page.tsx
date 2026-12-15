"use client";

import { useState, useEffect, useLayoutEffect, useMemo, useRef, memo, useCallback, type ReactNode } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  Plus,
  Mic,
  Camera,
  ArrowUp,
  ArrowDown,
  Sparkles,
  X,
  Loader2,
  Square,
  Code2,
  FileText,
  ImageIcon,
  File,
  BookOpen,
  ChevronDown,
  Check,
} from "lucide-react";
import { getStoredSubjects, getStoredDocuments } from "@/lib/subject-store";
import { getStoredQuizAttempts, getDashboardSummary } from "@/lib/starter-data";
import { getStoredFlashcardDecks } from "@/lib/flashcards/flashcard-store";
import { resolveSubjectColor } from "@/lib/ui/subject-color";
import { WordRevealQueue } from "@/lib/streaming/word-queue";
import { getApiAuthHeaders } from "@/lib/api-auth-client";
import {
  buildSubjectContext,
  getSubjectDocumentStatus,
} from "@/lib/library/subject-context";
import { useSubjectDocuments } from "@/lib/library/use-subject-documents";
import { useStudySessionTracker } from "@/lib/use-study-session-tracker";
import { STARTER_SUBJECT } from "@/lib/starter-data";
import { Message, GeneratedResource, Subject } from "@/types";
import type { ExternalSource, WebImage } from "@/types/research";
import { ChatMessageItem } from "@/components/tutor/chat-message-item";
import { StarSky } from "@/components/tutor/star-sky";
import type { KnowledgeCard } from "@/lib/ai/knowledge-cards";
import { ResourcePreviewModal } from "@/components/tutor/resource-preview-modal";
import { SaveToLibraryModal, SaveTargetResource } from "@/components/tutor/save-to-library-modal";
import { CameraCaptureModal } from "@/components/tutor/camera-capture-modal";
import { VoiceModeOverlay } from "@/components/tutor/voice-mode-overlay";
import { isResourceSaved } from "@/lib/library-service";
import { recordIntelligenceEvent } from "@/lib/intelligence-sharing";
import { classifyChatIntent } from "@/lib/cpie/intent-classifier";
import { isTemporaryDashboardEnabled } from "@/lib/services/temporary-dashboard";
import { useVoiceInput } from "@/lib/voice/use-voice-input";
import { ttsEngine } from "@/lib/voice/tts";
import { useAuth } from "@/components/auth/auth-provider";
import { getStoredOnboarding, rememberDetectedLanguage, usePreferences } from "@/lib/settings";
import { detectLanguage, analyseQuestion, classifyRequestKind } from "@/lib/ai/nlp";
import type { SISMResearchStage } from "@/types/sism";
import { toast } from "sonner";
import {
  generateChatTitle,
  createConversation,
  fetchConversationMessages,
  saveMessage,
  fetchConversationById,
} from "@/lib/chat";
import { PageTransition } from "@/components/layout/page-transition";
import { CodeRunnerPanel, useRunnerStore } from "@/components/code-runner";
import {
  useTutorChat,
  AttachedFile,
  SuggestionChip,
} from "@/components/tutor/tutor-chat-context";

type MutableBox<T> = { current: T };

/** Provider/network failures worth one silent retry before showing an error. */
function isRetryableTutorFailure(value: unknown): boolean {
  const status = (value as { status?: number } | null)?.status;
  if (status === 429 || (typeof status === "number" && status >= 500)) return true;
  const message = value instanceof Error ? value.message : String(value ?? "");
  return /rate.?limit|at capacity|high demand|overloaded|unavailable|timeout|timed out|network|fetch failed|ECONNRESET|ECONNREFUSED|cut off|incomplete|before completion|stopped responding|empty response/i.test(message);
}

/** Turn any failure into a specific, human message — never a generic dead end. */
function friendlyTutorError(value: unknown): string {
  const status = (value as { status?: number } | null)?.status;
  const message = value instanceof Error ? value.message : String(value ?? "").trim();
  if (status === 429 || /rate.?limit|tokens per (minute|day)|\bTPD\b|\bTPM\b/i.test(message)) {
    return /resets in|daily token limit|catalog/i.test(message)
      ? message
      : "Comega's AI is at capacity right now. Give it a moment, then try again — choosing Low reasoning uses fewer tokens.";
  }
  if (typeof status === "number" && status >= 500) {
    return "The tutor service is taking a short breather. Try Again in a few seconds and I'll pick this up.";
  }
  if (/fetch failed|network|ECONN|offline|Failed to fetch/i.test(message)) {
    return "I couldn't reach Comega's tutor just then. Check your connection and Try Again — your question is still here.";
  }
  if (message) return message;
  return "That response didn't make it through. Try Again and I'll write it fresh for you.";
}

/**
 * The chat feed can be its own scroll container on desktop, but on tall layouts
 * the whole page scrolls instead. Resolve whichever one is actually scrollable.
 */
function resolveFollowScroll(container: HTMLDivElement | null) {
  if (container && container.scrollHeight - container.clientHeight > 1) {
    return {
      current: container.scrollTop,
      max: container.scrollHeight - container.clientHeight,
      set: (top: number) => { container.scrollTop = top; },
    };
  }
  return {
    current: window.scrollY,
    max: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
    // Global CSS sets `html { scroll-behavior: smooth }`. Using the plain
    // scrollTo(x, y) form would start a brand-new smooth animation on every
    // rAF frame, so the follow loop would fight itself and feel laggy.
    // "instant" keeps each step immediate while the easing below stays smooth.
    set: (top: number) => { window.scrollTo({ top, behavior: "instant" }); },
  };
}

/**
 * Eases the chat feed towards its newest content, one frame at a time. Running
 * this as a loop (rather than calling scrollTo on every token) keeps the motion
 * smooth even while the answer is still growing.
 */
function smoothFollowStep(
  containerRef: MutableBox<HTMLDivElement | null>,
  frameRef: MutableBox<number | null>,
  lastTimeRef: MutableBox<number>,
  programmaticRef: MutableBox<boolean>,
  onStop: () => void
) {
  const scroll = resolveFollowScroll(containerRef.current);
  const now = performance.now();
  const delta = lastTimeRef.current ? Math.min(now - lastTimeRef.current, 64) : 16;
  lastTimeRef.current = now;
  const distance = scroll.max - scroll.current;
  if (Math.abs(distance) < 0.75) {
    scroll.set(scroll.max);
    onStop();
    return;
  }
  // ~65ms time constant: still a visible glide, but it keeps up with the
  // stream instead of trailing further behind with every burst of tokens.
  const alpha = 1 - Math.exp(-delta / 65);
  programmaticRef.current = true;
  scroll.set(scroll.current + distance * alpha);
  frameRef.current = requestAnimationFrame(() =>
    smoothFollowStep(containerRef, frameRef, lastTimeRef, programmaticRef, onStop)
  );
}

/**
 * Compact snapshot of the student's REAL app data, sent with tutor requests so
 * personal chart questions can be grounded in actual numbers. Never invents
 * values: if a source is empty, that category is simply omitted.
 */
function buildUserDataSnapshot(): string {
  try {
    const lines: string[] = [];
    const onboarding = getStoredOnboarding();
    const onboardingBits = [
      onboarding.subjects?.length ? `interested subjects: ${onboarding.subjects.join(", ")}` : "",
      onboarding.level ? `learning level: ${onboarding.level}` : "",
      onboarding.goal ? `main goal: ${onboarding.goal}` : "",
    ].filter(Boolean);
    if (onboardingBits.length) {
      lines.push(`Onboarding answers: ${onboardingBits.join("; ")}.`);
    }
    const attempts = getStoredQuizAttempts();
    if (attempts.length) {
      lines.push(`Quiz attempts: ${attempts.length} total. Most recent first (date | subject | score | percentage):`);
      for (const attempt of attempts.slice(0, 8)) {
        const percent = attempt.total > 0 ? Math.round((attempt.score / attempt.total) * 100) : 0;
        lines.push(
          `- ${String(attempt.completedAt).slice(0, 10)} | ${attempt.subjectTitle || "General"} | ${attempt.score}/${attempt.total} | ${percent}%`
        );
        if (attempt.topicAccuracy && Object.keys(attempt.topicAccuracy).length) {
          const topics = Object.entries(attempt.topicAccuracy)
            .slice(0, 6)
            .map(([topic, value]) => `${topic}: ${Math.round(Number(value))}%`)
            .join(", ");
          lines.push(`  topics: ${topics}`);
        }
      }
    }

    const summary = getDashboardSummary();
    if (Number.isFinite(summary.averageQuizScore)) {
      lines.push(`Overall average quiz score: ${Math.round(summary.averageQuizScore)}%`);
    }
    const progress = summary.progressDataset?.weekly?.data || summary.progressDataset?.daily?.data || [];
    const chartable = progress.filter((point) => point.quizScore !== undefined || point.studyHours > 0);
    if (chartable.length) {
      lines.push("Progress over time (label | quiz score | study hours):");
      for (const point of chartable.slice(-8)) {
        lines.push(`- ${point.label} | ${point.quizScore ?? "n/a"} | ${point.studyHours}`);
      }
    }
    const insights = summary.learningInsights;
    if (insights?.strengths?.length) {
      lines.push(`Strong topics: ${insights.strengths.slice(0, 6).map((item) => `${item.topic} (${Math.round(item.accuracyRate)}%)`).join(", ")}`);
    }
    if (insights?.weaknesses?.length) {
      lines.push(`Weak topics: ${insights.weaknesses.slice(0, 6).map((item) => `${item.topic} (${Math.round(item.accuracyRate)}%)`).join(", ")}`);
    }

    const decks = getStoredFlashcardDecks();
    if (decks.length) {
      lines.push("Flashcard decks (title | mastery %):");
      for (const deck of decks.slice(0, 6)) lines.push(`- ${deck.title} | ${deck.masteryScore ?? 0}%`);
    }
    return lines.slice(0, 60).join("\n");
  } catch {
    return "";
  }
}

/* ─── Attachment Helpers ──────────────────────────────────────────────── */
const ACCEPTED_DOC_TYPES = ".pdf,.doc,.docx,.txt,.md,.pptx,.ppt,.csv,.json";
const ACCEPTED_IMAGE_TYPES = "image/*";

function getAttachmentIcon(mimeType: string) {
  if (mimeType.startsWith("image/"))
    return <ImageIcon className="w-3 h-3 shrink-0" />;
  if (mimeType === "application/pdf" || mimeType.includes("word") || mimeType.includes("presentation"))
    return <FileText className="w-3 h-3 shrink-0" />;
  return <File className="w-3 h-3 shrink-0" />;
}

function getUploadMimeType(file: File): string {
  if (file.type) return file.type;
  const extension = file.name.split(".").pop()?.toLowerCase();
  const types: Record<string, string> = {
    pdf: "application/pdf", txt: "text/plain", md: "text/markdown", csv: "text/csv", json: "application/json",
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif",
  };
  return types[extension || ""] || "application/octet-stream";
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

async function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function createImagePreview(dataUrl: string): Promise<string> {
  try {
    const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
    const scale = Math.min(1, 480 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      bitmap.close();
      return dataUrl;
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL("image/jpeg", 0.72);
  } catch {
    return dataUrl;
  }
}

/* ─── Suggestion Chip Config ─────────────────────────────────────────── */
const SUGGESTION_CHIPS: Record<string, SuggestionChip> = {
  "Write Code": {
    id: "Write Code",
    label: "Write Code",
    color: "#FF5B5B",
    bg: "rgba(255, 91, 91, 0.12)",
    border: "rgba(255, 91, 91, 0.28)",
    icon: <Code2 className="w-3 h-3" strokeWidth={1.8} aria-hidden="true" />,
  },
  "Generate PDF": {
    id: "Generate PDF",
    label: "Generate PDF",
    color: "#FF5B5B",
    bg: "rgba(255, 91, 91, 0.12)",
    border: "rgba(255, 91, 91, 0.28)",
  },
  Summary: {
    id: "Summary",
    label: "Summary",
    color: "#579BFF",
    bg: "rgba(87, 155, 255, 0.12)",
    border: "rgba(87, 155, 255, 0.28)",
  },
  "Deep Research": {
    id: "Deep Research",
    label: "Deep Research",
    color: "#E8C65A",
    bg: "rgba(232, 198, 90, 0.12)",
    border: "rgba(232, 198, 90, 0.28)",
  },
};

/* ─── Composer Model & Reasoning Controls ───────────────────────────────
   The reasoning level is sent to the API and controls RAG depth, context
   size and response length. Model routing is not implemented yet. */
const MODEL_OPTIONS = [
  { id: "orion-4.5", label: "Orion 4.5" },
] as const;

const REASONING_OPTIONS = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
] as const;

type ReasoningLevel = (typeof REASONING_OPTIONS)[number]["id"];

/* ─── Custom SVG Icons (Memoized with Muted Accent Colors) ─────────────── */
const SummaryIcon = memo(function SummaryIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5 text-white">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="15" y1="13" x2="9" y2="13" />
      <line x1="15" y1="17" x2="9" y2="17" />
    </svg>
  );
});

const CodeIcon = memo(function CodeIcon() {
  return <Code2 className="w-5 h-5 text-white" strokeWidth={1.6} />;
});

const PdfIcon = memo(function PdfIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5 text-white">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <path d="M9 13h1.5a1 1 0 0 1 0 2H9v2" strokeWidth="1.2" />
      <path d="M13 13v4" strokeWidth="1.2" />
      <path d="M15.5 13H17v1.5h-1.5v1H17" strokeWidth="1.2" />
    </svg>
  );
});

const ResearchIcon = memo(function ResearchIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5 text-white">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <circle cx="11.5" cy="14.5" r="2.5" />
      <line x1="13.3" y1="16.3" x2="16" y2="19" />
    </svg>
  );
});

/* ─── Action Card (Memoized with Premium Hover & Lift) ───────────────────── */
interface ActionCardProps {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  onClick: () => void;
  isSelected?: boolean;
  delayMs?: number;
}

const ActionCard = memo(function ActionCard({
  icon,
  title,
  subtitle,
  onClick,
  isSelected = false,
  delayMs = 0,
}: ActionCardProps) {
  return (
    <button
      onClick={onClick}
      style={{ animationDelay: `${delayMs}ms` }}
      className={`group flex flex-col items-stretch overflow-hidden border p-[14px] text-left select-none relative
        transition-all duration-200 ease-out animate-card-cascade hover:-translate-y-[2px]
        ${
          isSelected
            ? "border-[rgba(255,255,255,.28)]"
            : "border-[rgba(255,255,255,.09)] hover:border-[rgba(255,255,255,.28)]"
        }`}
    >
      <span className="mb-4 flex h-5 w-5 shrink-0 items-center justify-center transition-colors duration-200 [&_svg]:h-5 [&_svg]:w-5">
        {icon}
      </span>
      <span className="block min-w-0">
        <span className="block text-[15px] font-semibold leading-snug text-[#eef4f0]">
          {title}
        </span>
        {subtitle ? (
          <span className="mt-0.5 block text-[13px] font-light leading-snug text-[#93939a]">
            {subtitle}
          </span>
        ) : null}
      </span>
    </button>
  );
});

/* ─── Prompt Chip (Memoized) ───────────────────────────────────────────── */
interface PromptChipProps {
  chip: SuggestionChip;
  onRemove: () => void;
}

const PromptChip = memo(function PromptChip({ chip, onRemove }: PromptChipProps) {
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] text-[11px] font-normal select-none shrink-0 transition-all duration-200 ease-out animate-fade-in shadow-sm"
      style={{
        color: chip.color,
        backgroundColor: chip.bg,
        borderColor: chip.border,
        borderWidth: "1px",
      }}
    >
      {chip.icon}
      <span>{chip.label}</span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
        className="w-3.5 h-3.5 rounded-full flex items-center justify-center opacity-70 hover:opacity-100 hover:bg-white/10 transition-opacity"
        title={`Remove ${chip.label}`}
        aria-label={`Remove ${chip.label}`}
      >
        <X className="w-2.5 h-2.5 stroke-[2]" />
      </button>
    </span>
  );
});

/* ─── Chat-only mode ──────────────────────────────────────────────────────
   A sentinel choice, never stored in the Subject Library: it attaches no
   subject at all, so the tutor answers general questions with zero subject
   files and no subject-scoped knowledge. */
const CHAT_ONLY_SUBJECT_ID = "chat-only";
const CHAT_ONLY_SUBJECT: Pick<Subject, "id" | "title"> = {
  id: CHAT_ONLY_SUBJECT_ID,
  title: "Chat only",
};

/* ─── Composer Menu Trigger ───────────────────────────────────────────────
   Plain text + chevron, no pill or border — matches the model row in the
   composer. Menu opens upward like the attachment menu. */
interface ComposerMenuButtonProps {
  label: string;
  secondaryLabel?: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
  menuLabel: string;
  menuWidthClassName?: string;
  align?: "left" | "right";
  icon?: ReactNode;
  title?: string;
  /** "chatOnly" only recolours the text; the shape stays identical. */
  tone?: "default" | "chatOnly";
  /** Roomier pill used for the subject selector so long subject names fit. */
  roomy?: boolean;
  /** Hide the primary label on screens under 600px (keeping icon + chevron). */
  hideLabelOnMobile?: boolean;
}

const ComposerMenuButton = memo(function ComposerMenuButton({
  label,
  secondaryLabel,
  open,
  onToggle,
  children,
  menuLabel,
  menuWidthClassName = "min-w-[220px]",
  align = "left",
  icon,
  title,
  tone = "default",
  roomy = false,
  hideLabelOnMobile = false,
}: ComposerMenuButtonProps) {
  return (
    <div className="relative flex min-w-0 items-center">
      <button
        type="button"
        onClick={onToggle}
        aria-haspopup="menu"
        aria-expanded={open}
        title={title}
        className={`inline-flex h-9 items-center gap-[7px] whitespace-nowrap rounded-[12px] px-2.5 text-[14px] font-medium transition-colors duration-150 ${
          open ? "bg-[#242428]" : "hover:bg-[#242428]"
        } ${
          tone === "chatOnly"
            ? "text-[#8d9dff] hover:text-[#a8b5ff]"
            : "text-[#e6e6ea] hover:text-white"
        }`}
      >
        {icon ? <span className="shrink-0 text-[#c3c3cb]" aria-hidden="true">{icon}</span> : null}
        <span
          className={`${roomy ? "max-w-[160px]" : "max-w-[120px] sm:max-w-[140px]"} truncate ${
            hideLabelOnMobile ? "tutor-composer-lbl-hide" : ""
          }`}
          title={roomy ? label : undefined}
        >
          {label}
        </span>
        {secondaryLabel ? (
          <span className="tutor-composer-eff font-normal text-[#7d7d86]">
            {secondaryLabel}
          </span>
        ) : null}
        <ChevronDown
          className={`h-[13px] w-[13px] shrink-0 text-[#7d7d86] transition-transform duration-200 ${open ? "rotate-180" : ""}`}
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={onToggle} aria-hidden="true" />
          <div
            role="menu"
            aria-label={menuLabel}
            className={`absolute bottom-[calc(100%+10px)] z-50 max-w-[calc(100vw-32px)] overflow-x-auto rounded-[16px] border border-[#33333a] bg-[#1a1a1d] p-1.5 shadow-[0_18px_50px_rgba(0,0,0,0.75)] animate-fade-in ${
              align === "right" ? "right-0 origin-bottom-right" : "left-0 origin-bottom-left"
            } ${menuWidthClassName}`}
          >
            {children}
          </div>
        </>
      )}
    </div>
  );
});

function ComposerMenuHeading({ children }: { children: ReactNode }) {
  return (
    <div className="mx-2.5 mt-1.5 mb-1 text-[12px] font-medium text-[#7d7d86]">
      {children}
    </div>
  );
}

function ComposerMenuItem({
  label,
  active,
  onSelect,
  blue = false,
  hint,
  icon,
}: {
  label: string;
  active: boolean;
  onSelect: () => void;
  /** Same row as every other subject, only the text colour differs. */
  blue?: boolean;
  /** Optional line under the label. */
  hint?: string;
  /** Optional leading icon. */
  icon?: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={active}
      onClick={onSelect}
      className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-[9px] text-left text-[14px] font-normal transition-colors hover:bg-[#24242a] ${
        active ? "bg-[#24242a]/60" : ""
      } ${blue ? "text-[#8d9dff]" : "text-[#dedee2]"}`}
    >
      {icon ? (
        <span
          className={`shrink-0 ${active ? "text-[#8d9dff]" : "text-[#9a9aa3]"}`}
          aria-hidden="true"
        >
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {hint ? (
          <span className="mt-0.5 block text-[12px] leading-snug text-[#7d7d86]">
            {hint}
          </span>
        ) : null}
      </span>
      <Check
        className={`ml-auto h-4 w-4 shrink-0 text-[#8d9dff] transition-opacity ${
          active ? "opacity-100" : "opacity-0"
        }`}
        strokeWidth={2}
        aria-hidden="true"
      />
    </button>
  );
}

/* ─── Dynamic AI Tutor Greetings ────────────────────────────────────────── */
const SESSION_GREETING_KEY = "comega_session_greeting_index";
const LAST_GREETING_KEY = "comega_last_greeting_index";

function getSessionGreetingIndex(): number {
  if (typeof window === "undefined") return 0;
  try {
    // 1. Check if an index has already been picked for this browser session
    const sessionVal = sessionStorage.getItem(SESSION_GREETING_KEY);
    if (sessionVal !== null) {
      const parsed = parseInt(sessionVal, 10);
      if (!isNaN(parsed) && parsed >= 0 && parsed <= 4) {
        return parsed;
      }
    }

    // 2. New session: avoid repeating the greeting from previous session
    const lastVal = localStorage.getItem(LAST_GREETING_KEY);
    const lastIdx = lastVal !== null ? parseInt(lastVal, 10) : -1;

    // Pick randomly from the other 4 greetings to avoid repeating in consecutive sessions
    const available = [0, 1, 2, 3, 4].filter((i) => i !== lastIdx);
    const chosen = available[Math.floor(Math.random() * available.length)];

    // 3. Persist for this session and record as last used
    sessionStorage.setItem(SESSION_GREETING_KEY, String(chosen));
    localStorage.setItem(LAST_GREETING_KEY, String(chosen));

    return chosen;
  } catch {
    return 0;
  }
}

/**
 * Returns lines of words for each of the 5 greetings:
 * 1. "Ready to solve problems 🚀, {user}?"
 * 2. "Hi {user}, what can I help you with?"
 * 3. "What brings you here today?"
 * 4. "Stay calm, I'm ready to help you 🧘"
 * 5. "Welcome back, {user} 😊"
 */
function getGreetingLines(index: number, userName: string): string[][] {
  void index;
  const safeName = userName.trim();
  return safeName ? [["Let's", "build,", safeName]] : [["Let's", "build,"]];
}

interface SplitTextGreetingProps {
  greetingIndex: number;
  userName: string;
}

const SplitTextGreeting = memo(function SplitTextGreeting({
  greetingIndex,
  userName,
}: SplitTextGreetingProps) {
  const lines = getGreetingLines(greetingIndex, userName);
  const fullText = lines.flat().join(" ");

  return (
    <div
      className="cm-reveal text-[clamp(32px,5vw,46px)] font-medium tracking-[-0.035em] text-[#eef4f0]"
      style={{ lineHeight: 1.12, textShadow: "0 2px 24px #000" }}
    >
      {fullText}
    </div>
  );
});

/* ─── Typewriter Placeholder (Smooth Natural Leaf Component) ─────────────
   - Smooth, slow, natural typing speed (~95ms per character).
   - Characters appear one by one at consistent speed without flickering.
   - Subtle 2.2s pause after completing the sentence.
   - Erases smoothly and restarts in a seamless continuous cycle.
   - Immediately unmounts when the user types, and restarts when input is empty.
─────────────────────────────────────────────────────────────────────────── */
const PLACEHOLDER_TEXTS = [
  "Help me plan my study week",
  "Ask anything...",
  "Explain a concept simply",
  "Summarise my notes",
];

/** Taller welcome composer; controls expand into the existing full composer. */
const ComposerPill = memo(function ComposerPill({
  modeLabel,
  modeColor,
  hasSubjects,
  modelLabel,
  effortLabel,
  onExpand,
}: {
  modeLabel: string;
  modeColor: string;
  hasSubjects: boolean;
  modelLabel: string;
  effortLabel: string;
  onExpand: () => void;
}) {
  return (
    <div className="flex flex-col justify-between w-full min-h-[76px]">
      <button
        type="button"
        onClick={onExpand}
        className="relative block min-h-[42px] w-full min-w-0 text-left pr-1.5"
        aria-label="Open composer"
      >
        <TypewriterPlaceholder active />
      </button>
      <div className="flex items-center gap-2 mt-3.5 w-full">
        <button
          type="button"
          onClick={onExpand}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#242428] text-[#d6d6dc] transition-colors duration-150 hover:bg-[#2d2d33]"
          aria-label="Attach file or photo"
        >
          <Plus className="h-[18px] w-[18px] stroke-[1.75]" />
        </button>
        {hasSubjects && (
          <button
            type="button"
            onClick={onExpand}
            className="inline-flex h-9 shrink-0 items-center gap-[7px] rounded-[12px] px-2.5 text-[14px] font-medium text-[#e6e6ea] transition-colors hover:bg-[#242428]"
            title="Select subject context"
          >
            <BookOpen className="h-4 w-4 shrink-0" strokeWidth={1.75} style={{ color: modeColor }} />
            <span className="tutor-composer-lbl-hide max-w-[140px] truncate">{modeLabel}</span>
            <ChevronDown className="h-[13px] w-[13px] shrink-0 text-[#7d7d86]" strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
        <span className="flex-1" />
        <button
          type="button"
          onClick={onExpand}
          className="inline-flex h-9 shrink-0 items-center gap-[7px] rounded-[12px] px-2.5 text-[14px] font-medium text-[#e6e6ea] transition-colors hover:bg-[#242428]"
          title="Model and reasoning settings appear when the composer opens"
        >
          <span className="max-w-[110px] truncate">{modelLabel}</span>
          <span className="tutor-composer-eff font-normal text-[#7d7d86]">{effortLabel}</span>
          <ChevronDown className="h-[13px] w-[13px] shrink-0 text-[#7d7d86]" strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onExpand}
          className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full text-[#b9b9c1] transition-colors hover:bg-[#242428]"
          aria-label="Voice input"
          title="Voice input (Hindi, English, Hinglish)"
        >
          <Mic className="h-[18px] w-[18px] stroke-[1.75]" />
        </button>
        <button
          type="button"
          onClick={onExpand}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-black transition-all duration-150 hover:bg-white/90"
          aria-label="Open composer to send a message"
        >
          <ArrowUp className="h-[18px] w-[18px] stroke-[1.75]" />
        </button>
      </div>
    </div>
  );
});

const TypewriterPlaceholder = memo(function TypewriterPlaceholder({
  active,
}: {
  active: boolean;
}) {
  const [displayed, setDisplayed] = useState("");
  const [phraseIndex, setPhraseIndex] = useState(0);

  useEffect(() => {
    if (!active) return;

    const fullText = PLACEHOLDER_TEXTS[phraseIndex % PLACEHOLDER_TEXTS.length];
    let charIndex = 0;
    let isDeleting = false;
    let timer: ReturnType<typeof setTimeout>;

    const step = () => {
      if (!isDeleting) {
        charIndex++;
        setDisplayed(fullText.slice(0, charIndex));

        if (charIndex === fullText.length) {
          isDeleting = true;
          timer = setTimeout(step, 2200);
          return;
        }
        timer = setTimeout(step, 95);
      } else {
        charIndex--;
        setDisplayed(fullText.slice(0, charIndex));

        if (charIndex === 0) {
          setPhraseIndex((value) => value + 1);
          timer = setTimeout(step, 650);
          return;
        }
        timer = setTimeout(step, 45);
      }
    };

    timer = setTimeout(step, 400);

    return () => clearTimeout(timer);
  }, [active, phraseIndex]);

  if (!active) return null;

  return (
    <span
      className="absolute left-0 top-0.5 text-[17px] font-light text-[#93939a] pointer-events-none select-none flex items-center"
      aria-hidden="true"
    >
      <span>{displayed}</span>
      <span className="inline-block w-[1.5px] h-[17px] bg-[#93939a] ml-[1.5px] opacity-75 animate-pulse" />
    </span>
  );
});

/* ─── Main Page ────────────────────────────────────────────────────────── */
export default function TutorPage() {
  const params = useParams();
  const router = useRouter();
  const { user, session, loading: authLoading } = useAuth();
  const { openRunner } = useRunnerStore();
  const routeConvId = params?.conversationId as string | undefined;

  // ── Shared in-memory Tutor chat context ──────────────────────────────
  const {
    messages,
    setMessages,
    activeConvId,
    setActiveConvId,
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
    savedMessages,
    setSavedMessages,
    savedResources,
    setSavedResources,
    loadConversation,
  } = useTutorChat();
  const { preferences } = usePreferences();

  // Start empty so the server render and the first client render match; the
  // stored subjects are read in an effect immediately after hydration.
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [previewResource, setPreviewResource] = useState<GeneratedResource | null>(null);
  const [saveModalResource, setSaveModalResource] = useState<SaveTargetResource | null>(null);
  // Contextual knowledge cards are generated once an answer settles. They are
  // keyed by assistant message id and kept in client state only — the core
  // response-generation pipeline and stored messages stay untouched.
  const [cardsByMessage, setCardsByMessage] = useState<Record<string, KnowledgeCard[]>>({});
  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(() => Boolean(routeConvId && routeConvId !== activeConvId));
  // Server and first client render must agree; pick the session greeting after mount.
  const [greetingIndex, setGreetingIndex] = useState<number>(0);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setGreetingIndex(getSessionGreetingIndex()));
    return () => cancelAnimationFrame(frame);
  }, []);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [subjectMenuOpen, setSubjectMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [effortMenuOpen, setEffortMenuOpen] = useState(false);
  const [activeModelId, setActiveModelId] = useState<string>(MODEL_OPTIONS[0].id);
  const [reasoningLevel, setReasoningLevel] = useState<ReasoningLevel>("medium");
  // Backend-driven research activity stage, surfaced over the tutor SSE stream.
  const [researchStage, setResearchStage] = useState<SISMResearchStage | null>(null);
  const [showLatest, setShowLatest] = useState(false);

  // Gemini-style compact composer: starts as a slim pill on an empty chat and
  // expands into the full composer as soon as the student engages with it.
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [voiceModeOpen, setVoiceModeOpen] = useState(false);
  const micButtonRef = useRef<HTMLButtonElement | null>(null);

  const activeModelLabel =
    MODEL_OPTIONS.find((option) => option.id === activeModelId)?.label ?? MODEL_OPTIONS[0].label;
  const reasoningLabel =
    REASONING_OPTIONS.find((option) => option.id === reasoningLevel)?.label ?? "Medium";

  // Sync subjects reactively when modified in Library
  useEffect(() => {
    const handleUpdate = () => {
      setSubjects(getStoredSubjects());
    };
    // Hydration-safe first read: runs after mount, never during render.
    handleUpdate();
    window.addEventListener("comega_subjects_updated", handleUpdate);
    window.addEventListener("comega_documents_updated", handleUpdate);
    return () => {
      window.removeEventListener("comega_subjects_updated", handleUpdate);
      window.removeEventListener("comega_documents_updated", handleUpdate);
    };
  }, []);

  useEffect(() => {
    if (!selectedSubjectId && subjects[0]?.id) {
      setSelectedSubjectId(subjects[0].id);
    }
  }, [selectedSubjectId, subjects, setSelectedSubjectId]);

  // Deep links from Library/Planner/Dashboard/Assessment results:
  // /tutor?subjectId=<id> attaches that subject's materials, and
  // /tutor?topic=<topic> prefills the composer so the student lands ready to
  // ask (never auto-sent). Read after mount to stay hydration-safe.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const subjectId = params.get("subjectId");
    if (subjectId) setSelectedSubjectId(subjectId);
    const topic = params.get("topic")?.trim();
    if (topic) {
      setInputValue(`Help me understand ${topic}`);
    }
    // Runs once on mount only — later navigation is handled by the router.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Guest display name is read after mount so SSR and hydration agree.
  const [guestName, setGuestName] = useState<string | null>(null);
  useEffect(() => {
    try { setGuestName(localStorage.getItem("comega_guest_name")); } catch { /* storage disabled */ }
  }, []);

  const rawDisplayName =
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email?.split("@")[0] ||
    guestName ||
    "Akshit";

  const userFirstName = rawDisplayName.trim().split(" ")[0] || "Akshit";

  const chatContainerRef = useRef<HTMLDivElement | null>(null);
  const isUserScrolledUpRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const generationActiveRef = useRef(false);
  const sendInFlightRef = useRef(false);
  const messagesLengthRef = useRef(0);
  const lastPromptRef = useRef("");
  const [sendError, setSendError] = useState<string | null>(null);
  const [failedSend, setFailedSend] = useState<{ id: string; text: string } | null>(null);
  useEffect(() => {
    messagesLengthRef.current = messages.length;
  }, [messages.length]);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const composerSurfaceRef = useRef<HTMLDivElement | null>(null);

  // ChatGPT-style composer: stays short in chat-only mode and opens up a bit
  // more when a subject is attached, then grows with the text up to 200px.
  useLayoutEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    // A single-line row is 40px tall; the textarea grows with its content up
    // to 200px while the surrounding row stays anchored.
    const minHeight = 40;
    element.style.height = "auto";
    const next = Math.max(minHeight, Math.min(element.scrollHeight, 200));
    element.style.height = `${next}px`;
    element.style.overflowY = element.scrollHeight > 200 ? "auto" : "hidden";
  }, [inputValue, selectedSubjectId]);
  const activeConvIdRef = useRef<string | null>(routeConvId || null);
  const suppressRouteSyncRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  // Entering the tutor from another section must not jump to the newest
  // message. Auto-scroll is enabled only once the student sends something.
  const suppressAutoScrollRef = useRef(true);

  // Smooth "follow the tail" scroll while an answer streams in. A requestAnimationFrame
  // loop eases towards the bottom instead of jumping there on every token, and
  // stops as soon as the reader takes control of the scroll position.
  const followFrameRef = useRef<number | null>(null);
  const followLastTimeRef = useRef(0);
  const programmaticScrollRef = useRef(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const attachBtnRef = useRef<HTMLButtonElement | null>(null);

  const hasMessages = messages.length > 0;
  const showWelcomeGradient = !hasMessages && !isLoadingHistory;
  const isInputEmpty = inputValue === "";

  const expandComposer = useCallback(() => {
    setComposerExpanded(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);
  /** No subject at all: no library files, no subject-scoped knowledge. */
  const isChatOnly = selectedSubjectId === CHAT_ONLY_SUBJECT_ID;
  const activeSubject = isChatOnly
    ? CHAT_ONLY_SUBJECT
    : subjects.find((s) => s.id === selectedSubjectId) || subjects[0] || STARTER_SUBJECT;

  // Files belonging to the selected subject only, refreshed when the Library changes.
  const activeSubjectDocuments = useSubjectDocuments(activeSubject.id);

  // Study-time tracking: starts on the first sent message, heartbeats while
  // the student keeps interacting. Signed-in users only (guests no-op).
  const recordStudyActivity = useStudySessionTracker("ai_tutor", isChatOnly ? null : activeSubject.id);

  const subjectDocStatus = useMemo(
    () => getSubjectDocumentStatus(activeSubjectDocuments),
    [activeSubjectDocuments]
  );

  // Sync the ref with activeConvId inside a layout effect (before paint, no setState)
  useLayoutEffect(() => {
    activeConvIdRef.current = activeConvId;
  });

  const stopSmoothFollow = useCallback(() => {
    if (followFrameRef.current !== null) cancelAnimationFrame(followFrameRef.current);
    followFrameRef.current = null;
    followLastTimeRef.current = 0;
    programmaticScrollRef.current = false;
  }, []);

  const startSmoothFollow = useCallback(() => {
    if (followFrameRef.current !== null) return;
    if (!chatContainerRef.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const scroll = resolveFollowScroll(chatContainerRef.current);
      scroll.set(scroll.max);
      return;
    }
    followLastTimeRef.current = 0;
    programmaticScrollRef.current = true;
    followFrameRef.current = requestAnimationFrame(() =>
      smoothFollowStep(chatContainerRef, followFrameRef, followLastTimeRef, programmaticScrollRef, stopSmoothFollow)
    );
  }, [stopSmoothFollow]);

  // A wheel / touch / pointer interaction means the reader wants to move on their own.
  const handleUserScrollIntent = useCallback(() => {
    if (!generationActiveRef.current) return;
    isUserScrolledUpRef.current = true;
    stopSmoothFollow();
    setShowLatest(true);
  }, [stopSmoothFollow]);

  // Track if user manually scrolled up so we don't yank their reading position.
  // Frames produced by the follow loop are ignored, otherwise our own easing
  // would be mistaken for the user scrolling away from the bottom.
  const handleScroll = useCallback(() => {
    if (programmaticScrollRef.current || !chatContainerRef.current) return;
    const scroll = resolveFollowScroll(chatContainerRef.current);
    const distanceFromBottom = scroll.max - scroll.current;
    isUserScrolledUpRef.current = distanceFromBottom > 120;
    setShowLatest(distanceFromBottom > 120);
    // Scrolling back to the bottom while generating re-arms the smooth follow.
    if (!isUserScrolledUpRef.current && generationActiveRef.current) startSmoothFollow();
  }, [startSmoothFollow]);

  // "Latest" jump button: re-arm follow and ease back to the newest content.
  const scrollToLatest = useCallback(() => {
    isUserScrolledUpRef.current = false;
    suppressAutoScrollRef.current = false;
    setShowLatest(false);
    startSmoothFollow();
  }, [startSmoothFollow]);

  // The page (not the feed) is the scroll container on tall layouts.
  useEffect(() => {
    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("wheel", handleUserScrollIntent, { passive: true });
    window.addEventListener("touchstart", handleUserScrollIntent, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("wheel", handleUserScrollIntent);
      window.removeEventListener("touchstart", handleUserScrollIntent);
    };
  }, [handleScroll, handleUserScrollIntent]);

  // Every arrival in the tutor starts with auto-scroll suppressed, so coming
  // back from the Library/Dashboard shows the conversation at its normal top
  // instead of smoothly yanking the page down to the last message.
  useEffect(() => {
    suppressAutoScrollRef.current = true;
    return () => { suppressAutoScrollRef.current = true; };
  }, []);

  // ── Auto-scroll to latest response without interrupting manual reading ────
  useEffect(() => {
    if (suppressAutoScrollRef.current) return;
    if (messages.length === 0 || isUserScrolledUpRef.current) return;
    if (isTyping) {
      startSmoothFollow();
    } else {
      // End of a stream: snap the last few pixels instead of starting a second
      // smooth animation that fights the follow loop and jolts the composer.
      stopSmoothFollow();
      const scroll = resolveFollowScroll(chatContainerRef.current);
      scroll.set(scroll.max);
    }
  }, [messages, isTyping, startSmoothFollow, stopSmoothFollow]);

  useEffect(() => () => stopSmoothFollow(), [stopSmoothFollow]);

  // "New Chat" must be a clean slate: abort generation, forget the active
  // conversation and stop the URL-sync effect from restoring it.
  useEffect(() => {
    const handleNewChat = () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      generationActiveRef.current = false;
      stopSmoothFollow();
      isUserScrolledUpRef.current = false;
      sendInFlightRef.current = false;
      activeConvIdRef.current = null;
      suppressRouteSyncRef.current = true;
      // Navigation is owned by the button that called startNewChat(). Issuing
      // a second router navigation here (push + replace to /tutor in the same
      // tick) makes the App Router cancel both, so one click appeared to do
      // nothing. Keep this handler strictly for in-memory/stream cleanup.
      window.setTimeout(() => { suppressRouteSyncRef.current = false; }, 600);
    };
    window.addEventListener("comega:new-chat", handleNewChat);
    return () => window.removeEventListener("comega:new-chat", handleNewChat);
  }, [router, stopSmoothFollow]);

  /** Cards are a post-answer enhancement; failures never affect the answer. */
  const requestKnowledgeCards = useCallback(
    (
      messageId: string,
      question: string,
      answer: string,
      compact = false,
      isCancelled?: () => boolean,
      conversationHistory: Message[] = []
    ) => {
      // Casual conversation/note-free replies never get study follow-up cards.
      if (!answer.trim() || compact) return;
      const recentHistory = conversationHistory
        .filter((entry) => (entry.role === "user" || entry.role === "assistant") && entry.body?.trim())
        .slice(-8)
        .map((entry) => ({
          role: entry.role as "user" | "assistant",
          content: entry.body.slice(0, 4000),
        }));
      const recentUserQuestions = recentHistory
        .filter((entry) => entry.role === "user")
        .map((entry) => entry.content);
      // Only knowledge/study answers (and their follow-ups) get cards — never casual chat.
      const questionAnalysis = analyseQuestion(
        question,
        isChatOnly ? "" : activeSubject.title,
        recentUserQuestions,
        recentHistory
      );
      const requestKind = classifyRequestKind(question, questionAnalysis);
      const isFollowUpStudyTurn =
        questionAnalysis.isFollowUp &&
        recentUserQuestions.some((priorQuestion) => {
          const priorAnalysis = analyseQuestion(priorQuestion);
          return classifyRequestKind(priorQuestion, priorAnalysis) === "research";
        });
      if (requestKind !== "research" && !isFollowUpStudyTurn) return;
      const language =
        preferences.responseLanguage === "auto" ? detectLanguage(question) : preferences.responseLanguage;
      void getApiAuthHeaders({ "Content-Type": "application/json" })
        .then((headers) =>
          fetch("/api/knowledge-cards", {
            method: "POST",
            headers,
            body: JSON.stringify({
              question,
              answer,
              subjectTitle: isChatOnly ? undefined : activeSubject.title,
              language,
              history: recentHistory.length > 0 ? recentHistory : undefined,
            }),
          })
        )
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          const cards: KnowledgeCard[] = Array.isArray(data?.cards) ? data.cards : [];
          if (cards.length === 0 || isCancelled?.()) return;
          setCardsByMessage((prev) => ({ ...prev, [messageId]: cards }));
        })
        .catch(() => { /* optional enhancement — never fail the answer */ });
    },
    [activeSubject.title, isChatOnly, preferences.responseLanguage]
  );

  /**
   * Cards are regenerated from stored study answers when a conversation is
   * reloaded, so refreshing the page never makes them disappear.
   */
  const restoreCardsForConversation = useCallback(
    (loaded: Message[], isCancelled: () => boolean) => {
      const recent = loaded.slice(-8);
      for (let index = 0; index < recent.length; index += 1) {
        const msg = recent[index];
        if (msg.role !== "assistant" || msg.compact || msg.error || !msg.body?.trim()) continue;
        let priorIndex = -1;
        for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
          if (recent[cursor].role === "user" && recent[cursor].body?.trim()) {
            priorIndex = cursor;
            break;
          }
        }
        if (priorIndex >= 0) {
          requestKnowledgeCards(
            msg.id,
            recent[priorIndex].body,
            msg.body,
            false,
            isCancelled,
            recent.slice(0, priorIndex)
          );
        }
      }
    },
    [requestKnowledgeCards]
  );

  // ── Load conversation when URL changes ────────────────────────────────
  // We use a callback-based approach so we never call setState at the top of
  // the effect body — all setStates happen inside async callbacks.
  useEffect(() => {
    let isCancelled = false;

    const run = async () => {
      if (routeConvId) {
        // If routeConvId matches what's already active in memory, don't re-fetch
        if (routeConvId === activeConvIdRef.current && messagesLengthRef.current > 0) {
          setIsLoadingHistory(false);
          return;
        }

        setIsLoadingHistory(true);
        await Promise.all([
          fetchConversationById(routeConvId, user?.id),
          fetchConversationMessages(routeConvId),
        ]).then(([conv, loadedMsgs]) => {
          if (isCancelled) return;
          if (!conv && loadedMsgs.length === 0) {
            router.replace("/tutor");
            return;
          }
          loadConversation(routeConvId, conv?.title ?? "", loadedMsgs);
          setCardsByMessage({});
          // Rebuild cards for stored study answers so reloads keep them visible.
          restoreCardsForConversation(loadedMsgs, () => isCancelled);
          // Keep the composer in sync with the conversation's subject, so a
          // Chat only chat never silently starts reading a subject's files
          // (and vice versa).
          if (conv?.subjectId) setSelectedSubjectId(conv.subjectId);
          setIsLoadingHistory(false);
        }).catch((err) => {
          if (!isCancelled) {
            console.error("Error loading conversation:", err);
            setIsLoadingHistory(false);
            router.replace("/tutor");
          }
        });
      } else {
        // Navigating back to /tutor:
        // If an active conversation is already loaded in our in-memory session,
        // sync the URL without reloading — unless New Chat just cleared it.
        if (suppressRouteSyncRef.current) {
          suppressRouteSyncRef.current = false;
          setIsLoadingHistory(false);
          return;
        }
        if (activeConvIdRef.current) {
          window.history.replaceState(null, "", `/tutor/${activeConvIdRef.current}`);
        }
        setIsLoadingHistory(false);
      }
    };

    run();
    return () => { isCancelled = true; };
  }, [routeConvId, user?.id, router, loadConversation, setSelectedSubjectId, restoreCardsForConversation]);

  const handleSaveMessage = useCallback(
    (msg: Message) => {
      if (!msg.body) return;
      const firstLine = msg.body.split("\n")[0].replace(/[#*_`]+/g, "").trim();
      const title = firstLine.length > 5 ? firstLine.slice(0, 48) : `Notes: ${activeSubject.title}`;
      setSaveModalResource({
        id: `note-${msg.id}`,
        title,
        content: msg.body,
        type: "note",
        sourceMessageId: msg.id,
      });
      setIsSaveModalOpen(true);
    },
    [activeSubject.title]
  );

  const handleSaveResource = useCallback(
    (resource: GeneratedResource) => {
      setSaveModalResource({
        id: resource.id,
        title: resource.title,
        content: resource.content || resource.description,
        type: resource.type === "pdf" ? "pdf" : resource.type === "summary" ? "summary" : "note",
      });
      setIsSaveModalOpen(true);
    },
    []
  );

  const handlePreviewResource = useCallback((resource: GeneratedResource) => {
    setPreviewResource(resource);
  }, []);

  const handleClosePreview = useCallback(() => {
    setPreviewResource(null);
  }, []);

  const handleStopGeneration = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    generationActiveRef.current = false;
    setIsTyping(false);
  }, [setIsTyping]);

  const executeTutorGeneration = useCallback(
    async (
      text: string,
      targetConvId: string,
      regenerateAngle?: "simpler" | "detailed" | "exam_focus",
      requestAttachments: AttachedFile[] = [],
    ) => {
      if (!text.trim()) return;

      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;
      generationActiveRef.current = true;
      // A real turn is starting — from now on follow the newest message.
      suppressAutoScrollRef.current = false;

      setIsTyping(true);
      setLastPrompt(text.trim());
      lastPromptRef.current = text.trim();
      setResearchStage("understanding");

      const assistantMessageId =
        typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `msg-assistant-${Date.now()}`;

      // Insert temporary streaming message placeholder
      setMessages((prev) => [
        ...prev,
        {
          id: assistantMessageId,
          conversationId: targetConvId,
          role: "assistant",
          body: "",
          createdAt: new Date().toISOString(),
        },
      ]);

      // One silent retry for transient provider/network hiccups. Each attempt
      // gets a fresh revealer so no half-answer can leak into the retry.
      const runAttempt = async (attempt: number): Promise<boolean> => {
        let retry = false;
        const revealer = new WordRevealQueue({
          onReveal: (visible) => {
            setMessages((prev) =>
              prev.map((msg) => (msg.id === assistantMessageId ? { ...msg, body: visible } : msg))
            );
          },
        });
        setMessages((prev) => prev.map((msg) => msg.id === assistantMessageId ? { ...msg, body: "", error: false } : msg));

        try {
        // Subject knowledge base: read this subject's files fresh at send time so
        // an upload that just finished is included, and so another subject's
        // files can never leak into this answer. The question is passed so large
        // files are cut down to their most relevant passages. In Chat only mode
        // no subject is selected, so nothing from the Library is sent at all.
        const subjectContext = isChatOnly
          ? null
          : buildSubjectContext(
              { id: activeSubject.id, title: activeSubject.title },
              getStoredDocuments(activeSubject.id),
              text
            );

        // Send the real conversation so SISM's Context Awareness System can
        // resolve follow-ups and build on what it already told the student.
        // The server re-validates alternating user/assistant order.
        const requestHistory = messages
          .filter(
            (msg) =>
              (msg.role === "user" || msg.role === "assistant") &&
              !msg.error &&
              Boolean(msg.body.trim())
          )
          .slice(-24)
          .map((msg) => ({
            role: msg.role as "user" | "assistant",
            content: msg.body.slice(0, 12000),
          }));
        // On regenerate the user turn is already on screen; don't send it twice.
        const tail = requestHistory[requestHistory.length - 1];
        if (tail?.role === "user" && tail.content.trim() === text.trim()) requestHistory.pop();

        // Auto mode: remember the language the student actually writes in, so
        // quizzes and flashcards generated later stay in the same language.
        if (preferences.responseLanguage === "auto") {
          rememberDetectedLanguage(detectLanguage(text));
        }

        const res = await fetch("/api/tutor", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
          },
          signal: controller.signal,
          body: JSON.stringify({
            message: text.trim(),
            subjectId: activeSubject.id,
            conversationId: targetConvId,
            history: requestHistory,
            stream: true,
            regenerateAngle,
            reasoningEffort: reasoningLevel,
            responseLanguage: preferences.responseLanguage,
            useExternalResearch: true,
            useUserMemory: preferences.allowDataPersonalization,
            attachments: requestAttachments.map(({ name, mimeType, dataUrl }) => ({ name, mimeType, dataUrl })),
            ...(subjectContext ? { subjectContext: subjectContext.payload } : {}),
            ...(preferences.allowDataPersonalization ? { userDataContext: buildUserDataSnapshot() } : {}),
          }),
        });

        if (!res.ok) {
          const errorData = await res.json().catch(() => null);
          const err = new Error(
            typeof errorData?.error === "string" ? errorData.error : `Server returned status ${res.status}`
          ) as Error & { status?: number };
          err.status = res.status;
          throw err;
        }

        const contentType = res.headers.get("content-type") || "";

        // If streaming SSE response
        if (contentType.includes("text/event-stream") && res.body) {
          const reader = res.body.getReader();
          try {
            const decoder = new TextDecoder("utf-8");
            let accumulatedText = "";
            let buffer = "";
            let streamError: string | null = null;
            let partialAnswer = "";
            let receivedDone = false;
            let researchSources: ExternalSource[] = [];
            let responseImages: WebImage[] = [];

            streamReadLoop: while (true) {
              const { done, value } = await reader.read();
              if (done) break;

              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split("\n\n");
              buffer = lines.pop() || "";

              for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith("data: ")) continue;
                const jsonStr = trimmed.slice(6);

                try {
                  const event = JSON.parse(jsonStr);

                  if (event.type === "stage") {
                    setResearchStage(event.stage);
                  } else if (event.type === "sources") {
                    // Guard: an empty re-emission must never wipe sources the
                    // route preflight already streamed.
                    if (Array.isArray(event.sources) && event.sources.length) {
                      researchSources = event.sources;
                      setMessages((prev) =>
                        prev.map((msg) => msg.id === assistantMessageId ? { ...msg, sources: researchSources } : msg)
                      );
                    }
                  } else if (event.type === "images") {
                    responseImages = Array.isArray(event.images) ? event.images : [];
                    setMessages((prev) =>
                      prev.map((msg) => msg.id === assistantMessageId ? { ...msg, images: responseImages } : msg)
                    );
                  } else if (event.type === "restart") {
                    // The provider failed mid-stream. Discard the partial text
                    // so the retry replaces it instead of duplicating it.
                    accumulatedText = "";
                    partialAnswer = "";
                    streamError = null;
                    responseImages = [];
                    revealer.reset();
                    setMessages((prev) =>
                      prev.map((msg) => msg.id === assistantMessageId ? { ...msg, body: "", error: false, images: [] } : msg)
                    );
                  } else if (event.type === "token") {
                    accumulatedText += event.text;
                    // Words are revealed on a steady cadence rather than in the
                    // provider's bursty chunks.
                    revealer.push(event.text);
                  } else if (event.type === "done") {
                    receivedDone = true;
                    // Keep revealing the remaining words one at a time, then
                    // swap in the authoritative clean text. Stop still works
                    // during this tail animation.
                    revealer.flushFast();
                    await revealer.drain(controller.signal);
                    if (controller.signal.aborted) {
                      setMessages((prev) => prev.map((msg) => msg.id === assistantMessageId
                        ? { ...msg, body: "Response stopped.", error: true }
                        : msg));
                      break streamReadLoop;
                    }
                    setIsTyping(false);
                    generationActiveRef.current = false;
                    const finalBody = event.cleanText || accumulatedText;
                    setMessages((prev) =>
                      prev.map((msg) =>
                        msg.id === assistantMessageId
                          ? {
                              ...msg,
                              body: finalBody,
                              resources: event.resources,
                              citations: event.citations,
                              sources: Array.isArray(event.sources) && event.sources.length ? event.sources : researchSources,
                              images: responseImages,
                              compact: Boolean(event.compact),
                            }
                          : msg
                      )
                    );

                    // Cards are derived from the settled answer only — after the
                    // response has fully generated, not while it streams.
                    requestKnowledgeCards(assistantMessageId, text, finalBody, Boolean(event.compact), undefined, messages);

                    // Persist assistant message to database
                    void saveMessage({
                      id: assistantMessageId,
                      conversationId: targetConvId,
                      userId: user?.id || "",
                      role: "assistant",
                      content: finalBody,
                      resources: event.resources,
                      citations: event.citations,
                      sources: Array.isArray(event.sources) && event.sources.length ? event.sources : researchSources,
                      images: responseImages,
                    })
                      .then(() => window.dispatchEvent(new CustomEvent("comega:refresh-chats")))
                      .catch((error) => console.warn("Could not persist Tutor message:", error));
                    // The terminal SSE event is authoritative. Do not leave the
                    // composer/actions in a generating state while waiting for EOF.
                    break streamReadLoop;
                  } else if (event.type === "error") {
                    streamError = typeof event.error === "string" ? event.error : "The tutor could not complete this response. Please try again.";
                    if (typeof event.partialText === "string") partialAnswer = event.partialText;
                  }
                } catch {
                  // Ignore partial JSON chunks
                }
              }
              if (streamError) break;
            }
            // Stop pacing before settling the bubble, otherwise a queued word
            // could overwrite the interrupted notice a tick later.
            revealer.stop();
            if (streamError || !receivedDone) {
              const reason = streamError || "The response ended before completion.";
              if (attempt === 1 && isRetryableTutorFailure(reason)) {
                retry = true;
              } else {
                // Keep any streamed text visible, but clearly mark it incomplete.
                // It is never persisted or presented as a completed answer.
                const body = (partialAnswer || accumulatedText).trim()
                  ? `${(partialAnswer || accumulatedText).trim()}\n\n---\n\n_Response interrupted — ${reason}_`
                  : reason;
                setMessages((prev) => prev.map((msg) => msg.id === assistantMessageId ? { ...msg, body, error: true } : msg));
              }
            }
          } finally {
            try { await reader.cancel(); } catch { /* stream may already be closed */ }
            try { reader.releaseLock(); } catch { /* ignore */ }
          }
        } else {
          // Non-streaming fallback
          const data = await res.json();
          if (data?.message) {
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === assistantMessageId ? data.message : msg
              )
            );

            requestKnowledgeCards(data.message.id || assistantMessageId, text, data.message.body || "", Boolean(data.message.compact), undefined, messages);

            void saveMessage({
              id: data.message.id || assistantMessageId,
              conversationId: targetConvId,
              userId: user?.id || "",
              role: "assistant",
              content: data.message.body,
              resources: data.message.resources,
              citations: data.message.citations,
              sources: data.message.sources,
            })
              .then(() => window.dispatchEvent(new CustomEvent("comega:refresh-chats")))
              .catch((error) => console.warn("Could not persist Tutor message:", error));
          }
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") {
          // Stop leaves a settled message instead of a permanent thinking placeholder.
          setMessages((prev) => prev.map((msg) => msg.id === assistantMessageId
            ? { ...msg, body: "Response stopped. Ask me whenever you're ready.", error: true }
            : msg));
          return true;
        }
        if (attempt === 1 && isRetryableTutorFailure(err)) {
          console.warn("[tutor] transient failure — retrying once:", err instanceof Error ? err.message.slice(0, 160) : err);
          retry = true;
        } else {
          console.error("Tutor generation failed:", err);
          // Never replace an API failure with canned subject-specific content.
          setMessages((prev) => prev.map((msg) => msg.id === assistantMessageId
            ? { ...msg, body: friendlyTutorError(err), error: true }
            : msg));
        }
      } finally {
        revealer.stop();
        if (!retry) {
          generationActiveRef.current = false;
          setIsTyping(false);
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
          }
        }
      }
      return !retry;
      };

      for (let attempt = 1; attempt <= 2; attempt++) {
        const settled = await runAttempt(attempt);
        if (settled) break;
        // Brief pause so a provider's rate-limit window can recover.
        await new Promise((resolve) => setTimeout(resolve, 900));
        if (controller.signal.aborted) {
          setMessages((prev) => prev.map((msg) => msg.id === assistantMessageId
            ? { ...msg, body: "Response stopped. Ask me whenever you're ready.", error: true }
            : msg));
          break;
        }
      }
    },
    [activeSubject.id, activeSubject.title, isChatOnly, messages, reasoningLevel, preferences.allowDataPersonalization, preferences.responseLanguage, requestKnowledgeCards, session, user, setIsTyping, setLastPrompt, setMessages]
  );

  const handleVoiceTranscript = useCallback((newText: string) => {
    setInputValue(newText);
  }, [setInputValue]);

  const {
    isRecording,
    isTranscribing,
    audioLevel,
    errorMessage: voiceError,
    toggleRecording,
    stopRecording,
  } = useVoiceInput({
    onTranscript: handleVoiceTranscript,
    currentInput: inputValue,
  });

  // The composer collapses only for a pristine, empty welcome screen. Once a
  // conversation, draft, chip or attachment exists it stays in full form.
  const composerCollapsed =
    !composerExpanded &&
    !hasMessages &&
    isInputEmpty &&
    !selectedChip &&
    attachments.length === 0 &&
    !isRecording &&
    !isTranscribing;

  const sendMessage = useCallback(
    async (text: string) => {
      if (!text.trim()) return;
      if (isTyping || generationActiveRef.current || sendInFlightRef.current) {
        setSendError("Please wait for the current reply to finish before sending another message.");
        return;
      }
      sendInFlightRef.current = true;
      setSendError(null);
      setFailedSend(null);
      try {
        stopRecording();
        ttsEngine.stop();
        isUserScrolledUpRef.current = false;

        // Build the full prompt text — append attachment context
        let fullText = text.trim();
        if (attachments.length > 0) {
          const attachmentContext = attachments
            .map((a) => {
              if (a.isImage) {
                return `\n\n[Attached image: ${a.name}]`;
              }
              // For non-image files, embed the data URL as a note (Gemini will read it)
              return `\n\n[Attached file: ${a.name} (${formatBytes(a.size)})]`;
            })
            .join("");
          fullText = fullText + attachmentContext;
        }

        let targetConvId = activeConvIdRef.current;

        // UUID so the optimistic bubble, local store and Supabase row all share
        // one id (see saveMessage) — reloads reconcile instead of duplicating.
        const userMsgId =
          typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `msg-${Date.now()}`;
        const userMsg: Message = {
          id: userMsgId,
          conversationId: targetConvId || `local-${userMsgId}`,
          role: "user",
          body: text.trim(),
          createdAt: new Date().toISOString(),
          attachments: attachments.length > 0 ? attachments.map((a) => ({ name: a.name, isImage: a.isImage, dataUrl: a.previewDataUrl, mimeType: a.mimeType, size: a.size })) : undefined,
        };
        // Optimistic: show the user's message immediately, before any DB round-trip.
        setMessages((prev) => [...prev, userMsg]);
        recordStudyActivity();
        setInputValue("");
        setSelectedChip(null);
        setAttachments([]);

        // If no active conversation, create one now that the message is on screen.
        if (!targetConvId) {
          try {
            const title = generateChatTitle(text);
            const newConv = await createConversation(user?.id || "", title, activeSubject.id);
            const createdConvId = newConv.id;
            targetConvId = createdConvId;
            setActiveConvId(createdConvId);
            setConversationTitle(newConv.title);
            setMessages((prev) => prev.map((msg) => (msg.id === userMsgId ? { ...msg, conversationId: createdConvId } : msg)));
            window.history.replaceState(null, "", `/tutor/${targetConvId}`);
          } catch (error) {
            console.warn("Could not start conversation:", error);
            setMessages((prev) => prev.map((msg) => (msg.id === userMsgId ? { ...msg, error: true } : msg)));
            setFailedSend({ id: userMsgId, text: text.trim() });
            setSendError("Couldn't start this chat. Check your connection and try again.");
            return;
          }
        }
        // Analytics gate: only genuine learning messages become dashboard
        // activity. Greetings/small talk still chat normally — they just
        // never create study events, subject progress, or quiz picks.
        const intent = classifyChatIntent(text.trim());
        if ((user?.id || isTemporaryDashboardEnabled) && intent.isLearning) {
          void recordIntelligenceEvent({
            userId: user?.id,
            type: "topic_studied",
            // Chat only has no subject, so it must not create a subject row on
            // the dashboard.
            ...(isChatOnly ? {} : { subjectId: activeSubject.id }),
            resourceId: userMsg.id,
            idempotencyKey: `topic:${userMsg.id}`,
            metadata: {
              topic: generateChatTitle(text),
              intent: intent.intent,
              ...(isChatOnly ? {} : { subjectTitle: activeSubject.title }),
              conversationId: targetConvId,
            },
          });
        }
        setInputValue("");
        setSelectedChip(null);
        setAttachments([]);

        // Persist in the background so the AI request starts without DB latency.
        void saveMessage({
          id: userMsgId,
          conversationId: targetConvId,
          userId: user?.id || "",
          role: "user",
          content: text.trim(),
        })
          .then(() => window.dispatchEvent(new CustomEvent("comega:refresh-chats")))
          .catch((error) => console.warn("Could not persist Tutor message:", error));

        executeTutorGeneration(fullText, targetConvId, undefined, attachments);
      } finally {
        sendInFlightRef.current = false;
      }
    },
    [
      attachments,
      activeSubject.id,
      activeSubject.title,
      executeTutorGeneration,
      isChatOnly,
      isTyping,
      setActiveConvId,
      setAttachments,
      setConversationTitle,
      setInputValue,
      setMessages,
      setSelectedChip,
      stopRecording,
      recordStudyActivity,
      user,
    ]
  );

  const handleRetryFailedSend = useCallback(() => {
    if (!failedSend) return;
    const { id, text } = failedSend;
    setFailedSend(null);
    setSendError(null);
    setMessages((prev) => prev.filter((msg) => msg.id !== id));
    void sendMessage(text);
  }, [failedSend, sendMessage, setMessages]);

  const handleRetryLast = useCallback(() => {
    executeTutorGeneration(lastPromptRef.current, activeConvIdRef.current || "conv-live");
  }, [executeTutorGeneration]);

  // Clicking a card asks its topic as a normal follow-up, so the existing
  // conversation history and subject context are preserved automatically.
  const handleCardOpen = useCallback(
    (query: string) => {
      void sendMessage(query);
    },
    [sendMessage]
  );

  const processPickedFiles = useCallback(async (fileList: FileList | File[]) => {
    const files = fileList;
    if (!files || files.length === 0) return;
    const MAX = 5;
    const remaining = MAX - attachments.length;
    const toProcess = Array.from(files).slice(0, remaining);
    let totalSize = attachments.reduce((total, attachment) => total + attachment.size, 0);
    const acceptedFiles: File[] = [];
    for (const file of toProcess) {
      if (file.size > 8 * 1024 * 1024 || totalSize + file.size > 12 * 1024 * 1024) {
        toast.error("Attachments must be 8 MB or smaller each and 12 MB or smaller in total.");
        continue;
      }
      acceptedFiles.push(file);
      totalSize += file.size;
    }
    const newAttachments: AttachedFile[] = await Promise.all(acceptedFiles.map(async (file) => {
      const mimeType = getUploadMimeType(file);
      const dataUrl = await readFileAsDataUrl(file);
      const isImage = mimeType.startsWith("image/");
      return {
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        size: file.size,
        mimeType,
        dataUrl,
        previewDataUrl: isImage ? await createImagePreview(dataUrl) : undefined,
        isImage,
      };
    }));
    setAttachments((prev) => [...prev, ...newAttachments]);
  }, [attachments, setAttachments]);

  const handleFilePick = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    await processPickedFiles(e.target.files ?? []);
    // Reset so the same file can be re-selected
    e.target.value = "";
  }, [processPickedFiles]);

  // Drag-and-drop attachments onto the chat stage.
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const fileDragDepthRef = useRef(0);
  const handleStageDragOver = useCallback((e: React.DragEvent) => {
    if (!Array.from(e.dataTransfer.types).includes("Files")) return;
    e.preventDefault();
    fileDragDepthRef.current += 1;
    setIsFileDragOver(true);
  }, []);
  const handleStageDragLeave = useCallback(() => {
    fileDragDepthRef.current = Math.max(0, fileDragDepthRef.current - 1);
    if (fileDragDepthRef.current === 0) setIsFileDragOver(false);
  }, []);
  const handleStageDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    fileDragDepthRef.current = 0;
    setIsFileDragOver(false);
    void processPickedFiles(e.dataTransfer.files);
  }, [processPickedFiles]);

  /** Adds a photo taken with the in-app camera to the composer attachments. */
  const handleCameraCapture = useCallback(async (dataUrl: string) => {
    const remaining = 5 - attachments.length;
    if (remaining <= 0) {
      toast.error("You can attach up to 5 items at a time.");
      return;
    }
    // JPEG data URLs: size is ~3/4 of the base64 length.
    const base64 = dataUrl.split(",")[1] || "";
    const size = Math.round((base64.length * 3) / 4);
    const totalSize = attachments.reduce((total, attachment) => total + attachment.size, 0);
    if (size > 8 * 1024 * 1024 || totalSize + size > 12 * 1024 * 1024) {
      toast.error("Photos must be 8 MB or smaller each and 12 MB or smaller in total.");
      return;
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const attachment: AttachedFile = {
      id: `att-camera-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `camera-photo-${stamp}.jpg`,
      size,
      mimeType: "image/jpeg",
      dataUrl,
      previewDataUrl: await createImagePreview(dataUrl),
      isImage: true,
    };
    setAttachments((prev) => [...prev, attachment]);
    toast.success("Photo added to your message");
    inputRef.current?.focus();
  }, [attachments, setAttachments]);

  const removeAttachment = useCallback((id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }, [setAttachments]);

  const handleSubmit = useCallback(() => {
    const trimmed = inputValue.trim();
    if (!trimmed && !selectedChip && attachments.length === 0) return;

    let fullPrompt = "";
    if (selectedChip) {
      if (selectedChip.id === "Write Code") {
        fullPrompt = trimmed
          ? `[${selectedChip.label}] Write code for: ${trimmed}`
          : `[${selectedChip.label}]`;
      } else {
        fullPrompt = trimmed ? `[${selectedChip.label}] ${trimmed}` : `[${selectedChip.label}]`;
      }
    } else {
      fullPrompt = trimmed || (attachments.length > 0 ? "Please analyse these attachments." : "");
    }

    if (!fullPrompt) return;

    sendMessage(fullPrompt);
  }, [attachments.length, inputValue, selectedChip, sendMessage]);

  const handleCopyUserMessage = useCallback(async (msg: Message) => {
    try {
      await navigator.clipboard.writeText(msg.body);
      toast.success("Message copied");
    } catch {
      toast.error("Could not copy the message.");
    }
  }, []);

  /** Loads a sent message back into the composer so it can be edited and resent. */
  const handleEditUserMessage = useCallback((msg: Message) => {
    const index = messages.findIndex((item) => item.id === msg.id);
    if (index < 0) return;
    setMessages((previous) => previous.slice(0, index + 1));
    setInputValue(msg.body);
    setSelectedChip(null);
    setAttachments([]);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(msg.body.length, msg.body.length);
    });
    toast("Message loaded — edit it and press Enter to send again");
  }, [messages, setMessages, setInputValue, setSelectedChip, setAttachments]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
        e.preventDefault();
        handleSubmit();
      } else if (e.key === "Backspace" && inputValue === "" && selectedChip) {
        setSelectedChip(null);
      }
    },
    [handleSubmit, inputValue, selectedChip, setSelectedChip]
  );

  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length > 0) {
        e.preventDefault();
        void processPickedFiles(files);
      }
    },
    [processPickedFiles]
  );

  useEffect(() => {
    if (!attachMenuOpen && !subjectMenuOpen && !modelMenuOpen && !effortMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAttachMenuOpen(false);
        setSubjectMenuOpen(false);
        setModelMenuOpen(false);
        setEffortMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [attachMenuOpen, subjectMenuOpen, modelMenuOpen, effortMenuOpen]);

  const handleRegenerateWithAngle = useCallback(
    (angle: "simpler" | "detailed") => {
      if (!lastPrompt) return;
      const targetConvId = activeConvIdRef.current || "conv-live";
      executeTutorGeneration(lastPrompt, targetConvId, angle);
    },
    [lastPrompt, executeTutorGeneration]
  );

  const handleRegenerateLast = useCallback(() => {
    handleRegenerateWithAngle("simpler");
  }, [handleRegenerateWithAngle]);

  const handleCardClick = useCallback(
    (action: string) => {
      stopRecording();
      setSelectedCardTitle(action);
      setTimeout(() => setSelectedCardTitle(null), 220);

      const chip = SUGGESTION_CHIPS[action];
      if (!chip) return;

      setSelectedChip(chip);

      // Focus the input so the user can immediately type their topic
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    },
    [stopRecording, setSelectedCardTitle, setSelectedChip]
  );

  return (
    <PageTransition>
    <div
      className={`tutor-stage flex-1 flex flex-col relative ${
        hasMessages && !isLoadingHistory ? "tutor-stage-chat min-h-0" : "justify-between min-h-full"
      } ${!hasMessages ? "tutor-home-scope" : ""}`}
      onDragOver={handleStageDragOver}
      onDragLeave={handleStageDragLeave}
      onDrop={handleStageDrop}
    >
      {/* Home-screen-scoped styles (welcome state only; inert in chat) */}
      <style>{`
.tutor-stage{background:#000}
html:has(.tutor-stage),body:has(.tutor-stage),.workspace-root:has(.tutor-stage),.workspace-root:has(.tutor-stage) .workspace-main{background:#000}
.tutor-stage.tutor-home-scope{background:#000;color:#eef4f0}
.cm-home-orb{animation:cm-home-breathe 9s ease-in-out infinite alternate}
@keyframes cm-home-breathe{to{transform:translateY(-14px)}}
@media (prefers-reduced-motion: reduce){.cm-home-orb{animation:none}}
.tutor-home-scope .tutor-home-acts>button{background:rgba(10,10,11,0.62);border:1px solid rgba(255,255,255,.12);border-radius:18px !important;backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px)}
.tutor-home-scope .tutor-home-acts>button svg{stroke:#d6d6da}
.tutor-stage button:focus-visible{outline:2px solid #63f2a8;outline-offset:2px}
      `}</style>
      {isFileDragOver && (
        <div className="pointer-events-none absolute inset-3 z-40 grid place-items-center rounded-[20px] border-2 border-dashed border-white/25 bg-black/60 backdrop-blur-sm animate-fade-in">
          <span className="text-[14px] font-medium text-[#E5E5E5]">Drop to attach</span>
        </div>
      )}
      {/* Guests (skipped login): Log in shortcut in the top-right corner. */}
      {!authLoading && !user && (
        <Link
          href="/login"
          className="absolute right-4 top-4 z-30 inline-flex h-9 items-center rounded-full bg-white px-4 text-[13px] font-medium text-black transition-colors hover:bg-white/85 focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-offset-2 lg:fixed lg:right-6 lg:top-[14px] lg:z-40"
        >
          Log in
        </Link>
      )}
      {/* ── Home orb backdrop (welcome only; fades out in chat) ──────────── */}
      <div
        className="tutor-glow-layer pointer-events-none fixed inset-0 z-0 overflow-hidden"
        aria-hidden="true"
        style={{
          contain: "strict",
          isolation: "isolate",
          opacity: showWelcomeGradient ? 1 : 0,
          visibility: showWelcomeGradient ? "visible" : "hidden",
          // The breathing keyframes animate opacity on the inner glow, so the
          // fade has to live on this outer wrapper to be honoured. Scale down
          // gently on exit instead of letting the gradient snap away.
          transform: showWelcomeGradient ? "scale(1)" : "scale(0.96)",
          transition: showWelcomeGradient
            ? "opacity 650ms ease-out, transform 650ms cubic-bezier(0.22, 1, 0.36, 1), visibility 0s linear 0s"
            : "opacity 650ms ease-out, transform 650ms cubic-bezier(0.22, 1, 0.36, 1), visibility 0s linear 650ms",
        }}
      >
        <div className="tutor-glow-inner">
          <div className="tutor-glow-breathe">
            {/* Home orb: one huge circle, top edge at 76% of the screen */}
            <div
              className="cm-home-orb absolute"
              style={{
                left: "50%",
                top: "76%",
                width: "max(150vw, 900px)",
                aspectRatio: "1",
                borderRadius: "50%",
                translate: "-50% 0",
                background:
                  "radial-gradient(circle at 50% 0, #2e1220 0, #0d0a10 22%, #050506 45%)",
                boxShadow:
                  "inset 0 1px 0 rgba(255,214,236,.9), inset 0 22px 45px -18px rgba(255,46,136,.5), 0 -2px 24px rgba(255,46,136,.45), 0 -12px 70px -6px rgba(255,46,136,.38), 0 -60px 180px rgba(217,70,143,.22)",
                backfaceVisibility: "hidden",
              }}
            />
          </div>
        </div>
      </div>

      {/* ── Content + optional Code Runner (both reflow inside this row) ─── */}
      <div className="cr-layout relative z-10">
      <div className={`tutor-readable-width relative z-10 flex-1 flex flex-col ${
        !hasMessages && !isLoadingHistory
          ? "justify-center tutor-welcome-centered"
          : "justify-between min-h-0"
      }`}>
        {!hasMessages && !isLoadingHistory && <StarSky />}
        {isLoadingHistory ? (
          <div style={{ "--i": 0 } as React.CSSProperties} className="flex-1 flex flex-col items-center justify-center py-20 text-gray-400 gap-3 cm-reveal cm-skeleton">
            <Loader2 className="w-5 h-5 animate-spin text-[#D4D4D8]" />
            <span className="text-xs">Loading conversation history...</span>
          </div>
        ) : !hasMessages ? (
          /* Welcome Screen */
          <div style={{ "--i": 0 } as React.CSSProperties} className="flex flex-col items-center min-h-0 w-full cm-reveal">
            <div className="px-4 sm:px-0 ml-1.5 sm:ml-0 mb-[22px] w-full max-w-[640px] overflow-hidden text-left">
              <div
                className="text-[clamp(32px,5vw,46px)] font-medium tracking-[-0.035em] text-[#eef4f0]"
                style={{ lineHeight: 1.12, textShadow: "0 2px 24px #000" }}
              >
                <SplitTextGreeting greetingIndex={greetingIndex} userName={userFirstName} />
              </div>
            </div>
          </div>
        ) : (
          /* Active Chat Feed */
          <div className="flex-1 flex flex-col min-h-0 py-3">
            <div
              ref={chatContainerRef}
              onScroll={handleScroll}
              onWheel={handleUserScrollIntent}
              onTouchStart={handleUserScrollIntent}
              onPointerDown={handleUserScrollIntent}
              className="tutor-chat-scroll flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3.5 pr-0.5 pb-4 mx-auto w-full max-w-[720px]"
            >
              {messages.map((msg, idx) => (
                <ChatMessageItem
                  key={msg.id}
                  msg={msg}
                  isStreaming={isTyping && idx === messages.length - 1 && msg.role === "assistant"}
                  researchStage={
                    isTyping && idx === messages.length - 1 && msg.role === "assistant"
                      ? researchStage
                      : undefined
                  }
                  isSaved={savedMessages[msg.id] || isResourceSaved(`note-${msg.id}`)}
                  savedResources={savedResources}
                  onSaveMessage={handleSaveMessage}
                  onPreviewResource={handlePreviewResource}
                  onSaveResource={handleSaveResource}
                  knowledgeCards={cardsByMessage[msg.id]}
                  onOpenKnowledgeCard={handleCardOpen}
                  onRegenerate={
                    idx === messages.length - 1 && msg.role === "assistant"
                      ? handleRegenerateLast
                      : undefined
                  }
                  onRegenerateAngle={
                    idx === messages.length - 1 && msg.role === "assistant"
                      ? handleRegenerateWithAngle
                      : undefined
                  }
                  quizHref={
                    msg.role === "assistant" && !isChatOnly
                      ? `/assessment?subjectId=${encodeURIComponent(activeSubject.id)}&topic=${encodeURIComponent(activeSubject.title)}`
                      : undefined
                  }
                  flashcardsHref={
                    msg.role === "assistant"
                      ? `/flashcards?topic=${encodeURIComponent(activeSubject.title)}`
                      : undefined
                  }
                  onRetry={handleRetryLast}
                  onCopyMessage={handleCopyUserMessage}
                  onEditMessage={handleEditUserMessage}
                  onOpenRunner={openRunner}
                />
              ))}

              {isTyping && messages[messages.length - 1]?.role === "user" && (
                <div className="flex items-center gap-2.5 p-3 rounded-[10px] bg-[var(--card-bg)] border border-white/[0.07] text-[13px] text-[#9CA3AF] w-fit animate-fade-in shadow-sm">
                  <div className="cm-typing"><span /><span /><span /></div>
                  <span className="leading-none font-light">Comega is finding answers in your notes...</span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          </div>
        )}

        {/* ── Chat Composer ──────────────────────────────────────────────── */}
        {/* In conversation mode this is a non-sticky flex sibling of the feed,
            pinned at the bottom of the bounded chat column so scrolling the
            messages can never move it. The welcome screen keeps its original
            sticky presentation. CSS-only reveal runs once on mount. */}
        <div
          style={{ "--i": 2 } as React.CSSProperties}
          className={`cm-reveal z-20 mx-auto w-full px-1 ${
            hasMessages && !isLoadingHistory
              ? "tutor-composer-dock max-w-[720px] pt-2 pb-2"
              : "sticky bottom-0 max-w-[680px] pt-1 pb-1"
          }`}
        >
          <div
            ref={composerSurfaceRef}
            onClick={() => { if (composerCollapsed) expandComposer(); }}
            onBlur={() => { /* Keep the expanded composer stable after the first click. */ }}
            className={`tutor-composer-surface relative min-h-[108px] rounded-[26px] bg-[#141416] border border-[#25252a] p-[16px_14px_12px_20px] flex flex-col transition-[border-color,box-shadow,background-color] duration-200 ${
              isFileDragOver ? "tutor-composer-drag" : ""
            } ${composerCollapsed ? "tutor-composer-collapsed" : "tutor-composer-open"}`}
          >
            {composerCollapsed ? (
              <ComposerPill
                modeLabel={isChatOnly ? "Chat only" : activeSubject.title}
                modeColor={
                  isChatOnly
                    ? "#c3c3cb"
                    : resolveSubjectColor(activeSubject.id, activeSubject.title)
                }
                hasSubjects={subjects.length > 0}
                modelLabel={activeModelLabel}
                effortLabel={reasoningLabel}
                onExpand={expandComposer}
              />
            ) : (
            <>
            {sendError && (
              <div role="alert" className="mb-3 flex items-center justify-between gap-3 rounded-[12px] border border-red-400/25 bg-red-500/10 px-3 py-2 text-[13px] text-red-200">
                <span>{sendError}</span>
                {failedSend && (
                  <button
                    type="button"
                    onClick={handleRetryFailedSend}
                    className="shrink-0 rounded-full border border-white/20 px-3 py-1 text-[12px] font-medium text-white transition-colors hover:bg-white/10"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            {/* Attachment Previews */}
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-3">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="relative flex items-center gap-2 max-w-[220px] p-[5px_6px_5px_5px] rounded-[12px] bg-[#1a1a1d] border border-[#25252a] text-[13px] animate-fade-in"
                  >
                    {att.isImage ? (
                      <img
                        src={att.dataUrl}
                        alt={att.name}
                        className="w-7 h-7 rounded-[8px] object-cover shrink-0 bg-[#222227]"
                      />
                    ) : (
                      <span className="w-7 h-7 rounded-[8px] bg-[#222227] grid place-items-center text-[#7d7d86] shrink-0">
                        {getAttachmentIcon(att.mimeType)}
                      </span>
                    )}
                    <span className="truncate text-[#ececef] leading-none">
                      {att.name.length > 18 ? att.name.slice(0, 15) + "…" : att.name}
                    </span>
                    <span className="text-[11px] text-[#7d7d86] shrink-0">{formatBytes(att.size)}</span>
                    <button
                      type="button"
                      onClick={() => removeAttachment(att.id)}
                      className="w-[22px] h-[22px] flex items-center justify-center rounded-full text-[#7d7d86] hover:text-[#ececef] hover:bg-[#2a2a30] transition-colors shrink-0"
                      aria-label={`Remove ${att.name}`}
                    >
                      <X className="w-3 h-3 stroke-[2]" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Hidden file inputs — owned by the single unified composer */}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ACCEPTED_DOC_TYPES}
              onChange={handleFilePick}
              className="hidden"
              aria-hidden="true"
            />
            <input
              ref={photoInputRef}
              type="file"
              multiple
              accept={ACCEPTED_IMAGE_TYPES}
              onChange={handleFilePick}
              className="hidden"
              aria-hidden="true"
            />

            {/* Textarea row */}
            <div className="relative min-w-0 flex items-center pr-1.5">
              {selectedChip && (
                <PromptChip
                  chip={selectedChip}
                  onRemove={() => {
                    setSelectedChip(null);
                    inputRef.current?.focus();
                  }}
                />
              )}
              <div className="relative flex-1 min-w-0 flex items-center">
                <textarea
                  ref={inputRef}
                  rows={1}
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  onKeyDown={handleKeyDown}
                  onPaste={handlePaste}
                  className="tutor-composer-input block w-full resize-none bg-transparent py-0 text-[16px] font-normal text-[#ececef] caret-[#6f82f4] focus:outline-none placeholder:text-transparent leading-[1.5] min-h-[28px] max-h-[200px]"
                  placeholder=" "
                  spellCheck
                  aria-label="Ask Comega AI Tutor"
                />
                <TypewriterPlaceholder active={isInputEmpty && !selectedChip && !hasMessages && attachments.length === 0} />
                {isInputEmpty && (hasMessages || selectedChip) && attachments.length === 0 && (
                  <span
                    className="absolute left-0 top-1/2 -translate-y-1/2 text-[16px] font-normal text-[#7d7d86] pointer-events-none select-none leading-[1.5]"
                    aria-hidden="true"
                  >
                    {selectedChip ? "Type your topic..." : "Ask anything..."}
                  </span>
                )}
              </div>
            </div>

            {/* Bottom bar: + and mode on the left; token badge, combined Model+Effort, mic, send on the right */}
            <div className="tutor-composer-bar flex items-center gap-2 mt-3.5 w-full">
              {/* Attachment (+) */}
              <div className="relative flex items-center shrink-0">
                <button
                  ref={attachBtnRef}
                  type="button"
                  onClick={() => {
                    setAttachMenuOpen((v) => !v);
                    setSubjectMenuOpen(false);
                    setModelMenuOpen(false);
                    setEffortMenuOpen(false);
                  }}
                  disabled={attachments.length >= 5}
                  className={`flex h-9 w-9 items-center justify-center rounded-full bg-[#242428] text-[#d6d6dc] transition-colors duration-150 hover:bg-[#2d2d33] disabled:opacity-40 disabled:cursor-not-allowed ${
                    attachMenuOpen ? "bg-[#2d2d33]" : ""
                  }`}
                  aria-label="Attach file or photo"
                  aria-haspopup="menu"
                  aria-expanded={attachMenuOpen}
                  title={attachments.length >= 5 ? "Max 5 attachments" : "Attach"}
                >
                  <Plus
                    className={`h-[18px] w-[18px] stroke-[1.75] transition-transform duration-200 ${
                      attachMenuOpen ? "rotate-45" : ""
                    }`}
                  />
                </button>

                {attachMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setAttachMenuOpen(false)}
                      aria-hidden="true"
                    />
                    <div
                      role="menu"
                      aria-label="Attach"
                      className="absolute bottom-[calc(100%+10px)] left-0 z-50 min-w-[200px] max-w-[calc(100vw-32px)] rounded-[16px] bg-[#1a1a1d] border border-[#33333a] p-1.5 shadow-[0_18px_50px_rgba(0,0,0,0.75)] animate-fade-in origin-bottom-left"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAttachMenuOpen(false);
                          setCameraOpen(true);
                        }}
                        className="w-full flex items-center gap-2.5 px-2.5 py-[9px] rounded-[10px] text-[14px] font-normal text-[#8d9dff] hover:bg-[#24242a] transition-colors text-left"
                      >
                        <Camera className="w-[17px] h-[17px] shrink-0" strokeWidth={1.75} />
                        <span>Camera</span>
                        <span className="ml-auto text-[10px] font-medium text-[#7d7d86]">NEW</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAttachMenuOpen(false);
                          fileInputRef.current?.click();
                        }}
                        className="w-full flex items-center gap-2.5 px-2.5 py-[9px] rounded-[10px] text-[14px] font-normal text-[#dedee2] hover:bg-[#24242a] transition-colors text-left"
                      >
                        <FileText className="w-[17px] h-[17px] text-[#9a9aa3] shrink-0" strokeWidth={1.75} />
                        <span>Upload files</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAttachMenuOpen(false);
                          photoInputRef.current?.click();
                        }}
                        className="w-full flex items-center gap-2.5 px-2.5 py-[9px] rounded-[10px] text-[14px] font-normal text-[#dedee2] hover:bg-[#24242a] transition-colors text-left"
                      >
                        <ImageIcon className="w-[17px] h-[17px] text-[#9a9aa3] shrink-0" strokeWidth={1.75} />
                        <span>Add photos</span>
                      </button>
                    </div>
                  </>
                )}
              </div>

              {/* Mode picker (Subject context) */}
              {subjects.length > 0 && (
                <ComposerMenuButton
                  label={isChatOnly ? "Chat only" : activeSubject.title}
                  open={subjectMenuOpen}
                  onToggle={() => {
                    setSubjectMenuOpen((open) => !open);
                    setAttachMenuOpen(false);
                    setModelMenuOpen(false);
                    setEffortMenuOpen(false);
                  }}
                  menuLabel="Select subject context"
                  menuWidthClassName="min-w-[220px] max-w-[270px]"
                  hideLabelOnMobile
                  icon={
                    <BookOpen
                      className="h-4 w-4 shrink-0"
                      strokeWidth={1.75}
                      style={{
                        color: isChatOnly
                          ? "#c3c3cb"
                          : resolveSubjectColor(activeSubject.id, activeSubject.title),
                      }}
                    />
                  }
                  title={
                    isChatOnly
                      ? "Chat only: no subject files are read"
                      : subjectDocStatus.unreadable > 0
                        ? `Not readable:\n${subjectDocStatus.unreadableDetails
                            .map((detail) => `${detail.name} — ${detail.reason}`)
                            .join("\n")}`
                        : subjectDocStatus.total > 0
                          ? "These files are analysed on every question"
                          : "Upload files in the Subject Library to give the tutor context"
                  }
                >
                  <ComposerMenuItem
                    label="Chat only"
                    hint="Ask anything"
                    blue
                    icon={<BookOpen className="h-[17px] w-[17px]" strokeWidth={1.75} />}
                    active={isChatOnly}
                    onSelect={() => {
                      setSelectedSubjectId(CHAT_ONLY_SUBJECT_ID);
                      setSubjectMenuOpen(false);
                    }}
                  />
                  <hr className="border-0 border-t border-[#25252a] my-1.5 mx-1" />
                  <ComposerMenuHeading>Subject context</ComposerMenuHeading>
                  {subjects.map((subject) => (
                    <ComposerMenuItem
                      key={subject.id}
                      label={subject.title}
                      icon={<FileText className="h-[17px] w-[17px]" strokeWidth={1.75} />}
                      active={!isChatOnly && subject.id === activeSubject.id}
                      onSelect={() => {
                        setSelectedSubjectId(subject.id);
                        setSubjectMenuOpen(false);
                      }}
                    />
                  ))}
                  <div className="px-2.5 pb-1 pt-2 text-[11px] leading-snug text-[#7d7d86]">
                    Only the selected subject&apos;s files are read. Chat only reads none.
                  </div>
                </ComposerMenuButton>
              )}

              <div className="flex-1" />

              {/* Token badge (purely visual client-side estimate) */}
              {inputValue.length > 0 && (
                <span
                  className="tutor-composer-badge inline-flex h-6 items-center rounded-full bg-[rgba(111,130,244,0.15)] px-[9px] text-[12px] font-medium tabular-nums text-[#8d9dff]"
                  title="Estimated tokens in this message"
                >
                  {Math.ceil(inputValue.length / 4)}
                </span>
              )}

              {/* Combined Model + Effort picker */}
              <ComposerMenuButton
                label={activeModelLabel}
                secondaryLabel={reasoningLabel}
                open={modelMenuOpen}
                align="right"
                onToggle={() => {
                  setModelMenuOpen((open) => !open);
                  setEffortMenuOpen(false);
                  setSubjectMenuOpen(false);
                  setAttachMenuOpen(false);
                }}
                menuLabel="Select model and reasoning effort"
                menuWidthClassName="min-w-[220px]"
              >
                <ComposerMenuHeading>Model</ComposerMenuHeading>
                {MODEL_OPTIONS.map((option) => (
                  <ComposerMenuItem
                    key={option.id}
                    label={option.label}
                    icon={<Sparkles className="h-[17px] w-[17px]" strokeWidth={1.75} />}
                    active={option.id === activeModelId}
                    onSelect={() => {
                      setActiveModelId(option.id);
                    }}
                  />
                ))}
                <hr className="border-0 border-t border-[#25252a] my-1.5 mx-1" />
                <ComposerMenuHeading>Effort</ComposerMenuHeading>
                {REASONING_OPTIONS.map((option) => (
                  <ComposerMenuItem
                    key={option.id}
                    label={option.label}
                    active={option.id === reasoningLevel}
                    onSelect={() => {
                      setReasoningLevel(option.id);
                    }}
                  />
                ))}
              </ComposerMenuButton>

              {/* Voice */}
              <button
                ref={micButtonRef}
                type="button"
                onClick={() => {
                  stopRecording();
                  setVoiceModeOpen(true);
                }}
                className={`relative flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full transition-colors duration-150 ${
                  isRecording
                    ? "text-[#ff5a5f] hover:bg-[#242428]"
                    : isTranscribing
                      ? "animate-pulse bg-[#242428] text-[#ececef]"
                      : "text-[#b9b9c1] hover:bg-[#242428] hover:text-[#ececef]"
                }`}
                title="Open voice mode"
                aria-label="Open voice mode"
              >
                {isRecording && (
                  <span className="absolute inset-0 rounded-full border-2 border-[#ff5a5f]/40 animate-mic-sonar pointer-events-none" />
                )}
                {isTranscribing ? (
                  <Sparkles className="w-3.5 h-3.5 text-[#ececef] animate-spin" />
                ) : (
                  <>
                    <Mic
                      className={`relative z-10 h-[18px] w-[18px] stroke-[1.75] transition-all duration-200 ease-out ${
                        isRecording ? "scale-75 opacity-0" : "scale-100 opacity-100"
                      }`}
                    />
                    <span
                      aria-hidden="true"
                      className={`absolute z-10 flex h-4 w-4 items-center justify-center gap-[2px] transition-all duration-200 ease-out ${
                        isRecording ? "scale-100 opacity-100" : "scale-75 opacity-0"
                      }`}
                    >
                      {[0.55, 1, 0.72, 0.9, 0.58].map((weight, index) => (
                        <span
                          key={index}
                          className="w-[2px] rounded-full bg-[#ff5a5f] transition-[height] duration-100 ease-out"
                          style={{ height: `${3 + audioLevel * 12 * weight}px` }}
                        />
                      ))}
                    </span>
                  </>
                )}
              </button>

              {/* Send / stop */}
              {isTyping ? (
                <button
                  type="button"
                  onClick={handleStopGeneration}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#6f82f4] text-white transition-all duration-150 hover:brightness-110 active:scale-[0.95]"
                  title="Stop generation"
                  aria-label="Stop generation"
                >
                  <Square className="relative z-10 h-3.5 w-3.5 fill-current text-white animate-fade-in" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={!inputValue.trim() && !selectedChip && attachments.length === 0}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all duration-150 ${
                    !inputValue.trim() && !selectedChip && attachments.length === 0
                      ? "bg-white text-black cursor-default"
                      : "bg-[#6f82f4] text-white hover:-translate-y-px active:scale-[0.95]"
                  }`}
                  aria-label="Send"
                >
                  <ArrowUp className="relative z-10 h-[18px] w-[18px] stroke-[1.75] animate-fade-in" />
                </button>
              )}
            </div>

            {/* Live Voice Recording Status */}
            {isRecording && (
              <div className="flex items-center gap-1.5 text-[10px] text-rose-400 font-light select-none pt-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-ping" />
                <span>Listening in Hindi, English, or Hinglish... Speak now</span>
              </div>
            )}
            {isTranscribing && (
              <div className="flex items-center gap-1.5 text-[10px] text-[#D4D4D8] font-light select-none pt-1.5">
                <Sparkles className="w-3 h-3 text-[#D4D4D8] animate-spin" />
                <span>Transcribing speech...</span>
              </div>
            )}
            {voiceError && (
              <div className="text-[10px] text-rose-400 font-light select-none pt-1.5">
                {voiceError}
              </div>
            )}
            </>
            )}
          </div>
        </div>

        {/* Action cards below the composer (welcome state only) */}
        {!isLoadingHistory && !hasMessages && (
          <div style={{ "--i": 3 } as React.CSSProperties} className="cm-reveal z-20 mx-auto w-full max-w-[680px] px-1 mt-1.5">
            <div className="tutor-home-acts grid grid-cols-2 gap-[10px] min-[601px]:grid-cols-4">
              <ActionCard
                icon={<SummaryIcon />}
                title="Summary"
                subtitle="Shorten any article"
                isSelected={selectedCardTitle === "Summary"}
                delayMs={40}
                onClick={() => handleCardClick("Summary")}
              />
              <ActionCard
                icon={<CodeIcon />}
                title="Write code"
                subtitle="Build or fix it"
                isSelected={selectedCardTitle === "Write Code"}
                delayMs={80}
                onClick={() => handleCardClick("Write Code")}
              />
              <ActionCard
                icon={<PdfIcon />}
                title="Generate PDF"
                subtitle="From your notes"
                isSelected={selectedCardTitle === "Generate PDF"}
                delayMs={120}
                onClick={() => handleCardClick("Generate PDF")}
              />
              <ActionCard
                icon={<ResearchIcon />}
                title="Deep research"
                subtitle="With sources"
                isSelected={selectedCardTitle === "Deep Research"}
                delayMs={160}
                onClick={() => handleCardClick("Deep Research")}
              />
            </div>
          </div>
        )}

      </div>
      {hasMessages && showLatest && (
        <button
          type="button"
          onClick={scrollToLatest}
          className="fixed bottom-[150px] left-1/2 z-30 inline-flex min-h-[36px] -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/10 bg-[var(--card-surface)] px-4 py-[4px] text-[13px] font-light text-white shadow-lg transition-colors hover:border-white/25 focus-visible:outline-2 focus-visible:outline-white/60 focus-visible:outline-offset-2 lg:bottom-[104px]"
        >
          <ArrowDown className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
          Latest
        </button>
      )}
      <CodeRunnerPanel />
      </div>

      {/* ── In-app Camera Capture Modal ────────────────────────────────────── */}
      <CameraCaptureModal
        isOpen={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(dataUrl) => void handleCameraCapture(dataUrl)}
      />

      {/* ── Interactive Resource Preview Modal ────────────────────────────── */}
      <ResourcePreviewModal
        resource={previewResource}
        onClose={handleClosePreview}
        onSaveToLibrary={handleSaveResource}
        isSaved={previewResource ? (savedResources[previewResource.id] || isResourceSaved(previewResource.id)) : false}
      />

      {/* ── Save to Library Subject Selection Modal ───────────────────────── */}
      <SaveToLibraryModal
        isOpen={isSaveModalOpen}
        onClose={() => setIsSaveModalOpen(false)}
        resource={saveModalResource}
        subjects={subjects}
        initialSubjectId={isChatOnly ? "" : activeSubject.id}
        onSaved={(savedId) => {
          setSavedResources((prev) => ({ ...prev, [savedId]: true }));
          setSavedMessages((prev) => ({ ...prev, [savedId]: true }));
          if (saveModalResource?.sourceMessageId) {
            setSavedMessages((prev) => ({ ...prev, [saveModalResource.sourceMessageId!]: true }));
          }
        }}
      />

      {voiceModeOpen && (
        <VoiceModeOverlay
          modelLabel={activeModelLabel}
          messages={messages}
          isTyping={isTyping}
          onSend={sendMessage}
          onInterrupt={() => abortControllerRef.current?.abort()}
          onClose={() => {
            setVoiceModeOpen(false);
            window.setTimeout(() => micButtonRef.current?.focus(), 0);
          }}
        />
      )}
    </div>
    </PageTransition>
  );
}

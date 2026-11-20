"use client";

import { useState, useEffect, useLayoutEffect, useMemo, useRef, memo, useCallback, type ReactNode } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  Plus,
  Mic,
  ArrowRight,
  Sparkles,
  X,
  Loader2,
  Square,
  Code2,
  FileText,
  ImageIcon,
  File,
  Folder,
  BookOpen,
  ChevronDown,
  Check,
} from "lucide-react";
import { getStoredSubjects, getStoredDocuments } from "@/lib/subject-store";
import {
  buildSubjectContext,
  getSubjectDocumentStatus,
} from "@/lib/library/subject-context";
import { useSubjectDocuments } from "@/lib/library/use-subject-documents";
import { STARTER_SUBJECT } from "@/lib/starter-data";
import { Message, GeneratedResource, Subject } from "@/types";
import { ChatMessageItem } from "@/components/tutor/chat-message-item";
import { ResourcePreviewModal } from "@/components/tutor/resource-preview-modal";
import { SaveToLibraryModal, SaveTargetResource } from "@/components/tutor/save-to-library-modal";
import { isResourceSaved } from "@/lib/library-service";
import { recordIntelligenceEvent } from "@/lib/intelligence-sharing";
import { isTemporaryDashboardEnabled } from "@/lib/services/temporary-dashboard";
import { useVoiceInput } from "@/lib/voice/use-voice-input";
import { ttsEngine } from "@/lib/voice/tts";
import { useAuth } from "@/components/auth/auth-provider";
import { toast } from "sonner";
import {
  generateChatTitle,
  createConversation,
  fetchConversationMessages,
  saveMessage,
  fetchConversationById,
} from "@/lib/chat";
import { PageTransition } from "@/components/layout/page-transition";
import {
  useTutorChat,
  AttachedFile,
  SuggestionChip,
} from "@/components/tutor/tutor-chat-context";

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
   UI-only for now: the selected model and reasoning level are not sent to
   the API yet. Multi-model routing will consume these values later. */
const MODEL_OPTIONS = [
  { id: "core-v1.0", label: "Core V1.0" },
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
      strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5 text-[#60A5FA]">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="15" y1="13" x2="9" y2="13" />
      <line x1="15" y1="17" x2="9" y2="17" />
    </svg>
  );
});

const CodeIcon = memo(function CodeIcon() {
  return <Code2 className="w-5 h-5 text-[#34D399]" strokeWidth={1.6} />;
});

const PdfIcon = memo(function PdfIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5 text-[#F87171]">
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
      strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5 text-[#FBBF24]">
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
  onClick: () => void;
  isSelected?: boolean;
  delayMs?: number;
}

const ActionCard = memo(function ActionCard({
  icon,
  title,
  onClick,
  isSelected = false,
  delayMs = 0,
}: ActionCardProps) {
  return (
    <button
      onClick={onClick}
      style={{ animationDelay: `${delayMs}ms` }}
      className={`h-[96px] p-4 rounded-[10px] text-left group select-none relative overflow-hidden
        transition-all duration-200 ease-out flex flex-col justify-between animate-card-cascade
        ${
          isSelected
            ? "bg-white/[0.08] border-white/30 -translate-y-[2px] shadow-md shadow-black/40 scale-[0.99]"
            : "bg-white/[0.03] hover:bg-white/[0.065] border border-white/[0.08] hover:border-white/20 hover:-translate-y-[2.5px] hover:shadow-md hover:shadow-black/30 active:translate-y-0 active:scale-[0.985] active:bg-white/[0.08]"
        }`}
    >
      <div className="transition-transform duration-200 ease-out group-hover:translate-x-0.5 group-hover:scale-[1.04]">
        {icon}
      </div>
      <span className="text-[14px] sm:text-[15px] font-medium text-[#E5E7EB] group-hover:text-white transition-colors duration-200 leading-snug">
        {title}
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
      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] text-[11px] font-medium select-none shrink-0 transition-all duration-200 ease-out animate-fade-in shadow-sm"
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
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
  menuLabel: string;
  menuWidthClassName?: string;
  icon?: ReactNode;
  title?: string;
  /** "chatOnly" only recolours the text; the shape stays identical. */
  tone?: "default" | "chatOnly";
}

const ComposerMenuButton = memo(function ComposerMenuButton({
  label,
  open,
  onToggle,
  children,
  menuLabel,
  menuWidthClassName = "min-w-[152px]",
  icon,
  title,
  tone = "default",
}: ComposerMenuButtonProps) {
  return (
    <div className="relative flex items-center">
      <button
        type="button"
        onClick={onToggle}
        aria-haspopup="menu"
        aria-expanded={open}
        title={title}
        className={`inline-flex items-center gap-1 whitespace-nowrap text-[13px] font-normal leading-none transition-colors duration-200 ${
          tone === "chatOnly"
            ? "text-[#579BFF] hover:text-[#8DBBFF]"
            : open
              ? "text-[#E5E5E5]"
              : "text-[#9CA3AF] hover:text-[#E5E5E5]"
        }`}
      >
        {icon ? <span className="shrink-0" aria-hidden="true">{icon}</span> : null}
        <span className="max-w-[132px] truncate">{label}</span>
        <ChevronDown
          className={`h-3 w-3 shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
          strokeWidth={1.8}
          aria-hidden="true"
        />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={onToggle} aria-hidden="true" />
          <div
            role="menu"
            aria-label={menuLabel}
            className={`absolute bottom-[calc(100%+10px)] left-0 z-50 overflow-hidden rounded-[10px] border border-white/[0.1] bg-[#242424] p-1 shadow-xl shadow-black/40 animate-fade-in origin-bottom-left ${menuWidthClassName}`}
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
    <div className="px-2.5 pb-1 pt-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-[#71717A]">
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
}: {
  label: string;
  active: boolean;
  onSelect: () => void;
  /** Same row as every other subject, only the text colour differs. */
  blue?: boolean;
  /** Optional line under the label. */
  hint?: string;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={active}
      onClick={onSelect}
      className={`flex w-full items-center justify-between gap-3 rounded-[7px] px-2.5 py-2 text-left text-[12.5px] font-normal transition-colors hover:bg-white/[0.06] ${
        active ? "bg-[#579BFF]/15" : ""
      } ${blue ? "text-[#579BFF] hover:text-[#8DBBFF]" : "text-[#E5E5E5]"}`}
    >
      <span className="min-w-0">
        <span className="block truncate">{label}</span>
        {hint ? (
          <span className="mt-0.5 block text-[10px] leading-snug text-[#8DBBFF]/80">
            {hint}
          </span>
        ) : null}
      </span>
      {active ? <Check className="h-3 w-3 shrink-0" strokeWidth={2.2} aria-hidden="true" /> : null}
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
  const safeName = userName || "Akshit";

  switch (index) {
    case 0:
      return [
        ["Ready", "to", "solve"],
        ["problems", "🚀,"],
        [`${safeName}?`],
      ];
    case 1:
      return [
        ["Hi", `${safeName},`],
        ["what", "can", "I", "help"],
        ["you", "with?"],
      ];
    case 2:
      return [
        ["What", "brings", "you"],
        ["here", "today?"],
      ];
    case 3:
      return [
        ["Stay", "calm,"],
        ["I'm", "ready", "to"],
        ["help", "you", "🧘"],
      ];
    case 4:
      return [
        ["Welcome", "back,"],
        [`${safeName}`, "😊"],
      ];
    default:
      return [
        ["Hi", `${safeName},`],
        ["what", "can", "I", "help"],
        ["you", "today?"],
      ];
  }
}

interface SplitTextGreetingProps {
  greetingIndex: number;
  userName: string;
}

const SplitTextGreeting = memo(function SplitTextGreeting({
  greetingIndex,
  userName,
}: SplitTextGreetingProps) {
  let wordIndex = 0;
  const lines = getGreetingLines(greetingIndex, userName);

  return (
    <div className="space-y-0 px-1">
      {lines.map((line, lineIdx) => (
        <div key={lineIdx} className="flex flex-wrap gap-x-[0.24em] leading-[1.08]">
          {line.map((word) => {
            const idx = wordIndex++;
            const isFinalLine = lineIdx === lines.length - 1;
            const isEmoji = /\p{Extended_Pictographic}/u.test(word);
            const isHighlightedUser =
              Boolean(userName) &&
              (word === userName ||
                word === `${userName}?` ||
                word === `${userName},` ||
                word.startsWith(userName));

            return (
              <span
                key={idx}
                className="word-reveal"
                style={{ animationDelay: `${idx * 65}ms` }}
              >
                {isEmoji ? (
                  <span className="welcome-emoji">{word}</span>
                ) : isFinalLine ? (
                  <span className="welcome-gradient-animated font-semibold">
                    {word}
                  </span>
                ) : isHighlightedUser ? (
                  <span className="bg-gradient-to-r from-[#D4D4D8] via-[#E4E4E7] to-[#A1A1AA] bg-clip-text text-transparent font-semibold">
                    {word}
                  </span>
                ) : (
                  <span className="text-[#E0E0E0] font-light">
                    {word}
                  </span>
                )}
              </span>
            );
          })}
        </div>
      ))}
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
const PLACEHOLDER_TEXT = "Ask anything...";

const TypewriterPlaceholder = memo(function TypewriterPlaceholder({
  active,
}: {
  active: boolean;
}) {
  const [displayed, setDisplayed] = useState("");

  useEffect(() => {
    if (!active) return;

    let charIndex = 0;
    let isDeleting = false;
    let timer: ReturnType<typeof setTimeout>;

    const step = () => {
      if (!isDeleting) {
        charIndex++;
        setDisplayed(PLACEHOLDER_TEXT.slice(0, charIndex));

        if (charIndex === PLACEHOLDER_TEXT.length) {
          isDeleting = true;
          timer = setTimeout(step, 2200);
          return;
        }
        timer = setTimeout(step, 95);
      } else {
        charIndex--;
        setDisplayed(PLACEHOLDER_TEXT.slice(0, charIndex));

        if (charIndex === 0) {
          isDeleting = false;
          timer = setTimeout(step, 650);
          return;
        }
        timer = setTimeout(step, 45);
      }
    };

    timer = setTimeout(step, 400);

    return () => clearTimeout(timer);
  }, [active]);

  if (!active) return null;

  return (
    <span
      className="absolute left-0 top-0 text-[13px] font-light text-[#6B7280] pointer-events-none select-none flex items-center"
      aria-hidden="true"
    >
      <span>{displayed}</span>
      <span className="inline-block w-[1.5px] h-[13px] bg-[#9CA3AF] ml-[1.5px] opacity-75 animate-pulse" />
    </span>
  );
});

/* ─── Main Page ────────────────────────────────────────────────────────── */
export default function TutorPage() {
  const params = useParams();
  const router = useRouter();
  const { user, session } = useAuth();
  const routeConvId = params?.conversationId as string | undefined;

  // ── Shared in-memory Tutor chat context ──────────────────────────────
  const {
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
    savedMessages,
    setSavedMessages,
    savedResources,
    setSavedResources,
    startNewChat,
    loadConversation,
  } = useTutorChat();

  const [subjects, setSubjects] = useState<Subject[]>(() => getStoredSubjects());
  const [previewResource, setPreviewResource] = useState<GeneratedResource | null>(null);
  const [saveModalResource, setSaveModalResource] = useState<SaveTargetResource | null>(null);
  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(() => Boolean(routeConvId && routeConvId !== activeConvId));
  // Server and first client render must agree; pick the session greeting after mount.
  const [greetingIndex, setGreetingIndex] = useState<number>(0);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setGreetingIndex(getSessionGreetingIndex()));
    return () => cancelAnimationFrame(frame);
  }, []);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [subjectMenuOpen, setSubjectMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [reasoningMenuOpen, setReasoningMenuOpen] = useState(false);
  const [activeModelId, setActiveModelId] = useState<string>(MODEL_OPTIONS[0].id);
  const [reasoningLevel, setReasoningLevel] = useState<ReasoningLevel>("medium");

  const activeModelLabel =
    MODEL_OPTIONS.find((option) => option.id === activeModelId)?.label ?? MODEL_OPTIONS[0].label;
  const reasoningLabel =
    REASONING_OPTIONS.find((option) => option.id === reasoningLevel)?.label ?? "Medium";

  // Sync subjects reactively when modified in Library
  useEffect(() => {
    const handleUpdate = () => {
      setSubjects(getStoredSubjects());
    };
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

  const rawDisplayName =
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email?.split("@")[0] ||
    (typeof window !== "undefined" ? localStorage.getItem("comega_guest_name") : null) ||
    "Akshit";

  const userFirstName = rawDisplayName.trim().split(" ")[0] || "Akshit";

  const chatContainerRef = useRef<HTMLDivElement | null>(null);
  const isUserScrolledUpRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const generationActiveRef = useRef(false);
  const sendInFlightRef = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeConvIdRef = useRef<string | null>(routeConvId || null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const attachBtnRef = useRef<HTMLButtonElement | null>(null);

  const hasMessages = messages.length > 0;
  const showWelcomeGradient = !hasMessages && !isLoadingHistory;
  const isInputEmpty = inputValue === "";
  /** No subject at all: no library files, no subject-scoped knowledge. */
  const isChatOnly = selectedSubjectId === CHAT_ONLY_SUBJECT_ID;
  const activeSubject = isChatOnly
    ? CHAT_ONLY_SUBJECT
    : subjects.find((s) => s.id === selectedSubjectId) || subjects[0] || STARTER_SUBJECT;

  // Files belonging to the selected subject only, refreshed when the Library changes.
  const activeSubjectDocuments = useSubjectDocuments(activeSubject.id);

  const subjectDocStatus = useMemo(
    () => getSubjectDocumentStatus(activeSubjectDocuments),
    [activeSubjectDocuments]
  );

  // Sync the ref with activeConvId inside a layout effect (before paint, no setState)
  useLayoutEffect(() => {
    activeConvIdRef.current = activeConvId;
  });

  // Track if user manually scrolled up so we don't yank their reading position
  const handleScroll = useCallback(() => {
    const container = chatContainerRef.current;
    if (!container) return;
    const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    isUserScrolledUpRef.current = distanceFromBottom > 120;
  }, []);

  // ── Auto-scroll to latest response without interrupting manual reading ────
  useEffect(() => {
    if (messages.length === 0 || isUserScrolledUpRef.current) return;
    const container = chatContainerRef.current;
    if (!container) return;

    if (isTyping) {
      container.scrollTop = container.scrollHeight;
    } else {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isTyping]);

  // ── Load conversation when URL changes ────────────────────────────────
  // We use a callback-based approach so we never call setState at the top of
  // the effect body — all setStates happen inside async callbacks.
  useEffect(() => {
    let isCancelled = false;

    const run = async () => {
      if (routeConvId) {
        // If routeConvId matches what's already active in memory, don't re-fetch
        if (routeConvId === activeConvIdRef.current && messages.length > 0) {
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
        // sync the URL without reloading
        if (activeConvIdRef.current) {
          window.history.replaceState(null, "", `/tutor/${activeConvIdRef.current}`);
        }
        setIsLoadingHistory(false);
      }
    };

    run();
    return () => { isCancelled = true; };
  }, [routeConvId, user?.id, router, loadConversation, messages.length, setSelectedSubjectId]);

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

      setIsTyping(true);
      setLastPrompt(text.trim());

      const assistantMessageId = `msg-assistant-${Date.now()}`;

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

      try {
        // Optimized: only slice last 6 history messages to minimize rate limits
        const history = messages.slice(-6).map((m) => ({
          role: m.role as "user" | "assistant",
          content: m.body,
        }));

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
            history,
            stream: true,
            regenerateAngle,
            attachments: requestAttachments.map(({ name, mimeType, dataUrl }) => ({ name, mimeType, dataUrl })),
            ...(subjectContext ? { subjectContext: subjectContext.payload } : {}),
          }),
        });

        if (!res.ok) {
          const errorData = await res.json().catch(() => null);
          throw new Error(typeof errorData?.error === "string" ? errorData.error : `Server returned status ${res.status}`);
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
            let receivedDone = false;
            let lastFlush = 0;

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

                  if (event.type === "token") {
                    accumulatedText += event.text;
                    const now = performance.now();
                    // Full markdown is reparsed on each flush; around 12fps keeps
                    // token streaming responsive without repeatedly rebuilding the DOM.
                    if (!lastFlush || now - lastFlush > 80) {
                      lastFlush = now;
                      const textSnapshot = accumulatedText;
                      setMessages((prev) =>
                        prev.map((msg) =>
                          msg.id === assistantMessageId
                            ? { ...msg, body: textSnapshot }
                            : msg
                        )
                      );
                    }
                  } else if (event.type === "done") {
                    receivedDone = true;
                    // Instantly switch state so Stop button toggles back to Send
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
                            }
                          : msg
                      )
                    );

                    // Persist assistant message to database
                    void saveMessage({
                      conversationId: targetConvId,
                      userId: user?.id || "",
                      role: "assistant",
                      content: finalBody,
                      resources: event.resources,
                      citations: event.citations,
                    })
                      .then(() => window.dispatchEvent(new CustomEvent("comega:refresh-chats")))
                      .catch((error) => console.warn("Could not persist Tutor message:", error));
                    // The terminal SSE event is authoritative. Do not leave the
                    // composer/actions in a generating state while waiting for EOF.
                    break streamReadLoop;
                  } else if (event.type === "error") {
                    streamError = typeof event.error === "string" ? event.error : "The tutor could not complete this response. Please try again.";
                  }
                } catch {
                  // Ignore partial JSON chunks
                }
              }
              if (streamError) break;
            }
            if (streamError || !receivedDone) {
              const messageText = streamError || "The response ended before completion. Please try again.";
              setMessages((prev) => prev.map((msg) => msg.id === assistantMessageId ? { ...msg, body: messageText, error: true } : msg));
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

            void saveMessage({
              conversationId: targetConvId,
              userId: user?.id || "",
              role: "assistant",
              content: data.message.body,
              resources: data.message.resources,
              citations: data.message.citations,
            })
              .then(() => window.dispatchEvent(new CustomEvent("comega:refresh-chats")))
              .catch((error) => console.warn("Could not persist Tutor message:", error));
          }
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") {
          // Stop leaves a settled message instead of a permanent thinking placeholder.
          setMessages((prev) => prev.map((msg) => msg.id === assistantMessageId
            ? { ...msg, body: "Response stopped.", error: true }
            : msg));
          return;
        }
        console.error("Tutor generation failed:", err);
        // Never replace an API failure with canned subject-specific content.
        setMessages((prev) => prev.map((msg) => msg.id === assistantMessageId
          ? { ...msg, body: "I couldn't generate a response for this message. Please try again.", error: true }
          : msg));
      } finally {
        generationActiveRef.current = false;
        setIsTyping(false);
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    },
    [activeSubject.id, activeSubject.title, isChatOnly, messages, session, user, setIsTyping, setLastPrompt, setMessages]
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

  const sendMessage = useCallback(
    async (text: string) => {
      if (!text.trim() || isTyping || generationActiveRef.current || sendInFlightRef.current) return;
      sendInFlightRef.current = true;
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

        // 1. If no active conversation, create one before sending its messages.
        if (!targetConvId) {
          const title = generateChatTitle(text);
          const newConv = await createConversation(user?.id || "", title, activeSubject.id);
          targetConvId = newConv.id;
          setActiveConvId(targetConvId);
          setConversationTitle(newConv.title);
          window.history.replaceState(null, "", `/tutor/${targetConvId}`);
        }

        const userMsg: Message = {
          id: `msg-${Date.now()}`,
          conversationId: targetConvId,
          role: "user",
          body: text.trim(),
          createdAt: new Date().toISOString(),
          attachments: attachments.length > 0 ? attachments.map((a) => ({ name: a.name, isImage: a.isImage, dataUrl: a.previewDataUrl, mimeType: a.mimeType, size: a.size })) : undefined,
        };
        setMessages((prev) => [...prev, userMsg]);
        if (user?.id || isTemporaryDashboardEnabled) {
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
      user,
    ]
  );

  const handleStartOver = useCallback(() => {
    startNewChat();
    router.push("/tutor");
  }, [startNewChat, router]);

  const handleFilePick = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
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
    // Reset so the same file can be re-selected
    e.target.value = "";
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

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleSubmit();
      } else if (e.key === "Backspace" && inputValue === "" && selectedChip) {
        setSelectedChip(null);
      }
    },
    [handleSubmit, inputValue, selectedChip, setSelectedChip]
  );

  const handleRegenerateLast = useCallback(() => {
    if (!lastPrompt) return;
    const targetConvId = activeConvIdRef.current || "conv-live";
    executeTutorGeneration(lastPrompt, targetConvId, "simpler");
  }, [lastPrompt, executeTutorGeneration]);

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
    <div className="flex-1 flex flex-col justify-between min-h-[calc(100vh-5rem)] relative">
      {/* ── Animated Eclipse Gradient — Three-Color Atmospheric Blend ───── */}
      <div
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        aria-hidden="true"
        style={{
          contain: "strict",
          isolation: "isolate",
          opacity: showWelcomeGradient ? 1 : 0,
          visibility: showWelcomeGradient ? "visible" : "hidden",
          transition: showWelcomeGradient
            ? "opacity 300ms ease-out, visibility 0s linear 0s"
            : "opacity 300ms ease-out, visibility 0s linear 300ms",
        }}
      >
        {/* Primary Tutor surface — violet (blue slot, recolored to purple) */}
        <div
          className="animate-eclipse-glow absolute"
          style={{
            top: "-50px",
            left: "-50px",
            width: "435px",
            height: "405px",
            borderRadius: "50%",
            filter: "blur(60px)",
            transform: "translate3d(0, 0, 0)",
            backfaceVisibility: "hidden",
            background:
              "radial-gradient(circle at 45% 45%, rgba(167,139,250,0.70) 0%, rgba(139,92,246,0.42) 35%, rgba(91,33,182,0.16) 62%, rgba(9,9,13,0) 82%)",
          }}
        />
        {/* Secondary: Green (complementary, offset) */}
        <div
          className="animate-eclipse-glow-green absolute"
          style={{
            top: "-20px",
            left: "60px",
            width: "350px",
            height: "320px",
            borderRadius: "50%",
            filter: "blur(75px)",
            transform: "translate3d(0, 0, 0)",
            backfaceVisibility: "hidden",
            background:
              "radial-gradient(circle at 50% 50%, rgba(85,201,138,0.42) 0%, rgba(52,211,153,0.20) 40%, rgba(9,9,13,0) 75%)",
          }}
        />
        {/* Tertiary: Pink (accent, smaller) */}
        <div
          className="animate-eclipse-glow-pink absolute"
          style={{
            top: "30px",
            left: "-10px",
            width: "300px",
            height: "280px",
            borderRadius: "50%",
            filter: "blur(70px)",
            transform: "translate3d(0, 0, 0)",
            backfaceVisibility: "hidden",
            background:
              "radial-gradient(circle at 40% 55%, rgba(236,72,153,0.40) 0%, rgba(219,39,119,0.18) 40%, rgba(9,9,13,0) 75%)",
          }}
        />
      </div>

      {/* ── Content ─────────────────────────────────────────────────────── */}
      <div className="tutor-readable-width relative z-10 flex-1 flex flex-col justify-between">
        {isLoadingHistory ? (
          <div className="flex-1 flex flex-col items-center justify-center py-20 text-gray-400 gap-3">
            <Loader2 className="w-5 h-5 animate-spin text-[#D4D4D8]" />
            <span className="text-xs">Loading conversation history...</span>
          </div>
        ) : !hasMessages ? (
          /* Welcome Screen */
          <div className="flex-1 flex flex-col justify-between pt-4 sm:pt-6 pb-2 min-h-0">
            {/* Upper-Middle Breathing Space + Dynamic Greeting */}
            <div className="flex-1 flex flex-col justify-center my-auto px-1 py-4 sm:py-6">
              <div
                className="text-[28px] sm:text-[34px] font-light tracking-[-0.03em] text-[#E0E0E0]"
                style={{ lineHeight: 1.15 }}
              >
                <SplitTextGreeting greetingIndex={greetingIndex} userName={userFirstName} />
              </div>
            </div>

            {/* 2×2 Suggestion Cards comfortably below the greeting */}
            <div className="grid grid-cols-2 gap-2.5 mb-3 sm:mb-4">
              <ActionCard
                icon={<SummaryIcon />}
                title="Summary"
                isSelected={selectedCardTitle === "Summary"}
                delayMs={40}
                onClick={() => handleCardClick("Summary")}
              />
              <ActionCard
                icon={<CodeIcon />}
                title="Write Code"
                isSelected={selectedCardTitle === "Write Code"}
                delayMs={80}
                onClick={() => handleCardClick("Write Code")}
              />
              <ActionCard
                icon={<PdfIcon />}
                title="Generate PDF"
                isSelected={selectedCardTitle === "Generate PDF"}
                delayMs={120}
                onClick={() => handleCardClick("Generate PDF")}
              />
              <ActionCard
                icon={<ResearchIcon />}
                title="Deep Research"
                isSelected={selectedCardTitle === "Deep Research"}
                delayMs={160}
                onClick={() => handleCardClick("Deep Research")}
              />
            </div>
          </div>
        ) : (
          /* Active Chat Feed */
          <div className="flex-1 flex flex-col py-3">
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/[0.07]">
              <div className="flex flex-col min-w-0 pr-2">
                <span className="text-[14px] sm:text-[15px] text-white font-medium truncate">
                  {conversationTitle || activeSubject.title}
                </span>
                <span className="text-[12px] text-[#9CA3AF] font-normal truncate">
                  {isChatOnly
                    ? "Chat only · no subject files, ask anything"
                    : activeSubject.id === "general"
                    ? "Studying general academic topics"
                    : subjectDocStatus.total === 0
                      ? `${activeSubject.title} · no files uploaded yet`
                      : subjectDocStatus.readable === 0
                        ? `${activeSubject.title} · files not readable`
                        : `Reading ${subjectDocStatus.readable} file${subjectDocStatus.readable === 1 ? "" : "s"} from ${activeSubject.title}`}
                </span>
              </div>
              <button
                onClick={handleStartOver}
                className="inline-flex items-center gap-1.5 text-[12px] text-[#9CA3AF] hover:text-white px-2.5 py-1 rounded-[10px] bg-white/[0.04] border border-white/[0.07] transition-colors shrink-0"
              >
                <Plus className="w-3 h-3 text-[#D4D4D8]" />
                New Chat
              </button>
            </div>

            <div
              ref={chatContainerRef}
              onScroll={handleScroll}
              className="flex-1 overflow-y-auto space-y-3.5 pr-0.5"
            >
              {messages.map((msg, idx) => (
                <ChatMessageItem
                  key={msg.id}
                  msg={msg}
                  isStreaming={isTyping && idx === messages.length - 1 && msg.role === "assistant"}
                  isSaved={savedMessages[msg.id] || isResourceSaved(`note-${msg.id}`)}
                  savedResources={savedResources}
                  onSaveMessage={handleSaveMessage}
                  onPreviewResource={handlePreviewResource}
                  onSaveResource={handleSaveResource}
                  onRegenerate={
                    idx === messages.length - 1 && msg.role === "assistant"
                      ? handleRegenerateLast
                      : undefined
                  }
                  onRetry={() => executeTutorGeneration(lastPrompt, activeConvIdRef.current || "conv-live")}
                />
              ))}

              {isTyping && messages[messages.length - 1]?.role === "user" && (
                <div className="flex items-center gap-2.5 p-3 rounded-[10px] bg-white/[0.03] border border-white/[0.07] text-[13px] text-[#9CA3AF] w-fit animate-fade-in shadow-sm">
                  <div className="flex items-center gap-1 py-0.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#D4D4D8] animate-typing-dot-1" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#D4D4D8] animate-typing-dot-2" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#D4D4D8] animate-typing-dot-3" />
                  </div>
                  <span className="leading-none font-normal">Comega is finding answers in your notes...</span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          </div>
        )}

        {/* ── Chat Composer ──────────────────────────────────────────────── */}
        <div className="pt-1 pb-1">
          <div
            className="p-3 sm:p-3.5 rounded-[12px] bg-[#1c1c1c]/90 backdrop-blur-md
              border border-white/[0.08] shadow-xl flex flex-col gap-2.5
              focus-within:border-white/25 focus-within:shadow-[0_0_24px_-4px_rgba(87,155,255,0.16)] transition-all duration-300"
          >
            {/* Attachment Previews */}
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="relative flex items-center gap-1.5 pl-2 pr-1 py-1 rounded-[8px] bg-white/[0.06] border border-white/[0.1] max-w-[180px] group animate-fade-in"
                  >
                    {att.isImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={att.dataUrl}
                        alt={att.name}
                        className="w-5 h-5 rounded object-cover shrink-0"
                      />
                    ) : (
                      <span className="text-[#A1A1AA]">{getAttachmentIcon(att.mimeType)}</span>
                    )}
                    <span className="text-[11px] text-[#D4D4D8] truncate leading-none">
                      {att.name.length > 16 ? att.name.slice(0, 13) + "…" : att.name}
                    </span>
                    <span className="text-[10px] text-[#71717A] shrink-0">{formatBytes(att.size)}</span>
                    <button
                      type="button"
                      onClick={() => removeAttachment(att.id)}
                      className="ml-0.5 w-4 h-4 flex items-center justify-center rounded-full text-[#71717A] hover:text-[#E5E5E5] hover:bg-white/10 transition-colors shrink-0"
                      aria-label={`Remove ${att.name}`}
                    >
                      <X className="w-2.5 h-2.5 stroke-[2]" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Subject context selector — the tutor reads only these files */}
            {subjects.length > 0 && (
              <div className="flex items-center justify-between gap-2 pb-0.5">
                <ComposerMenuButton
                  label={activeSubject.title}
                  open={subjectMenuOpen}
                  onToggle={() => {
                    setSubjectMenuOpen((open) => !open);
                    setModelMenuOpen(false);
                    setReasoningMenuOpen(false);
                  }}
                  menuLabel="Select subject context"
                  menuWidthClassName="min-w-[224px] max-w-[280px]"
                  icon={<Folder className="h-3 w-3" strokeWidth={1.8} />}
                  title={
                    isChatOnly
                      ? "Chat only: no subject files are read"
                      : "Choose which subject's files the tutor can read"
                  }
                  tone={isChatOnly ? "chatOnly" : "default"}
                >
                  {/* Chat only is not a real subject: it attaches no files at all. */}
                  <ComposerMenuItem
                    label="Chat only"
                    hint="Ask anything"
                    blue
                    active={isChatOnly}
                    onSelect={() => {
                      setSelectedSubjectId(CHAT_ONLY_SUBJECT_ID);
                      setSubjectMenuOpen(false);
                    }}
                  />
                  <ComposerMenuHeading>Subject context</ComposerMenuHeading>
                  {subjects.map((subject) => (
                    <ComposerMenuItem
                      key={subject.id}
                      label={subject.title}
                      active={!isChatOnly && subject.id === activeSubject.id}
                      onSelect={() => {
                        setSelectedSubjectId(subject.id);
                        setSubjectMenuOpen(false);
                      }}
                    />
                  ))}
                  <div className="px-2.5 pb-1 pt-2 text-[10.5px] leading-snug text-[#71717A]">
                    Only the selected subject&apos;s files are read. Chat only reads
                    none.
                  </div>
                </ComposerMenuButton>

                <span
                  className={`shrink-0 truncate text-[10.5px] font-normal ${
                    isChatOnly
                      ? "text-[#579BFF]"
                      : subjectDocStatus.unreadable > 0
                        ? "text-[#E8C65A]"
                        : "text-[#71717A]"
                  }`}
                  title={
                    isChatOnly
                      ? "No subject is selected, so no library files are sent"
                      : subjectDocStatus.unreadable > 0
                        ? `Not readable:\n${subjectDocStatus.unreadableDetails
                            .map((detail) => `${detail.name} — ${detail.reason}`)
                            .join("\n")}`
                        : subjectDocStatus.total > 0
                          ? "These files are analysed on every question"
                          : "Upload files in the Subject Library to give the tutor context"
                  }
                >
                  {isChatOnly
                    ? "No subject attached"
                    : subjectDocStatus.total === 0
                      ? "No files in this subject"
                      : subjectDocStatus.readable === 0
                        ? `${subjectDocStatus.total} file${subjectDocStatus.total === 1 ? "" : "s"} can't be read`
                        : subjectDocStatus.unreadable === 0
                          ? `${subjectDocStatus.readable} file${subjectDocStatus.readable === 1 ? "" : "s"} in context`
                          : `${subjectDocStatus.readable} in context · ${subjectDocStatus.unreadable} unreadable`}
                </span>
              </div>
            )}

            {/* Input row with colored prompt chip and typing area */}
            <div className="relative flex items-center flex-wrap gap-2 w-full min-h-10">
              {selectedChip && (
                <PromptChip
                  chip={selectedChip}
                  onRemove={() => {
                    setSelectedChip(null);
                    inputRef.current?.focus();
                  }}
                />
              )}

              <div className="relative flex-1 min-w-[120px] flex items-center">
                <input
                  ref={inputRef}
                  type="text"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  onKeyDown={handleKeyDown}
                  className="tutor-composer-input w-full bg-transparent text-[15px] sm:text-[16px] font-normal text-[#F3F4F6] focus:outline-none placeholder:text-transparent leading-normal"
                  placeholder=" "
                  aria-label="Ask Comega AI Tutor"
                />

                <TypewriterPlaceholder active={isInputEmpty && !selectedChip && !hasMessages && attachments.length === 0} />

                {isInputEmpty && (hasMessages || selectedChip) && attachments.length === 0 && (
                  <span
                    className="absolute left-0 top-0 text-[15px] font-normal text-[#6B7280] pointer-events-none select-none"
                    aria-hidden="true"
                  >
                    {selectedChip ? "Type your topic..." : "Ask anything..."}
                  </span>
                )}
              </div>
            </div>

            {/* Live Voice Recording Status */}
            {isRecording && (
              <div className="flex items-center gap-1.5 text-[10px] text-rose-400 font-light select-none pb-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-ping" />
                <span>Listening in Hindi, English, or Hinglish... Speak now</span>
              </div>
            )}
            {isTranscribing && (
              <div className="flex items-center gap-1.5 text-[10px] text-[#D4D4D8] font-light select-none pb-0.5">
                <Sparkles className="w-3 h-3 text-[#D4D4D8] animate-spin" />
                <span>Transcribing speech...</span>
              </div>
            )}
            {voiceError && (
              <div className="text-[10px] text-rose-400 font-light select-none pb-0.5">
                {voiceError}
              </div>
            )}

            {/* Controls row */}
            <div className="flex items-center justify-between">
              {/* Hidden file inputs */}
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

              {/* Plus button with popup menu */}
              <div className="relative flex items-center gap-2">
                <button
                  ref={attachBtnRef}
                  type="button"
                  onClick={() => setAttachMenuOpen((v) => !v)}
                  disabled={attachments.length >= 5}
                  className={`w-10 h-10 flex items-center justify-center rounded-full transition-all duration-200 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed ${
                    attachMenuOpen
                      ? "text-white rotate-45"
                      : "text-[#9CA3AF] hover:text-white"
                  }`}
                  aria-label="Attach file or photo"
                  aria-expanded={attachMenuOpen}
                  title={attachments.length >= 5 ? "Max 5 attachments" : "Attach"}
                >
                  <Plus className="relative z-10 w-4 h-4 stroke-[1.8] transition-transform duration-200" />
                </button>

                {/* Model + reasoning controls — plain text, no pill */}
                <ComposerMenuButton
                  label={activeModelLabel}
                  open={modelMenuOpen}
                  onToggle={() => {
                    setModelMenuOpen((open) => !open);
                    setReasoningMenuOpen(false);
                  }}
                  menuLabel="Select model"
                >
                  <ComposerMenuHeading>Model</ComposerMenuHeading>
                  {MODEL_OPTIONS.map((option) => (
                    <ComposerMenuItem
                      key={option.id}
                      label={option.label}
                      active={option.id === activeModelId}
                      onSelect={() => {
                        setActiveModelId(option.id);
                        setModelMenuOpen(false);
                      }}
                    />
                  ))}
                  <div className="px-2.5 pb-1 pt-2 text-[10.5px] leading-snug text-[#71717A]">
                    More models coming soon
                  </div>
                </ComposerMenuButton>

                <ComposerMenuButton
                  label={reasoningLabel}
                  open={reasoningMenuOpen}
                  onToggle={() => {
                    setReasoningMenuOpen((open) => !open);
                    setModelMenuOpen(false);
                  }}
                  menuLabel="Select reasoning effort"
                  menuWidthClassName="min-w-[136px]"
                >
                  <ComposerMenuHeading>Reasoning</ComposerMenuHeading>
                  {REASONING_OPTIONS.map((option) => (
                    <ComposerMenuItem
                      key={option.id}
                      label={option.label}
                      active={option.id === reasoningLevel}
                      onSelect={() => {
                        setReasoningLevel(option.id);
                        setReasoningMenuOpen(false);
                      }}
                    />
                  ))}
                </ComposerMenuButton>

                {/* Popup — opens upward, closes on outside click */}
                {attachMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setAttachMenuOpen(false)}
                      aria-hidden="true"
                    />
                    <div className="absolute bottom-[calc(100%+8px)] left-0 z-50 w-[160px] rounded-[10px] bg-[#242424] border border-white/[0.1] shadow-xl shadow-black/40 overflow-hidden animate-fade-in origin-bottom-left">
                      <button
                        type="button"
                        onClick={() => {
                          setAttachMenuOpen(false);
                          fileInputRef.current?.click();
                        }}
                        className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-[13px] font-normal text-[#E5E5E5] hover:bg-white/[0.06] transition-colors text-left"
                      >
                        <FileText className="w-3.5 h-3.5 text-[#A1A1AA] shrink-0" />
                        Upload files
                      </button>
                      <div className="h-px bg-white/[0.06] mx-3" />
                      <button
                        type="button"
                        onClick={() => {
                          setAttachMenuOpen(false);
                          photoInputRef.current?.click();
                        }}
                        className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-[13px] font-normal text-[#E5E5E5] hover:bg-white/[0.06] transition-colors text-left"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-[#A1A1AA] shrink-0" />
                        Add photos
                      </button>
                    </div>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={toggleRecording}
                  className={`relative w-11 h-11 rounded-full flex items-center justify-center transition-all duration-200 active:scale-[0.94] hover:scale-[1.04] before:content-[''] before:absolute before:w-7 before:h-7 before:rounded-full before:transition-colors ${
                    isRecording
                      ? "text-[#D4D4D8] before:bg-white/[0.08] before:border before:border-white/[0.16]"
                      : isTranscribing
                      ? "text-[#D4D4D8] before:bg-zinc-500/20 before:border before:border-zinc-400/30 animate-pulse"
                      : "text-[#9CA3AF] hover:text-white before:bg-transparent hover:before:bg-white/[0.04]"
                  }`}
                  title={
                    isRecording
                      ? "Listening... Click to stop"
                      : isTranscribing
                      ? "Transcribing your speech..."
                      : "Voice input (Hindi, English, Hinglish)"
                  }
                  aria-label={
                    isRecording
                      ? "Stop voice recording"
                      : "Start voice recording in Hindi, English, Hinglish"
                  }
                >
                  {isRecording && (
                    <span className="absolute inset-0 rounded-full border-2 border-rose-500/40 animate-mic-sonar pointer-events-none" />
                  )}
                  {isTranscribing ? (
                    <Sparkles className="w-3.5 h-3.5 text-[#D4D4D8] animate-spin" />
                  ) : (
                    <>
                      <Mic
                        className={`absolute z-10 w-3.5 h-3.5 stroke-[1.8] transition-all duration-200 ease-out ${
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
                            className="w-[2px] rounded-full bg-[#D4D4D8] transition-[height] duration-100 ease-out"
                            style={{ height: `${3 + audioLevel * 12 * weight}px` }}
                          />
                        ))}
                      </span>
                    </>
                  )}
                </button>

                {/* Smooth Stop/Generate Button Transition */}
                {isTyping ? (
                  <button
                    type="button"
                    onClick={handleStopGeneration}
                    className="relative w-11 h-11 rounded-full text-white flex items-center justify-center
                      transition-all duration-200 active:scale-[0.93] hover:scale-[1.04] shadow-sm before:content-[''] before:absolute before:w-7 before:h-7 before:rounded-full before:bg-white/[0.12] hover:before:bg-white/[0.22] before:border before:border-white/20"
                    title="Stop generation"
                    aria-label="Stop generation"
                  >
                    <Square className="relative z-10 w-2.5 h-2.5 fill-current text-white animate-fade-in" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={!inputValue.trim() && !selectedChip && attachments.length === 0}
                    className="relative w-11 h-11 rounded-full text-[#121212] flex items-center justify-center
                      shadow-md shadow-black/30 transition-all duration-200 active:scale-[0.93] hover:scale-[1.04] disabled:opacity-40 disabled:hover:scale-100 before:content-[''] before:absolute before:w-7 before:h-7 before:rounded-full before:bg-[#D4D4D8] hover:before:bg-white"
                    aria-label="Send"
                  >
                    <ArrowRight className="relative z-10 w-3.5 h-3.5 stroke-[2.2] animate-fade-in" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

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
    </div>
    </PageTransition>
  );
}

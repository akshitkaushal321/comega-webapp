"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import {
  FolderOpen,
  Plus,
  FileText,
  FileCode,
  Clock,
  ArrowRight,
  Trash2,
  Search,
  BotMessageSquare,
  Eye,
  Download,
  Copy,
  Check,
} from "lucide-react";
import { Subject, StudyDocument, StudyOutput } from "@/types";
import { AddSubjectModal } from "@/components/library/add-subject-modal";
import { ImportCuimsModal } from "@/components/library/import-cuims-modal";
import { DocumentPreviewModal } from "@/components/library/document-preview-modal";
import { NotePreviewModal } from "@/components/library/note-preview-modal";
import { DeleteConfirmModal } from "@/components/library/delete-confirm-modal";
import { toast } from "sonner";
import {
  getStoredSubjects,
  getStoredDocuments,
  saveNewSubject,
  formatFileSize,
  deleteDocumentFromStore,
  deleteSubject as deleteSubjectFromStore,
} from "@/lib/subject-store";
import { getStoredOutputs, deleteStoredOutput } from "@/lib/starter-data";
import { deleteSubjectResources } from "@/lib/library-service";
import { PageTransition } from "@/components/layout/page-transition";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useAuth } from "@/components/auth/auth-provider";
import { publishLibraryEvent } from "@/lib/cpie/library-events-client";
import { isTemporaryDashboardEnabled } from "@/lib/services/temporary-dashboard";

function getFileIcon(filename: string) {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".pdf")) {
    return <FileText className="w-4 h-4 text-[#E05252]" />;
  }
  if (lower.endsWith(".docx") || lower.endsWith(".doc")) {
    return <FileText className="w-4 h-4 text-[#579BFF]" />;
  }
  if (lower.endsWith(".pptx") || lower.endsWith(".ppt")) {
    return <FileText className="w-4 h-4 text-[#D97757]" />;
  }
  if (lower.endsWith(".txt") || lower.endsWith(".md")) {
    return <FileCode className="w-4 h-4 text-[#55C98A]" />;
  }
  return <FileText className="w-4 h-4 text-[#579BFF]" />;
}

function getOutputBadge(type: string) {
  switch (type.toLowerCase()) {
    case "summary":
      return "bg-[#579BFF]/10 text-[#579BFF] border-[#579BFF]/20";
    case "note":
      return "bg-[#E8C65A]/10 text-[#E8C65A] border-[#E8C65A]/20";
    case "quiz":
    case "flashcard":
      return "bg-[#55C98A]/10 text-[#55C98A] border-[#55C98A]/20";
    default:
      return "bg-[#A78BFA]/10 text-[#A78BFA] border-[#A78BFA]/20";
  }
}

export default function LibraryPage() {
  const { user } = useAuth();
  // Start empty so the server render and the first client render match; stored
  // data is read immediately after hydration.
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [documents, setDocuments] = useState<StudyDocument[]>([]);
  const [outputs, setOutputs] = useState<StudyOutput[]>([]);
  const [activeTab, setActiveTab] = useState<"all" | "materials" | "outputs">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<StudyDocument | null>(null);
  const [selectedNote, setSelectedNote] = useState<StudyOutput | null>(null);

  // Delete modal state
  const [itemToDelete, setItemToDelete] = useState<{
    type: "document" | "note" | "subject";
    item: StudyDocument | StudyOutput | Subject;
  } | null>(null);
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);

  // Micro-action feedback state (download, copy)
  const [actionFeedback, setActionFeedback] = useState<Record<string, "downloaded" | "copied">>({});

  // Sync state reactively whenever study materials, subjects, or notes update (batched via rAF)
  useEffect(() => {
    let frameId: number | null = null;
    const handleSync = () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(() => {
        setSubjects(getStoredSubjects());
        setDocuments(getStoredDocuments());
        setOutputs(getStoredOutputs());
        frameId = null;
      });
    };
    window.addEventListener("comega_subjects_updated", handleSync);
    window.addEventListener("comega_documents_updated", handleSync);
    window.addEventListener("comega_outputs_updated", handleSync);
    window.addEventListener("comega_data_initialized", handleSync);
    // Hydration-safe first read: runs after mount, never during render.
    handleSync();
    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
      window.removeEventListener("comega_subjects_updated", handleSync);
      window.removeEventListener("comega_documents_updated", handleSync);
      window.removeEventListener("comega_outputs_updated", handleSync);
      window.removeEventListener("comega_data_initialized", handleSync);
    };
  }, []);

  const handleSubjectCreated = useCallback(
    (newSubject: Subject, newDocs: StudyDocument[]) => {
      saveNewSubject(newSubject, newDocs);
      if (user?.id || isTemporaryDashboardEnabled) {
        // Single server-routed emission per action (previously the same
        // upload was emitted twice under two idempotency keys, producing
        // duplicate dashboard activities).
        void publishLibraryEvent({ userId: user?.id, type: "subject_created", subjectId: newSubject.id, resourceId: newSubject.id, idempotencyKey: `subject:${newSubject.id}`, metadata: { title: newSubject.title, subjectTitle: newSubject.title, code: newSubject.code ?? null } });
        for (const doc of newDocs) {
          void publishLibraryEvent({ userId: user?.id, type: "file_uploaded", subjectId: newSubject.id, resourceId: doc.id, idempotencyKey: `library-file:${doc.id}`, metadata: { filename: doc.filename, subjectTitle: newSubject.title, mimeType: doc.mimeType, fileSize: doc.fileSize } });
        }
      }
      setSubjects((prev) => [newSubject, ...prev]);
      if (newDocs.length > 0) {
        setDocuments((prev) => [...newDocs, ...prev]);
        if (!user?.id && newDocs.some((doc) => doc.mimeType === "application/pdf" || /\.pdf$/i.test(doc.filename))) {
          toast.info("Kept for this session only — sign in to save files permanently.");
        }
      }
    },
    [user]
  );

  const handleImported = useCallback(() => {
    setSubjects(getStoredSubjects());
    setDocuments(getStoredDocuments());
    setOutputs(getStoredOutputs());
  }, []);

  const filteredDocs = useMemo(() => {
    if (!searchQuery.trim()) return documents;
    const q = searchQuery.toLowerCase();
    return documents.filter((d) => d.filename.toLowerCase().includes(q));
  }, [documents, searchQuery]);

  const filteredOutputs = useMemo(() => {
    if (!searchQuery.trim()) return outputs;
    const q = searchQuery.toLowerCase();
    return outputs.filter(
      (o) => o.title.toLowerCase().includes(q) || o.content.toLowerCase().includes(q)
    );
  }, [outputs, searchQuery]);

  const previewSubject = useMemo(() => {
    if (!previewDoc) return undefined;
    return subjects.find((s) => s.id === previewDoc.subjectId);
  }, [previewDoc, subjects]);

  const documentsBySubject = useMemo(() => {
    const grouped = new Map<string, StudyDocument[]>();
    for (const doc of documents) {
      const group = grouped.get(doc.subjectId);
      if (group) group.push(doc);
      else grouped.set(doc.subjectId, [doc]);
    }
    return grouped;
  }, [documents]);

  const subjectsById = useMemo(
    () => new Map(subjects.map((subject) => [subject.id, subject])),
    [subjects]
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!itemToDelete) return;
    const { type, item } = itemToDelete;
    const targetId = item.id;
    setDeletingItemId(targetId);

    if (type === "subject") {
      if (targetId === "general") {
        toast.error("The default study space cannot be deleted.");
        setDeletingItemId(null);
        return;
      }

      const result = await deleteSubjectResources({ subjectId: targetId, userId: user?.id });
      if (!result.success) {
        toast.error(result.error || "Could not delete this subject.");
        setDeletingItemId(null);
        throw new Error(result.error || "Could not delete this subject.");
      }

      deleteSubjectFromStore(targetId);
      setSubjects(getStoredSubjects());
      setDocuments(getStoredDocuments());
      setOutputs(getStoredOutputs());
      setDeletingItemId(null);
      toast.success("Subject and its files and notes deleted.");
      return;
    }

    const documentSubjectId = type === "document" ? (item as StudyDocument).subjectId : null;
    await new Promise<void>((resolve) => setTimeout(() => {
      if (type === "document") {
        deleteDocumentFromStore(targetId);
        setDocuments((prev) => prev.filter((d) => d.id !== targetId));
        setSubjects((prev) =>
          prev.map((s) =>
            s.id === documentSubjectId
              ? { ...s, documentCount: Math.max(0, (s.documentCount || 1) - 1) }
              : s
          )
        );
      } else {
        deleteStoredOutput(targetId);
        setOutputs((prev) => prev.filter((o) => o.id !== targetId));
      }
      setDeletingItemId(null);
      setItemToDelete(null);
      resolve();
    }, 280));
  }, [itemToDelete, user?.id]);

  const handleDownloadDoc = (doc: StudyDocument, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      if (doc.fileUrl) {
        window.open(doc.fileUrl, "_blank");
        setActionFeedback((prev) => ({ ...prev, [doc.id]: "downloaded" }));
        setTimeout(() => {
          setActionFeedback((prev) => {
            const next = { ...prev };
            delete next[doc.id];
            return next;
          });
        }, 1800);
        return;
      }

      const isPdf =
        doc.filename.toLowerCase().endsWith(".pdf") || doc.mimeType === "application/pdf";
      const text = doc.content;
      if (isPdf && !text) return;
      const blob = new Blob([text || ""], {
        type: isPdf ? "text/plain;charset=utf-8" : `${doc.mimeType || "text/markdown"};charset=utf-8`,
      });

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = isPdf ? doc.filename.replace(/\.pdf$/i, ".txt") : doc.filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setActionFeedback((prev) => ({ ...prev, [doc.id]: "downloaded" }));
      setTimeout(() => {
        setActionFeedback((prev) => {
          const next = { ...prev };
          delete next[doc.id];
          return next;
        });
      }, 1800);
    } catch (err) {
      console.error(err);
    }
  };

  const handleCopyDocName = (doc: StudyDocument, e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(doc.filename);
    setActionFeedback((prev) => ({ ...prev, [doc.id]: "copied" }));
    setTimeout(() => {
      setActionFeedback((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
    }, 1800);
  };

  const handleCopyNoteContent = (note: StudyOutput, e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(`${note.title}\n\n${note.content}`);
    setActionFeedback((prev) => ({ ...prev, [note.id]: "copied" }));
    setTimeout(() => {
      setActionFeedback((prev) => {
        const next = { ...prev };
        delete next[note.id];
        return next;
      });
    }, 1800);
  };

  return (
    <PageTransition>
      <div className="app-page workspace-jet-page font-sans flex flex-col gap-6">
        {/* ── 1. Clean Header ── */}
        <div style={{ "--i": 0 } as React.CSSProperties} className="app-page-header cm-reveal">
          <div>
            <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.02em] text-[#E5E5E5]">
              Library
            </h1>
            <p className="text-[13px] text-[#A1A1AA] mt-1">
              Bring your study materials and notes together by subject.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
            <div className="relative flex-1 min-w-[160px] sm:flex-none">
              <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search library..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="app-focusable h-11 w-full pl-8 pr-3 rounded-[10px] bg-[#141414] border border-white/[0.08] text-[13px] text-[#E5E5E5] placeholder:text-[#71717A] focus:border-white/[0.2] transition-colors duration-200 sm:w-[300px]"
              />
            </div>

            <button
              onClick={() => setIsAddModalOpen(true)}
              className="inline-flex h-11 shrink-0 items-center gap-1.5 px-4 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[#121212] text-[13px] sm:text-[14px] font-medium shadow-sm transition-all duration-200 active:scale-95 cm-glow cm-sheen"
            >
              <Plus className="w-3.5 h-3.5 text-[#121212]" />
              Add Subject
            </button>

            <button
              onClick={() => setIsImportModalOpen(true)}
              title="Import Subjects from CUIMS"
              className="inline-flex h-11 shrink-0 items-center gap-1.5 px-4 rounded-[10px] bg-white/[0.04] border border-white/[0.12] hover:bg-white/[0.08] hover:border-white/[0.2] text-[#E5E5E5] text-[13px] sm:text-[14px] font-medium transition-all duration-200 active:scale-95 cm-sheen"
            >
              <img
                src="/cuims-logo.png"
                alt=""
                aria-hidden="true"
                className="w-4 h-4 rounded-[4px] object-contain"
              />
              Import from CUIMS
            </button>
          </div>
        </div>

        {/* ── Tabs ── */}
        <SegmentedControl
          value={activeTab}
          onChange={(value) => setActiveTab(value)}
          ariaLabel="Library content filter"
          className="w-full max-w-[480px]"
          options={[
            { value: "all", label: "All" },
            { value: "materials", label: `Files (${documents.length})` },
            { value: "outputs", label: `Notes (${outputs.length})` },
          ]}
        />

        {/* ── 2. Subjects Empty State or Grid ── */}
        <div style={{ "--i": 1 } as React.CSSProperties} className="space-y-3 cm-reveal">
          {subjects.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center animate-fade-in">
              <FolderOpen className="w-10 h-10 text-[#71717A] mb-3 opacity-75 cm-float" />
              <h2 className="text-[18px] sm:text-[20px] font-semibold text-[#E5E5E5] mb-2">
                No subjects yet
              </h2>
              <p className="text-[13px] text-[#A1A1AA] max-w-[400px] mx-auto mb-6 font-normal leading-relaxed">
                Create your first subject to start organizing your files, study notes, and quizzes.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  onClick={() => setIsAddModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[#121212] text-[13px] sm:text-[14px] font-medium shadow-sm transition-all duration-200 active:scale-95 cm-glow cm-sheen"
                >
                  <Plus className="w-3.5 h-3.5 text-[#121212]" />
                  Add Subject
                </button>
                <button
                  onClick={() => setIsImportModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] bg-white/[0.04] border border-white/[0.12] hover:bg-white/[0.08] hover:border-white/[0.2] text-[#E5E5E5] text-[13px] sm:text-[14px] font-medium transition-all duration-200 active:scale-95"
                >
                  <img
                    src="/cuims-logo.png"
                    alt=""
                    aria-hidden="true"
                    className="w-4 h-4 rounded-[4px] object-contain"
                  />
                  Import from CUIMS
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4 ui-content-grid">
                {subjects.map((sub) => {
                const subDocs = documentsBySubject.get(sub.id) ?? [];
                const totalDocs = Math.max(subDocs.length, sub.documentCount || 0);

                return (
                  <div
                    key={sub.id}
                    className="p-4 sm:p-5 rounded-[var(--radius-card-outer)] bg-[var(--card-surface)] border border-white/[0.08] hover:border-white/[0.2] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group relative flex flex-col justify-between hover:bg-[var(--card-bg)] shadow-sm cm-card cm-spot ui-card"
                  >
                    <Link
                      href={`/library/${sub.id}`}
                      aria-label={`Open ${sub.title}`}
                      className="absolute inset-0 z-0 rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#579BFF]"
                    />
                    <div className="relative z-10 pointer-events-none">
                      <div className="flex items-center justify-between mb-2.5">
                        <FolderOpen
                          className="w-5 h-5 stroke-[1.3] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-110"
                          style={{ color: sub.color || "#579BFF" }}
                        />

                        <div className="flex items-center gap-1.5">
                          {sub.semester && (
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-[6px] bg-[#579BFF]/10 border border-[#579BFF]/20 text-[#8FBEFF]">
                              Sem {sub.semester}
                            </span>
                          )}
                          {sub.code && (
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-[6px] bg-white/[0.03] border border-white/[0.08] text-[#A1A1AA] transition-colors duration-200 group-hover:border-white/[0.14]">
                              {sub.code}
                            </span>
                          )}
                        </div>
                      </div>

                      <h3 className="text-[14px] sm:text-[15px] font-medium text-[#E5E5E5] group-hover:text-white transition-colors duration-200 truncate">
                        {sub.title}
                      </h3>
                      {sub.description && (
                        <p className="text-[12px] text-[#A1A1AA] mt-1 line-clamp-1 font-normal leading-relaxed">
                          {sub.description}
                        </p>
                      )}
                    </div>

                    <div className="relative z-10 flex items-center justify-between text-[12px] text-[#A1A1AA] mt-3.5 pt-2.5 border-t border-white/[0.06]">
                      <span>
                        {totalDocs} {totalDocs === 1 ? "file" : "files"}
                        {sub.syllabus?.units?.length
                          ? ` · ${sub.syllabus.units.length} unit${sub.syllabus.units.length === 1 ? "" : "s"}`
                          : ""}
                      </span>
                      <div className="flex items-center gap-2">
                        <ArrowRight className="w-3.5 h-3.5 text-[#71717A] group-hover:text-white group-hover:translate-x-1 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]" />
                        {sub.id !== "general" && (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              setItemToDelete({ type: "subject", item: sub });
                            }}
                            disabled={deletingItemId === sub.id}
                            aria-label={`Delete ${sub.title} subject`}
                            title="Delete subject"
                            className="pointer-events-auto p-1 rounded text-[#71717A] hover:text-[#E05252] hover:bg-[#E05252]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05252] transition-colors disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            <button
              type="button"
              onClick={() => setIsAddModalOpen(true)}
              className="flex h-[120px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-white/[0.12] text-[#A1A1AA] transition-colors hover:border-white/[0.24] hover:text-[#E5E5E5] cm-card cm-spot cm-glow cm-sheen"
            >
              <Plus className="w-4 h-4" />
              <span className="text-[13px] font-medium">Add Subject</span>
            </button>
          </div>
            </>
          )}
        </div>

        {/* ── 4. Content Lists with Smooth Transitions ── */}
        {subjects.length > 0 && (
        <div style={{ "--i": 2 } as React.CSSProperties} className={`grid gap-6 items-start cm-reveal ui-content-grid ${activeTab === "all" ? "grid-cols-1 lg:grid-cols-[3fr_2fr]" : "grid-cols-1"}`}>
          {/* Source Materials */}
          {(activeTab === "all" || activeTab === "materials") && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="app-section-label text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">
                  Files ({filteredDocs.length})
                </h3>
              </div>

              {filteredDocs.length === 0 ? (
                <div className="app-empty-state bg-[var(--card-surface)] border border-dashed border-white/[0.08] space-y-2 animate-fade-in cm-card ui-card">
                  <FileText className="w-6 h-6 text-[#71717A] mx-auto cm-float" />
                  <p className="text-[14px] font-medium text-[#E5E5E5]">
                    {searchQuery.trim() ? "No files match your search" : "No files yet"}
                  </p>
                  <p className="text-[12px] text-[#A1A1AA] max-w-sm mx-auto font-normal">
                    {searchQuery.trim()
                      ? "Try a different search term or clear the search."
                      : "Upload study materials inside a subject to see your files here."}
                  </p>
                </div>
              ) : (
                <div className="rounded-[var(--radius-card-outer)] bg-[var(--card-surface)] border border-white/[0.08] divide-y divide-white/[0.06] overflow-hidden shadow-sm cm-card ui-card">
                  {filteredDocs.map((doc, idx) => {
                    const isFailed = doc.status === "failed";
                    const isReady = doc.status === "ready" && !isFailed;
                    const sub = subjectsById.get(doc.subjectId);
                    const isBeingDeleted = deletingItemId === doc.id;
                    const feedback = actionFeedback[doc.id];

                    return (
                      <div
                        key={doc.id}
                        onClick={() => setPreviewDoc(doc)}
                        style={{ animationDelay: `${Math.min(idx * 35, 200)}ms` }}
                        className={`grid grid-cols-[minmax(0,1fr)] gap-y-2.5 px-3.5 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-x-4 sm:gap-y-0 sm:px-4.5 sm:py-3.5 hover:bg-white/[0.02] transition-colors cursor-pointer group ${
                          isBeingDeleted ? "animate-row-delete" : "animate-filter-item"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-white/[0.08] bg-white/[0.04] transition-transform duration-200 group-hover:scale-105">
                            {getFileIcon(doc.filename)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div
                              title={doc.filename}
                              className="truncate text-[13px] font-medium leading-5 text-[#E5E5E5] transition-colors group-hover:text-white sm:text-[14px]"
                            >
                              {doc.filename}
                            </div>
                            <div className="mt-0.5 flex min-w-0 items-center gap-2 text-[11px] font-normal leading-4 text-[#A1A1AA] sm:text-[12px]">
                              <span className="shrink-0">{formatFileSize(doc.fileSize)}</span>
                              {doc.pageCount && (
                                <span className="shrink-0">{doc.pageCount} pages</span>
                              )}
                              {sub && (
                                <span className="min-w-0 truncate">{sub.title}</span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex min-w-0 items-center justify-between gap-2 sm:justify-end sm:gap-3">
                          <div className="shrink-0">
                            {isFailed ? (
                              <span
                                title={doc.error ? `Not readable by the tutor: ${doc.error}` : "Not readable by the tutor"}
                                className="inline-flex items-center gap-1 whitespace-nowrap rounded-[6px] border border-[#E8C65A]/25 bg-[#E8C65A]/10 px-2 py-0.5 text-[10px] font-medium text-[#E8C65A] sm:text-[11px]"
                              >
                                Not indexed
                              </span>
                            ) : isReady ? (
                              <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-[6px] border border-[#55C98A]/20 bg-[#55C98A]/10 px-2 py-0.5 text-[10px] font-medium text-[#55C98A] animate-badge-entrance sm:text-[11px] cm-pop">
                                <span className="h-1.5 w-1.5 rounded-full bg-[#55C98A]" /> Ready
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-[6px] border border-[#E8C65A]/20 bg-[#E8C65A]/10 px-2 py-0.5 text-[10px] font-medium text-[#E8C65A] sm:text-[11px]">
                                <Clock className="h-3 w-3" /> Syncing
                              </span>
                            )}
                          </div>

                          <div
                            className="flex shrink-0 items-center gap-0.5 sm:gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              onClick={(e) => handleCopyDocName(doc, e)}
                              className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[#71717A] transition-colors hover:bg-white/[0.04] hover:text-[#E5E5E5] sm:h-8 sm:w-8"
                              title="Copy file name"
                              aria-label="Copy file name"
                            >
                              {feedback === "copied" ? (
                                <Check className="h-4 w-4 text-[#55C98A] animate-checkmark-pop" />
                              ) : (
                                <Copy className="h-4 w-4" />
                              )}
                            </button>

                            <button
                              onClick={(e) => handleDownloadDoc(doc, e)}
                              className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[#71717A] transition-colors hover:bg-white/[0.04] hover:text-[#579BFF] sm:h-8 sm:w-8"
                              title="Download notes"
                              aria-label="Download notes"
                            >
                              {feedback === "downloaded" ? (
                                <Check className="h-4 w-4 text-[#55C98A] animate-checkmark-pop" />
                              ) : (
                                <Download className="h-4 w-4" />
                              )}
                            </button>

                            <Link
                              href="/tutor"
                              className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[#71717A] transition-colors hover:bg-white/[0.04] hover:text-[#579BFF] sm:h-8 sm:w-8"
                              title="Study in AI Tutor"
                              aria-label="Study in AI Tutor"
                            >
                              <BotMessageSquare className="h-4 w-4" />
                            </Link>

                            <button
                              onClick={() => setPreviewDoc(doc)}
                              className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[#71717A] transition-colors hover:bg-white/[0.04] hover:text-[#E5E5E5] sm:h-8 sm:w-8"
                              title="Preview file"
                              aria-label="Preview file"
                            >
                              <Eye className="h-4 w-4" />
                            </button>

                            <button
                              onClick={() => setItemToDelete({ type: "document", item: doc })}
                              className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[#71717A] transition-colors hover:bg-[#E05252]/10 hover:text-[#E05252] sm:h-8 sm:w-8"
                              title="Delete file"
                              aria-label="Delete document"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Saved AI Study Notes */}
          {(activeTab === "all" || activeTab === "outputs") && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="app-section-label text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">
                  Saved Notes ({filteredOutputs.length})
                </h3>
              </div>

              {filteredOutputs.length === 0 ? (
                <div className="app-empty-state bg-[var(--card-surface)] border border-dashed border-white/[0.08] space-y-2 animate-fade-in cm-card ui-card">
                  <BotMessageSquare className="w-6 h-6 text-[#71717A] mx-auto cm-float" />
                  <p className="text-[14px] font-medium text-[#E5E5E5]">
                    {searchQuery.trim() ? "No notes match your search" : "No saved notes yet"}
                  </p>
                  <p className="text-[12px] text-[#A1A1AA] max-w-sm mx-auto font-normal">
                    {searchQuery.trim()
                      ? "Try a different search term or clear the search."
                      : "Save AI Tutor responses to Library to build your note collection."}
                  </p>
                  {!searchQuery.trim() && (
                    <Link
                      href="/tutor"
                      className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-white/[0.06] hover:bg-white/[0.1] text-[#E5E5E5] text-[12px] font-medium border border-white/[0.08] transition-colors"
                    >
                      <BotMessageSquare className="w-3.5 h-3.5" />
                      Open AI Tutor
                    </Link>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 ui-content-grid">
                  {filteredOutputs.map((out, idx) => {
                    const isBeingDeleted = deletingItemId === out.id;
                    const feedback = actionFeedback[out.id];

                    return (
                      <div
                        key={out.id}
                        onClick={() => setSelectedNote(out)}
                        style={{ animationDelay: `${Math.min(idx * 40, 200)}ms` }}
                        className={`p-4 sm:p-5 rounded-[var(--radius-card-outer)] bg-[var(--card-surface)] border border-white/[0.08] hover:border-white/[0.2] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] flex flex-col justify-between space-y-3 cursor-pointer group hover:bg-[var(--card-bg)] shadow-sm cm-card cm-spot ui-card  ${
                          isBeingDeleted ? "animate-row-delete" : "animate-filter-item"
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <span
                              className={`text-[10px] font-medium uppercase tracking-wider px-2 py-0.5 rounded-[6px] border ${getOutputBadge(
                                out.type
                              )}`}
                            >
                              {out.type}
                            </span>
                            <span className="text-[11px] text-[#71717A] group-hover:text-[#A1A1AA] transition-colors">
                              Click to view
                            </span>
                          </div>
                          <h4 className="text-[14px] sm:text-[15px] font-medium text-[#E5E5E5] group-hover:text-white transition-colors leading-snug">
                            {out.title}
                          </h4>
                          <p className="text-[12px] sm:text-[13px] text-[#A1A1AA] mt-1.5 line-clamp-2 leading-relaxed font-normal">
                            {out.content}
                          </p>
                        </div>

                        <div
                          className="pt-2.5 flex items-center justify-between text-[12px] text-[#A1A1AA] border-t border-white/[0.06]"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Link
                            href="/tutor"
                            className="text-[#A1A1AA] hover:text-[#579BFF] flex items-center gap-1.5 text-[12px] font-medium transition-colors"
                          >
                            <BotMessageSquare className="w-3.5 h-3.5 text-[#579BFF]" />
                            <span>Study in Tutor</span>
                          </Link>

                          <div className="flex items-center gap-1">
                            <button
                              onClick={(e) => handleCopyNoteContent(out, e)}
                              className="p-1 rounded text-[#71717A] hover:text-[#E5E5E5] transition-colors"
                              title="Copy note content"
                              aria-label="Copy note content"
                            >
                              {feedback === "copied" ? (
                                <Check className="w-3.5 h-3.5 text-[#55C98A] animate-checkmark-pop" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>

                            <button
                              onClick={() => setItemToDelete({ type: "note", item: out })}
                              className="text-[#71717A] hover:text-[#E05252] hover:bg-[#E05252]/10 transition-colors p-1 rounded"
                              aria-label="Delete saved output"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
        )}

        {/* Add Subject Modal */}
        <AddSubjectModal
          isOpen={isAddModalOpen}
          onClose={() => setIsAddModalOpen(false)}
          onSubjectCreated={handleSubjectCreated}
        />

        <ImportCuimsModal
          isOpen={isImportModalOpen}
          onClose={() => setIsImportModalOpen(false)}
          onImported={handleImported}
        />

        {/* Document Preview Modal */}
        <DocumentPreviewModal
          document={previewDoc}
          subject={previewSubject}
          onClose={() => setPreviewDoc(null)}
        />

        {/* Note Preview Modal */}
        <NotePreviewModal
          note={selectedNote}
          onClose={() => setSelectedNote(null)}
        />

        {/* Delete Confirmation Modal */}
        <DeleteConfirmModal
          isOpen={!!itemToDelete}
          title={
            itemToDelete?.type === "subject"
              ? "Delete Subject"
              : itemToDelete?.type === "document"
                ? "Delete Document"
                : "Delete Saved Note"
          }
          itemName={
            itemToDelete?.type === "subject"
              ? (itemToDelete.item as Subject).title
              : itemToDelete?.type === "document"
                ? (itemToDelete.item as StudyDocument).filename
                : (itemToDelete?.item as StudyOutput)?.title || "note"
          }
          itemType={
            itemToDelete?.type === "document" ? "document" : "saved note"
          }
          description={
            itemToDelete?.type === "subject"
              ? "This will also permanently delete all files and saved notes in this subject."
              : undefined
          }
          onConfirm={handleConfirmDelete}
          onClose={() => setItemToDelete(null)}
        />
      </div>
    </PageTransition>
  );
}

"use client";

import { use, useState, useRef, useCallback, useEffect } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  UploadCloud,
  FileText,
  BotMessageSquare,
  FileCode,
  Eye,
  Trash2,
  Download,
  Copy,
  Check,
  Loader2,
  Sparkles,
} from "lucide-react";
import { Subject, StudyDocument, StudyOutput } from "@/types";
import {
  getSubjectById,
  getStoredDocuments,
  addDocumentToSubject,
  formatFileSize,
  deleteDocumentFromStore,
} from "@/lib/subject-store";
import { getStoredOutputs, deleteStoredOutput } from "@/lib/starter-data";
import { extractFileContent } from "@/lib/library/file-extractor";
import { validateUploadSize } from "@/lib/documents/limits";
import { toast } from "sonner";
import { DocumentPreviewModal } from "@/components/library/document-preview-modal";
import { NotePreviewModal } from "@/components/library/note-preview-modal";
import { DeleteConfirmModal } from "@/components/library/delete-confirm-modal";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useAuth } from "@/components/auth/auth-provider";
import { recordIntelligenceEvent } from "@/lib/intelligence-sharing";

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
  return <FileCode className="w-4 h-4 text-[#55C98A]" />;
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

export default function SubjectDetailPage({
  params,
}: {
  params: Promise<{ subjectId: string }>;
}) {
  const { user } = useAuth();
  const resolvedParams = use(params);
  const subjectId = resolvedParams.subjectId;

  const [subject, setSubject] = useState<Subject | null>(null);
  const [docs, setDocs] = useState<StudyDocument[]>([]);
  const [notes, setNotes] = useState<StudyOutput[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [activeTab, setActiveTab] = useState<"all" | "materials" | "notes">("all");

  const [previewDoc, setPreviewDoc] = useState<StudyDocument | null>(null);
  const [selectedNote, setSelectedNote] = useState<StudyOutput | null>(null);
  const [itemToDelete, setItemToDelete] = useState<
    | { type: "document"; item: StudyDocument }
    | { type: "note"; item: StudyOutput }
    | null
  >(null);
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<Record<string, "downloaded" | "copied">>({});

  const [uploadStates, setUploadStates] = useState<
    Record<string, { progress: number; status: "uploading" | "processing" | "ready" }>
  >({});

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Load subject, documents, and saved outputs
  useEffect(() => {
    const frameId = requestAnimationFrame(() => {
      setSubject(getSubjectById(subjectId) ?? null);
      setDocs(getStoredDocuments(subjectId));
      setNotes(getStoredOutputs(subjectId));
      setIsLoaded(true);
    });
    return () => cancelAnimationFrame(frameId);
  }, [subjectId]);

  // Reactive listeners for cross-section updates
  useEffect(() => {
    const handleUpdate = () => {
      setSubject(getSubjectById(subjectId) ?? null);
      setDocs(getStoredDocuments(subjectId));
      setNotes(getStoredOutputs(subjectId));
    };
    window.addEventListener("comega_outputs_updated", handleUpdate);
    window.addEventListener("comega_documents_updated", handleUpdate);
    window.addEventListener("comega_subjects_updated", handleUpdate);
    return () => {
      window.removeEventListener("comega_outputs_updated", handleUpdate);
      window.removeEventListener("comega_documents_updated", handleUpdate);
      window.removeEventListener("comega_subjects_updated", handleUpdate);
    };
  }, [subjectId]);

  const handleFilesAdded = useCallback(
    (fileList: FileList | null) => {
      if (!subject || !fileList || fileList.length === 0) return;

      const newDocs: StudyDocument[] = [];
      const timestamp = new Date().toISOString();

      Array.from(fileList).forEach((file, idx) => {
        const sizeCheck = validateUploadSize(file.size, file.name);
        if (!sizeCheck.ok) {
          toast.error(sizeCheck.error ?? "That file is too large to upload.");
          return;
        }
        const docId = `doc-${Date.now()}-${idx}`;
        const newDoc: StudyDocument = {
          id: docId,
          subjectId: subject.id,
          storageKey: `docs/${file.name}`,
          filename: file.name,
          mimeType: file.type || "application/pdf",
          fileSize: file.size,
          status: "ready",
          pageCount: Math.max(1, Math.floor(file.size / 120000)),
          createdAt: timestamp,
        };
        newDocs.push(newDoc);

        setUploadStates((prev) => ({
          ...prev,
          [docId]: { progress: 0, status: "uploading" },
        }));

        let progress = 0;
        const uploadInterval = setInterval(() => {
          progress += Math.floor(Math.random() * 18) + 12;
          if (progress >= 100) {
            progress = 100;
            clearInterval(uploadInterval);

            setUploadStates((prev) => ({
              ...prev,
              [docId]: { progress: 100, status: "processing" },
            }));

            // Extract file content, then save to store
            extractFileContent(file).then((extracted) => {
              if (extracted.isSupported) {
                if (extracted.content !== null) newDoc.content = extracted.content;
                if (extracted.fileUrl) newDoc.fileUrl = extracted.fileUrl;
              } else if (extracted.reason) {
                // Keep the file listed, but remember why it can't feed the tutor.
                newDoc.error = extracted.reason;
              }

              setUploadStates((prev) => ({
                ...prev,
                [docId]: { progress: 100, status: "ready" },
              }));
              addDocumentToSubject(newDoc);
              if (user?.id) {
                void recordIntelligenceEvent({
                  userId: user.id,
                  type: "file_uploaded",
                  subjectId: newDoc.subjectId,
                  resourceId: newDoc.id,
                  idempotencyKey: `file:${newDoc.id}`,
                  metadata: {
                    filename: newDoc.filename,
                    mimeType: newDoc.mimeType,
                    fileSize: newDoc.fileSize,
                  },
                });
              }
            }).catch(() => {
              // Fallback: save without content
              setUploadStates((prev) => ({
                ...prev,
                [docId]: { progress: 100, status: "ready" },
              }));
              addDocumentToSubject(newDoc);
            });
          } else {
            setUploadStates((prev) => ({
              ...prev,
              [docId]: { progress, status: "uploading" },
            }));
          }
        }, 55);
      });

      if (newDocs.length > 0) {
        setDocs((prev) => [...newDocs, ...prev]);
        setSubject((prev) =>
          prev
            ? { ...prev, documentCount: (prev.documentCount || 0) + newDocs.length }
            : prev
        );
      }
    },
    [subject, user?.id]
  );

  const handleConfirmDelete = useCallback(() => {
    if (!itemToDelete) return;

    if (itemToDelete.type === "document") {
      const targetId = itemToDelete.item.id;
      setDeletingItemId(targetId);
      setTimeout(() => {
        deleteDocumentFromStore(targetId);
        setDocs((prev) => prev.filter((d) => d.id !== targetId));
        setSubject((prev) =>
          prev
            ? { ...prev, documentCount: Math.max(0, (prev.documentCount || 1) - 1) }
            : prev
        );
        setDeletingItemId(null);
        setItemToDelete(null);
      }, 200);
    } else {
      const targetId = itemToDelete.item.id;
      setDeletingItemId(targetId);
      setTimeout(() => {
        deleteStoredOutput(targetId);
        setNotes((prev) => prev.filter((n) => n.id !== targetId));
        setDeletingItemId(null);
        setItemToDelete(null);
      }, 200);
    }
  }, [itemToDelete]);

  const handleDownloadDoc = (doc: StudyDocument, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const dummyContent = `# ${doc.filename}\n\nSubject: ${subject?.title || ""}\nFile size: ${formatFileSize(doc.fileSize)}\nUploaded on: ${new Date(doc.createdAt).toLocaleDateString()}\n\n[Study material file content]`;
      const blob = new Blob([dummyContent], { type: doc.mimeType || "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = doc.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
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

  const handleCopyName = (doc: StudyDocument, e: React.MouseEvent) => {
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

  if (!isLoaded) {
    return <div className="py-12 text-center text-[13px] text-[#A1A1AA] cm-skeleton">Loading subject…</div>;
  }

  if (!subject) {
    return (
      <div className="space-y-4 pt-4">
        <p className="text-[14px] text-[#A1A1AA]">This subject could not be found.</p>
        <Link href="/library" className="inline-flex items-center gap-1.5 text-[13px] text-[#E5E5E5] hover:text-white">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Library
        </Link>
      </div>
    );
  }

  const showMaterials = activeTab === "all" || activeTab === "materials";
  const showNotes = activeTab === "all" || activeTab === "notes";

  return (
    <div className="workspace-jet-page space-y-6 pt-1 max-w-4xl mx-auto font-sans">
      <Link
        href="/library"
        style={{ "--i": 0 } as React.CSSProperties}
        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#A1A1AA] hover:text-[#E5E5E5] transition-colors duration-200 group cm-reveal"
      >
        <ArrowLeft className="w-3.5 h-3.5 transition-transform duration-200 group-hover:-translate-x-0.5" />
        Back to Library
      </Link>

      {/* ── 1. Subject Header ── */}
      <div style={{ "--i": 1 } as React.CSSProperties} className="p-5 sm:p-6 rounded-[var(--radius-card-outer)] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all duration-200 hover:border-white/[0.16] cm-card cm-reveal">
        <div>
          <div className="flex items-center gap-2">
            <span
              className="w-2.5 h-2.5 rounded-full"
              style={{ backgroundColor: subject.color || "#579BFF" }}
            />
            {subject.code && (
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-[6px] bg-[var(--card-bg)] border border-white/[0.08] text-[#A1A1AA]">
                {subject.code}
              </span>
            )}
            {subject.semester && (
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-[6px] bg-[#579BFF]/10 border border-[#579BFF]/20 text-[#8FBEFF]">
                Semester {subject.semester}
              </span>
            )}
          </div>
          <h1 className="text-[22px] sm:text-[24px] font-semibold tracking-[-0.02em] text-[#E5E5E5] mt-1.5 leading-tight">
            {subject.title}
          </h1>
          {subject.description && (
            <p className="text-[13px] text-[#A1A1AA] mt-1 font-normal line-clamp-1 leading-relaxed">
              {subject.description}
            </p>
          )}
        </div>

        <Link
          href={`/tutor?subjectId=${encodeURIComponent(subject.id)}`}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[#121212] text-[13px] sm:text-[14px] font-medium shadow-sm transition-all duration-200 shrink-0 active:scale-95 cm-glow cm-sheen"
        >
          <BotMessageSquare className="w-3.5 h-3.5 text-[#121212]" />
          Study in Tutor
        </Link>
      </div>

      {/* ── 2. Syllabus outline (imported or manual) ── */}
      {subject.syllabus?.units?.length ? (
        <div
          style={{ "--i": 2 } as React.CSSProperties}
          className="p-5 rounded-[var(--radius-card-outer)] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] shadow-sm cm-card cm-reveal"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[14px] sm:text-[15px] font-medium text-[#E5E5E5]">Syllabus</h2>
            <span className="text-[11px] text-[#A1A1AA]">
              {subject.syllabus.units.length} unit{subject.syllabus.units.length === 1 ? "" : "s"}
              {subject.semester ? ` · Semester ${subject.semester}` : ""}
            </span>
          </div>

          <div className="mt-3 space-y-3">
            {subject.syllabus.units.map((unit) => (
              <div key={unit.id} className="rounded-[10px] border border-white/[0.06] bg-white/[0.02] p-3">
                <p className="text-[13px] font-medium text-[#E5E5E5]">{unit.title}</p>
                {unit.topics.length > 0 && (
                  <ul className="mt-2 space-y-1.5">
                    {unit.topics.map((topic) => (
                      <li key={topic.id}>
                        <span className="text-[12px] text-[#C7CBD1]">{topic.title}</span>
                        {topic.subtopics.length > 0 && (
                          <ul className="mt-1 ml-3.5 space-y-1">
                            {topic.subtopics.map((sub) => (
                              <li key={sub.id} className="flex items-start gap-1.5">
                                <span className="mt-1.5 w-1 h-1 rounded-full bg-[#525252] shrink-0" />
                                <span className="text-[11.5px] text-[#A1A1AA]">{sub.title}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* ── 2. Upload Dropzone ── */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFilesAdded(e.dataTransfer.files);
        }}
        onClick={() => fileInputRef.current?.click()}
        className={`p-6 rounded-[var(--radius-card-outer)] bg-[var(--card-bg)] backdrop-blur-md border border-dashed transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] flex flex-col items-center justify-center text-center cursor-pointer group ${
          isDragging
            ? "bg-[#579BFF]/10 border-[#579BFF]/60 scale-[0.995]"
            : "border-white/[0.12] hover:border-white/[0.25] hover:bg-[var(--card-bg)] shadow-sm hover:shadow-md"
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.docx,.doc,.txt,.md,.pptx,.ppt"
          onChange={(e) => handleFilesAdded(e.target.files)}
          className="hidden"
        />
        <UploadCloud className="w-8 h-8 text-[#579BFF] mb-2 transition-transform duration-200 group-hover:scale-110" />
        <div className="text-[14px] font-medium text-[#E5E5E5] group-hover:text-white transition-colors">
          Upload study materials
        </div>
        <div className="text-[12px] text-[#A1A1AA] mt-1 font-normal">
          Drop PDF, Word, PowerPoint, or text files here
        </div>
      </div>

      {/* ── 3. Content Navigation Tabs ── */}
      <div style={{ "--i": 2 } as React.CSSProperties} className="flex items-center justify-between pt-1 cm-reveal">
        <SegmentedControl
          value={activeTab}
          onChange={(val) => setActiveTab(val as "all" | "materials" | "notes")}
          ariaLabel="Subject content filter"
          options={[
            { value: "all", label: `All (${docs.length + notes.length})` },
            { value: "materials", label: `Materials (${docs.length})` },
            { value: "notes", label: `Saved Notes (${notes.length})` },
          ]}
        />
      </div>

      {/* ── 4. Study Materials List ── */}
      {showMaterials && (
        <div style={{ "--i": 3 } as React.CSSProperties} className="space-y-2.5 cm-reveal">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">
              Materials ({docs.length})
            </h3>
          </div>

          <div className="rounded-[var(--radius-card-outer)] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] divide-y divide-white/[0.06] overflow-hidden shadow-sm">
            {docs.length === 0 ? (
              <div className="p-8 text-center space-y-2 animate-fade-in">
                <UploadCloud className="w-6 h-6 text-[#71717A] mx-auto cm-float" />
                <p className="text-[14px] font-medium text-[#E5E5E5]">No materials uploaded yet</p>
                <p className="text-[12px] text-[#A1A1AA] max-w-xs mx-auto font-normal">
                  Drop files above or click the upload area to add your first study material.
                </p>
              </div>
            ) : (
              docs.map((doc) => {
                const uploadState = uploadStates[doc.id];
                const isUploading = uploadState?.status === "uploading";
                const isProcessing = uploadState?.status === "processing";
                const isReady = !uploadState || uploadState.status === "ready";
                const isBeingDeleted = deletingItemId === doc.id;
                const feedback = actionFeedback[doc.id];

                return (
                  <div
                    key={doc.id}
                    onClick={() => setPreviewDoc(doc)}
                    className={`grid grid-cols-[minmax(0,1fr)] gap-y-2.5 px-3.5 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-x-4 sm:gap-y-0 sm:px-4.5 sm:py-3.5 hover:bg-[var(--card-bg)] transition-colors cursor-pointer group ${
                      isBeingDeleted ? "animate-row-delete" : "animate-filter-item"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-white/[0.08] bg-[var(--card-bg)] transition-transform duration-200 group-hover:scale-105">
                        {getFileIcon(doc.filename)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-[13px] sm:text-[14px] font-medium text-[#E5E5E5] transition-colors group-hover:text-white">
                            {doc.filename}
                          </p>
                          {doc.pageCount && doc.pageCount > 0 && (
                            <span className="hidden sm:inline-block text-[10px] text-[#A1A1AA] px-1.5 py-0.5 rounded bg-[var(--card-bg)] border border-white/[0.06]">
                              {doc.pageCount}p
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#A1A1AA] mt-0.5">
                          {formatFileSize(doc.fileSize)} • {new Date(doc.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                      {isUploading && (
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-[#A1A1AA] tabular-nums">
                            {uploadState?.progress}%
                          </span>
                          <div className="w-16 bg-[var(--card-bg)] h-1 rounded-full overflow-hidden">
                            <div
                              className="bg-[#579BFF] h-full transition-all duration-150 cm-grow"
                              style={{ width: `${uploadState?.progress}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {isProcessing && (
                        <div className="flex items-center gap-1.5 text-[11px] text-[#579BFF] cm-skeleton">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>Processing…</span>
                        </div>
                      )}

                      {isReady && (
                        <div
                          className="flex shrink-0 items-center gap-0.5 sm:gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            onClick={(e) => handleCopyName(doc, e)}
                            className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[#71717A] transition-colors hover:bg-white/[0.04] hover:text-[#E5E5E5] sm:h-8 sm:w-8"
                            title="Copy file name"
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
                            title="Download file"
                          >
                            {feedback === "downloaded" ? (
                              <Check className="h-4 w-4 text-[#55C98A] animate-checkmark-pop" />
                            ) : (
                              <Download className="h-4 w-4" />
                            )}
                          </button>

                          <Link
                            href={`/tutor?subjectId=${encodeURIComponent(subject.id)}`}
                            className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[#71717A] transition-colors hover:bg-white/[0.04] hover:text-[#579BFF] sm:h-8 sm:w-8"
                            title="Study in AI Tutor"
                          >
                            <BotMessageSquare className="h-4 w-4" />
                          </Link>

                          <button
                            onClick={() => setPreviewDoc(doc)}
                            className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[#71717A] transition-colors hover:bg-white/[0.04] hover:text-[#E5E5E5] sm:h-8 sm:w-8"
                            title="Preview file"
                          >
                            <Eye className="h-4 w-4" />
                          </button>

                          <button
                            onClick={() => setItemToDelete({ type: "document", item: doc })}
                            className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[#71717A] transition-colors hover:bg-[#E05252]/10 hover:text-[#E05252] sm:h-8 sm:w-8"
                            title="Delete document"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ── 5. Saved AI Study Notes ── */}
      {showNotes && (
        <div style={{ "--i": 4 } as React.CSSProperties} className="space-y-2.5 cm-reveal">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#579BFF]" />
              Saved AI Notes ({notes.length})
            </h3>
          </div>

          {notes.length === 0 ? (
            <div className="app-empty-state bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] space-y-2.5 py-10 animate-fade-in">
              <BotMessageSquare className="w-7 h-7 text-[#71717A] mx-auto opacity-75 cm-float" />
              <p className="text-[14px] font-medium text-[#E5E5E5]">No notes saved for this subject yet</p>
              <p className="text-[12px] text-[#A1A1AA] max-w-sm mx-auto font-normal leading-relaxed">
                When learning in AI Tutor, click the Bookmark icon on any response to save key explanations and cheat sheets directly to {subject.title}.
              </p>
              <Link
                href={`/tutor?subjectId=${encodeURIComponent(subject.id)}`}
                className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[8px] bg-[var(--card-bg)] hover:bg-[var(--card-bg)] text-[#E5E5E5] text-[12px] font-medium border border-white/[0.08] transition-colors"
              >
                <BotMessageSquare className="w-3.5 h-3.5 text-[#579BFF]" />
                Open AI Tutor for {subject.title}
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {notes.map((note) => {
                const isBeingDeleted = deletingItemId === note.id;
                const feedback = actionFeedback[note.id];

                return (
                  <div
                    key={note.id}
                    onClick={() => setSelectedNote(note)}
                    className={`p-4 sm:p-5 rounded-[var(--radius-card-outer)] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] hover:border-white/[0.2] transition-all duration-200 flex flex-col justify-between space-y-3 cursor-pointer group hover:bg-[var(--card-bg)] shadow-sm cm-card cm-spot ${
                      isBeingDeleted ? "animate-row-delete" : "animate-filter-item"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span
                          className={`text-[10px] font-medium uppercase tracking-wider px-2 py-0.5 rounded-[6px] border ${getOutputBadge(
                            note.type
                          )}`}
                        >
                          {note.type}
                        </span>
                        <span className="text-[11px] text-[#71717A] group-hover:text-[#A1A1AA] transition-colors">
                          Click to view
                        </span>
                      </div>
                      <h4 className="text-[14px] sm:text-[15px] font-medium text-[#E5E5E5] group-hover:text-white transition-colors leading-snug">
                        {note.title}
                      </h4>
                      <p className="text-[12px] sm:text-[13px] text-[#A1A1AA] mt-1.5 line-clamp-2 leading-relaxed font-normal">
                        {note.content}
                      </p>
                    </div>

                    <div
                      className="pt-2.5 flex items-center justify-between text-[12px] text-[#A1A1AA] border-t border-white/[0.06]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Link
                        href={`/tutor?subjectId=${encodeURIComponent(subject.id)}`}
                        className="text-[#A1A1AA] hover:text-[#579BFF] flex items-center gap-1.5 text-[12px] font-medium transition-colors"
                      >
                        <BotMessageSquare className="w-3.5 h-3.5 text-[#579BFF]" />
                        <span>Study in Tutor</span>
                      </Link>

                      <div className="flex items-center gap-1">
                        <button
                          onClick={(e) => handleCopyNoteContent(note, e)}
                          className="p-1 rounded text-[#71717A] hover:text-[#E5E5E5] transition-colors"
                          title="Copy note content"
                        >
                          {feedback === "copied" ? (
                            <Check className="w-3.5 h-3.5 text-[#55C98A] animate-checkmark-pop" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <button
                          onClick={() => setItemToDelete({ type: "note", item: note })}
                          className="p-1 rounded text-[#71717A] hover:text-[#E05252] transition-colors"
                          title="Delete note"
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

      {/* Document Preview Modal */}
      <DocumentPreviewModal
        document={previewDoc}
        subject={subject}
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
        title={itemToDelete?.type === "document" ? "Delete Document" : "Delete Saved Note"}
        itemName={
          itemToDelete?.type === "document"
            ? itemToDelete.item.filename
            : itemToDelete?.item.title || "Note"
        }
        itemType={itemToDelete?.type || "document"}
        onConfirm={handleConfirmDelete}
        onClose={() => setItemToDelete(null)}
      />
    </div>
  );
}

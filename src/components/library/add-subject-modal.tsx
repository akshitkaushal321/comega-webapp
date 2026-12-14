"use client";

import { useState, useRef, useCallback, memo, useEffect } from "react";
import {
  X,
  UploadCloud,
  FileText,
  Trash2,
  CheckCircle2,
  FolderPlus,
  AlertCircle,
  FileCode,
  Loader2,
} from "lucide-react";
import { Subject, StudyDocument, SyllabusUnit } from "@/types";
import { formatFileSize, getStoredSubjects } from "@/lib/subject-store";
import { extractFileContent } from "@/lib/library/file-extractor";
import { getSubjectColorAt } from "@/lib/ui/subject-color";
import { SyllabusEditor } from "@/components/library/syllabus-editor";
import { validateUploadSize } from "@/lib/documents/limits";

const SEMESTER_OPTIONS = ["1", "2", "3", "4", "5", "6", "7", "8"];

interface AddSubjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubjectCreated: (newSubject: Subject, newDocs: StudyDocument[]) => void;
}

interface SelectedFile {
  id: string;
  name: string;
  size: number;
  type: string;
  status: "uploading" | "processing" | "ready";
  progress: number;
  /** Original File reference — used for content extraction on submit. */
  rawFile: File;
}

const SUPPORTED_EXTENSIONS = [".pdf", ".docx", ".doc", ".txt", ".md", ".pptx", ".ppt"];

function isSupportedFile(filename: string): boolean {
  const lower = filename.toLowerCase();
  return SUPPORTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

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

export const AddSubjectModal = memo(function AddSubjectModal({
  isOpen,
  onClose,
  onSubjectCreated,
}: AddSubjectModalProps) {
  const [title, setTitle] = useState("");
  const [code, setCode] = useState("");
  const [semester, setSemester] = useState("");
  const [description, setDescription] = useState("");
  const [units, setUnits] = useState<SyllabusUnit[]>([]);
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleReset = useCallback(() => {
    setTitle("");
    setCode("");
    setSemester("");
    setDescription("");
    setUnits([]);
    setFiles([]);
    setErrorMessage(null);
    setIsSubmitting(false);
  }, []);

  const handleClose = useCallback(() => {
    if (isSubmitting) return;
    setIsClosing(true);
    const timer = setTimeout(() => {
      setIsClosing(false);
      handleReset();
      onClose();
    }, 200);
    return () => clearTimeout(timer);
  }, [isSubmitting, handleReset, onClose]);

  // Handle Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, handleClose]);

  // Body scroll lock
  useEffect(() => {
    if (!isOpen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [isOpen]);

  // File upload simulation for natural SaaS feel
  const handleAddFiles = useCallback((fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;

    setErrorMessage(null);
    const newFiles: SelectedFile[] = [];
    const rejectedFiles: string[] = [];
    const oversizedFiles: string[] = [];

    Array.from(fileList).forEach((file) => {
      if (!isSupportedFile(file.name)) {
        rejectedFiles.push(file.name);
        return;
      }
      const sizeCheck = validateUploadSize(file.size, file.name);
      if (!sizeCheck.ok) {
        oversizedFiles.push(sizeCheck.error ?? file.name);
        return;
      }
      newFiles.push({
        id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        size: file.size,
        type: file.type || "application/pdf",
        status: "uploading",
        progress: 0,
        rawFile: file,
      });
    });

    if (oversizedFiles.length > 0) {
      setErrorMessage(oversizedFiles[0]);
    } else if (rejectedFiles.length > 0) {
      setErrorMessage(
        `Unsupported format: ${rejectedFiles.join(", ")}. Please upload PDF, Word, PPT or text documents.`
      );
    }

    if (newFiles.length > 0) {
      setFiles((prev) => [...prev, ...newFiles]);

      // Progressively animate each file's upload & processing lifecycle
      newFiles.forEach((f) => {
        let currentProgress = 0;
        const uploadInterval = setInterval(() => {
          currentProgress += Math.floor(Math.random() * 20) + 15;
          if (currentProgress >= 100) {
            currentProgress = 100;
            clearInterval(uploadInterval);

            // Transition from uploading to processing
            setFiles((prev) =>
              prev.map((item) =>
                item.id === f.id
                  ? { ...item, progress: 100, status: "processing" }
                  : item
              )
            );

            // After processing, transition to ready
            setTimeout(() => {
              setFiles((prev) =>
                prev.map((item) =>
                  item.id === f.id ? { ...item, status: "ready" } : item
                )
              );
            }, 350);
          } else {
            setFiles((prev) =>
              prev.map((item) =>
                item.id === f.id ? { ...item, progress: currentProgress } : item
              )
            );
          }
        }, 60);
      });
    }
  }, []);

  const handleRemoveFile = useCallback((fileId: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== fileId));
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      handleAddFiles(e.dataTransfer.files);
    },
    [handleAddFiles]
  );

  const handleSubmit = useCallback(
    async (e: React.FormEvent | React.MouseEvent) => {
      e.preventDefault();
      const trimmedTitle = title.trim();

      if (!trimmedTitle) {
        setErrorMessage("Please enter a subject name.");
        return;
      }

      setIsSubmitting(true);

      const subjectId = `sub-${Date.now()}`;
      const timestamp = new Date().toISOString();

      // Give every subject its own stable color, in creation order:
      // 1st amber, 2nd red, 3rd blue, then the palette repeats.
      const assignedColor = getSubjectColorAt(getStoredSubjects().length);

      const newSubject: Subject = {
        id: subjectId,
        userId: "usr-1",
        title: trimmedTitle,
        code: code.trim() || undefined,
        description: description.trim() || undefined,
        color: assignedColor,
        documentCount: files.length,
        createdAt: timestamp,
        semester: semester.trim() || undefined,
        syllabus: units.length ? { units } : undefined,
      };

      // Extract file content from rawFile references before creating StudyDocument objects
      const newDocs: StudyDocument[] = await Promise.all(
        files.map(async (f, idx) => {
          const doc: StudyDocument = {
            id: `doc-${Date.now()}-${idx}`,
            subjectId,
            storageKey: `docs/${f.name}`,
            filename: f.name,
            mimeType: f.type,
            fileSize: f.size,
            status: "ready",
            pageCount: Math.max(1, Math.floor(f.size / 120000)),
            createdAt: timestamp,
          };

          try {
            const extracted = await extractFileContent(f.rawFile);
            if (extracted.isSupported) {
              if (extracted.content !== null) doc.content = extracted.content;
              if (extracted.fileUrl) doc.fileUrl = extracted.fileUrl;
            } else if (extracted.reason) {
              doc.error = extracted.reason;
            }
          } catch {
            // Non-critical — save doc without content
          }

          return doc;
        })
      );

      onSubjectCreated(newSubject, newDocs);
      handleClose();
    },
    [title, code, semester, description, units, files, onSubjectCreated, handleClose]
  );

  if (!isOpen && !isClosing) return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm ${
        isClosing ? "animate-backdrop-out" : "animate-backdrop-in"
      }`}
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-subject-title"
    >
      <div
        className={`relative w-full max-w-lg max-h-[90vh] bg-[#181818] border border-[#262626] rounded-[10px] overflow-hidden flex flex-col shadow-2xl ${
          isClosing ? "animate-modal-out" : "animate-modal-in"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-[#242424] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <FolderPlus className="w-5 h-5 text-[#579BFF] shrink-0" />
            <div>
              <h2
                id="add-subject-title"
                className="text-[15px] sm:text-[16px] font-semibold text-[#E5E5E5] leading-tight"
              >
                Add Subject
              </h2>
              <p className="text-[12px] text-[#737373] mt-0.5">
                Create a study space for your course notes &amp; materials
              </p>
            </div>
          </div>

          <button
            onClick={handleClose}
            className="w-7 h-7 rounded-[7px] bg-white/[0.04] text-[#9CA3AF] hover:text-white flex items-center justify-center transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {/* Error Banner */}
          {errorMessage && (
            <div className="flex items-start gap-2 p-2.5 rounded-[8px] bg-[#E05252]/10 border border-[#E05252]/20 text-[#E05252] text-[12px] animate-fade-in">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#E05252]" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Subject Name (Required) */}
          <div className="space-y-1">
            <label className="text-[13px] font-medium text-[#E5E5E5] flex items-center justify-between">
              <span>
                Subject Name <span className="text-[#579BFF]">*</span>
              </span>
              <span className="text-[11px] text-[#737373] font-normal">Required</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder="e.g. Operating Systems, Discrete Math"
              className="w-full px-3 py-2 rounded-[8px] bg-[#141414] border border-[#262626] focus:border-[#383838] text-[13px] sm:text-[14px] text-[#E5E5E5] placeholder:text-[#525252] focus:outline-none transition-all duration-200"
            />
          </div>

          {/* Subject Code (Optional) */}
          <div className="space-y-1">
            <label className="text-[13px] font-medium text-[#E5E5E5] flex items-center justify-between">
              <span>Subject Code</span>
              <span className="text-[11px] text-[#737373] font-normal">Optional</span>
            </label>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="e.g. CS 301, MATH 204"
              className="w-full px-3 py-2 rounded-[8px] bg-[#141414] border border-[#262626] focus:border-[#383838] text-[13px] sm:text-[14px] text-[#E5E5E5] placeholder:text-[#525252] focus:outline-none transition-all duration-200"
            />
          </div>

          {/* Semester */}
          <div className="space-y-1">
            <label className="text-[13px] font-medium text-[#E5E5E5] flex items-center justify-between">
              <span>Semester</span>
              <span className="text-[11px] text-[#737373] font-normal">Optional</span>
            </label>
            <select
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              className="w-full px-3 py-2 rounded-[8px] bg-[#141414] border border-[#262626] focus:border-[#383838] text-[13px] sm:text-[14px] text-[#E5E5E5] focus:outline-none transition-all duration-200"
            >
              <option value="">Select semester</option>
              {SEMESTER_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  Semester {option}
                </option>
              ))}
            </select>
          </div>

          {/* Short Description */}
          <div className="space-y-1">
            <label className="text-[13px] font-medium text-[#E5E5E5] flex items-center justify-between">
              <span>Short Description</span>
              <span className="text-[11px] text-[#737373] font-normal">Optional</span>
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What topics or exams does this subject cover?"
              className="w-full px-3 py-2 rounded-[8px] bg-[#141414] border border-[#262626] focus:border-[#383838] text-[13px] sm:text-[14px] text-[#E5E5E5] placeholder:text-[#525252] focus:outline-none transition-all duration-200 resize-none"
            />
          </div>

          {/* Syllabus outline (units, topics, subtopics) */}
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between">
              <label className="text-[13px] font-medium text-[#E5E5E5]">Syllabus Outline</label>
              <span className="text-[11px] text-[#737373]">
                {units.length} {units.length === 1 ? "unit" : "units"}
              </span>
            </div>
            <SyllabusEditor units={units} onChange={setUnits} />
          </div>

          {/* File Upload Zone */}
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between">
              <label className="text-[13px] font-medium text-[#E5E5E5]">
                Upload Study Materials
              </label>
              <span className="text-[11px] text-[#737373]">
                {files.length} {files.length === 1 ? "file" : "files"} selected
              </span>
            </div>

            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`p-4 rounded-[10px] border border-dashed text-center cursor-pointer transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isDragging
                  ? "bg-[#579BFF]/10 border-[#579BFF]/70 scale-[0.99]"
                  : "bg-[#161616] border-[#282828] hover:border-[#383838] hover:bg-[#191919]"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.docx,.doc,.txt,.md,.pptx,.ppt"
                onChange={(e) => handleAddFiles(e.target.files)}
                className="hidden"
              />
              <div className="w-8 h-8 rounded-[8px] bg-[#579BFF]/10 text-[#579BFF] flex items-center justify-center mx-auto mb-1.5 border border-[#579BFF]/20 transition-transform duration-200 group-hover:scale-105">
                <UploadCloud className="w-4 h-4" />
              </div>
              <p className="text-[13px] font-medium text-[#E5E5E5]">
                Click to browse or drop lecture files here
              </p>
              <p className="text-[11px] text-[#737373] mt-0.5 font-normal">
                Supports PDF, Word (.docx), PPT, Markdown &amp; TXT
              </p>
            </div>

            {/* Selected Files List with Animated Progress */}
            {files.length > 0 && (
              <div className="mt-2 space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {files.map((file) => (
                  <div
                    key={file.id}
                    className="p-2.5 rounded-[8px] bg-[#141414] border border-[#242424] flex flex-col gap-1.5 text-xs animate-filter-item group hover:bg-[#191919] transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 min-w-0 pr-2">
                        <div className="w-6 h-6 rounded-[6px] bg-white/[0.04] flex items-center justify-center shrink-0">
                          {getFileIcon(file.name)}
                        </div>
                        <div className="min-w-0">
                          <p className="text-[12px] sm:text-[13px] font-medium text-[#E5E5E5] truncate max-w-[200px]">
                            {file.name}
                          </p>
                          <p className="text-[11px] text-[#737373]">
                            {formatFileSize(file.size)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {file.status === "uploading" && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#579BFF] bg-[#579BFF]/10 px-1.5 py-0.5 rounded-[4px] border border-[#579BFF]/20 tabular-nums">
                            {file.progress}%
                          </span>
                        )}

                        {file.status === "processing" && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#E8C65A] bg-[#E8C65A]/10 px-1.5 py-0.5 rounded-[4px] border border-[#E8C65A]/20">
                            <Loader2 className="w-2.5 h-2.5 animate-spin" /> Indexing
                          </span>
                        )}

                        {file.status === "ready" && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#55C98A] bg-[#55C98A]/10 px-1.5 py-0.5 rounded-[4px] border border-[#55C98A]/20 animate-badge-entrance">
                            <CheckCircle2 className="w-2.5 h-2.5 animate-checkmark-pop" /> Ready
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => handleRemoveFile(file.id)}
                          className="w-5 h-5 rounded flex items-center justify-center text-[#737373] hover:text-[#E05252] hover:bg-[#E05252]/10 transition-colors"
                          title="Remove file"
                          aria-label="Remove file"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {/* Continuous Progress Bar during upload */}
                    {file.status === "uploading" && (
                      <div className="w-full h-1 bg-white/[0.06] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#579BFF] rounded-full transition-all duration-150 ease-out"
                          style={{ width: `${file.progress}%` }}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>

        {/* Modal Actions Footer */}
        <div className="p-3.5 border-t border-[#242424] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleClose}
            disabled={isSubmitting}
            className="px-3.5 py-1.5 rounded-[10px] text-[13px] font-medium text-[#737373] hover:text-[#E5E5E5] transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting || !title.trim()}
            className="px-3.5 py-1.5 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[13px] font-medium text-[#121212] shadow-sm transition-all disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 flex items-center gap-1.5"
          >
            {isSubmitting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FolderPlus className="w-3.5 h-3.5 text-[#121212]" />
            )}
            <span>{isSubmitting ? "Saving..." : "Save Subject"}</span>
          </button>
        </div>
      </div>
    </div>
  );
});

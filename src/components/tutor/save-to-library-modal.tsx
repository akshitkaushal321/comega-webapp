"use client";

import { useState } from "react";
import { X, BookmarkPlus, Check, Loader2, BookOpen, FileText, Sparkles } from "lucide-react";
import { Subject, StudyOutputType } from "@/types";
import { saveNoteToLibrary, saveFileToLibrary } from "@/lib/library-service";
import { useAuth } from "@/components/auth/auth-provider";

export interface SaveTargetResource {
  id?: string;
  title: string;
  content: string;
  type: "note" | "summary" | "pdf" | "guide" | "flashcard";
  sourceMessageId?: string;
}

interface SaveToLibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  resource: SaveTargetResource | null;
  subjects: Subject[];
  initialSubjectId: string;
  onSaved: (resourceId: string, subjectTitle: string) => void;
}

interface DialogContentProps {
  onClose: () => void;
  resource: SaveTargetResource;
  subjects: Subject[];
  initialSubjectId: string;
  onSaved: (resourceId: string, subjectTitle: string) => void;
}

function SaveToLibraryDialogContent({
  onClose,
  resource,
  subjects,
  initialSubjectId,
  onSaved,
}: DialogContentProps) {
  const { user } = useAuth();
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(
    initialSubjectId || subjects[0]?.id || ""
  );
  const [customTitle, setCustomTitle] = useState<string>(
    resource.title || "Study Material"
  );
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeSubject = subjects.find((s) => s.id === selectedSubjectId) || subjects[0];
  const isPdf = resource.type === "pdf";

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || saveSuccess) return; // Prevent double-clicks / repeated submissions

    setIsSaving(true);
    setErrorMsg(null);

    try {
      const finalTitle = customTitle.trim() || resource.title || "Untitled";

      if (isPdf) {
        const filename = finalTitle.toLowerCase().endsWith(".pdf")
          ? finalTitle
          : `${finalTitle.replace(/[\s/\\?%*:|"<>]/g, "_")}.pdf`;

        const res = await saveFileToLibrary({
          id: resource.id,
          filename,
          content: resource.content,
          subjectId: selectedSubjectId,
          mimeType: "application/pdf",
          userId: user?.id,
        });

        if (res.success) {
          setSaveSuccess(true);
          onSaved(res.data.id, activeSubject?.title || "Library");
          setTimeout(() => {
            onClose();
          }, 850);
        } else {
          setErrorMsg(res.error || "Failed to save file.");
          setIsSaving(false);
        }
      } else {
        const noteType: StudyOutputType =
          resource.type === "flashcard"
            ? "flashcard"
            : resource.type === "summary"
            ? "summary"
            : resource.type === "guide"
            ? "practice_draft"
            : "note";

        const res = await saveNoteToLibrary({
          id: resource.id,
          title: finalTitle,
          content: resource.content,
          subjectId: selectedSubjectId,
          type: noteType,
          sourceMessageId: resource.sourceMessageId,
          userId: user?.id,
        });

        if (res.success) {
          setSaveSuccess(true);
          onSaved(res.data.id, activeSubject?.title || "Library");
          setTimeout(() => {
            onClose();
          }, 850);
        } else {
          setErrorMsg(res.error || "Failed to save note.");
          setIsSaving(false);
        }
      }
    } catch (err) {
      console.error("Save error:", err);
      setErrorMsg("An unexpected error occurred while saving.");
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in font-sans"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="relative w-full max-w-md max-h-[92dvh] overflow-y-auto bg-[#181818] border border-white/[0.1] rounded-[14px] shadow-2xl animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-white/[0.08] flex items-center justify-between bg-white/[0.02]">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-[8px] bg-zinc-500/10 border border-zinc-400/20 flex items-center justify-center text-[#D4D4D8]">
              {isPdf ? <FileText className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
            </span>
            <div>
              <h3 className="text-[14px] font-semibold text-[#E5E5E5] leading-tight">
                {isPdf ? "Save File to Library" : "Save Note to Library"}
              </h3>
              <p className="text-[11px] text-[#A1A1AA]">
                Choose the subject to store this {isPdf ? "PDF file" : "study note"}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-10 h-10 sm:w-7 sm:h-7 rounded-[7px] bg-white/[0.04] text-[#A1A1AA] hover:text-white flex items-center justify-center transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSave} className="p-4 sm:p-5 space-y-4">
          {/* Title Field */}
          <div className="space-y-1.5">
            <label className="text-[12px] font-medium text-[#A1A1AA]">Title</label>
            <input
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              disabled={isSaving || saveSuccess}
              placeholder="e.g. Virtual Memory Architecture Summary"
              className="w-full px-3 py-2 rounded-[10px] bg-[#141414] border border-white/[0.08] text-[13px] text-[#E5E5E5] placeholder:text-[#71717A] focus:outline-none focus:border-white/[0.2] transition-colors"
              required
            />
          </div>

          {/* Subject Selector */}
          <div className="space-y-1.5">
            <label className="text-[12px] font-medium text-[#A1A1AA] flex items-center justify-between">
              <span>Subject</span>
              <span className="text-[11px] text-[#71717A]">Associated course</span>
            </label>
            <div className="relative">
              <select
                value={selectedSubjectId}
                onChange={(e) => setSelectedSubjectId(e.target.value)}
                disabled={isSaving || saveSuccess}
                className="w-full px-3 py-2 rounded-[10px] bg-[#141414] border border-white/[0.08] text-[13px] text-[#E5E5E5] focus:outline-none focus:border-white/[0.2] transition-colors cursor-pointer appearance-none"
              >
                {subjects.map((sub) => (
                  <option key={sub.id} value={sub.id} className="bg-[#181818] text-[#E5E5E5]">
                    {sub.title} {sub.code ? `(${sub.code})` : ""}
                  </option>
                ))}
              </select>
              <BookOpen className="w-3.5 h-3.5 text-[#71717A] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>

          {/* Snippet Preview */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-[#71717A] uppercase tracking-wider block">
              Content Preview
            </span>
            <div className="p-3 rounded-[8px] bg-black/30 border border-white/[0.06] text-[11px] text-[#A1A1AA] line-clamp-3 leading-relaxed font-mono">
              {resource.content.slice(0, 240)}
            </div>
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-[8px] bg-rose-500/10 border border-rose-500/20 text-rose-300 text-[12px]">
              {errorMsg}
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/[0.06]">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-3.5 py-1.5 rounded-[8px] bg-white/[0.04] hover:bg-white/[0.08] text-[13px] text-[#A1A1AA] hover:text-white font-medium transition-colors"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={isSaving || saveSuccess}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] text-[13px] font-medium transition-all duration-200 ${
                saveSuccess
                  ? "bg-[#55C98A] text-[#121212] shadow-sm font-semibold"
                  : "bg-[#E5E5E5] hover:bg-white text-[#121212] shadow-sm active:scale-95 disabled:opacity-60"
              }`}
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : saveSuccess ? (
                <>
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Saved to {activeSubject?.title || "Library"}!</span>
                </>
              ) : (
                <>
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span>Save to Library</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function SaveToLibraryModal({
  isOpen,
  onClose,
  resource,
  subjects,
  initialSubjectId,
  onSaved,
}: SaveToLibraryModalProps) {
  if (!isOpen || !resource) return null;

  return (
    <SaveToLibraryDialogContent
      key={resource.id || resource.title}
      onClose={onClose}
      resource={resource}
      subjects={subjects}
      initialSubjectId={initialSubjectId}
      onSaved={onSaved}
    />
  );
}

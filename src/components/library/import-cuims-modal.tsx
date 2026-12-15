"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  X,
  UploadCloud,
  FileText,
  Loader2,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Trash2,
  ChevronDown,
  ChevronRight,
  Sparkles,
} from "lucide-react";
import type { ImportedSubjectDraft, ParsedSubject, SyllabusParseResponse } from "@/types";
import { getStoredSubjects } from "@/lib/subject-store";
import { extractFileContent } from "@/lib/library/file-extractor";
import { buildImportDrafts, parseSyllabus } from "@/lib/syllabus/parse-syllabus";
import { commitSyllabusImport, type CommitImportResult } from "@/lib/syllabus/import-service";
import { SyllabusEditor } from "@/components/library/syllabus-editor";
import { getApiAuthHeaders } from "@/lib/api-auth-client";
import { useAuth } from "@/components/auth/auth-provider";
import { toast } from "sonner";

interface ImportCuimsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImported?: () => void;
}

type Step = "intro" | "input" | "preview" | "saving" | "done";

const ACCEPTED = ".pdf,.doc,.docx,.txt,.md";

function isAcceptedFile(name: string): boolean {
  return /\.(pdf|doc|docx|txt|md)$/i.test(name);
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve(result.replace(/^data:[^;]+;base64,/, ""));
    };
    reader.onerror = () => reject(new Error("Could not read the file."));
    reader.readAsDataURL(file);
  });
}

export function ImportCuimsModal({ isOpen, onClose, onImported }: ImportCuimsModalProps) {
  const { user } = useAuth();
  const [step, setStep] = useState<Step>("intro");
  const [file, setFile] = useState<File | null>(null);
  const [pastedText, setPastedText] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [drafts, setDrafts] = useState<ImportedSubjectDraft[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState<CommitImportResult | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const reset = useCallback(() => {
    setStep("intro");
    setFile(null);
    setPastedText("");
    setDrafts([]);
    setWarnings([]);
    setError(null);
    setProgress("");
    setResult(null);
    setExpanded({});
    setIsParsing(false);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && step !== "saving") handleClose();
    };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, step]);

  const handleClose = useCallback(() => {
    if (isParsing || step === "saving") return;
    reset();
    onClose();
  }, [isParsing, step, reset, onClose]);

  const selectedCount = useMemo(() => drafts.filter((d) => d.selected).length, [drafts]);

  const handleFiles = useCallback((list: FileList | null) => {
    const next = list?.[0];
    if (!next) return;
    if (!isAcceptedFile(next.name)) {
      setError("Please upload a PDF, DOC/DOCX, TXT or Markdown file.");
      return;
    }
    setError(null);
    setFile(next);
  }, []);

  const structure = useCallback(async (): Promise<void> => {
    setError(null);
    setWarnings([]);
    setIsParsing(true);

    let localText = pastedText.trim();
    let payload: Record<string, unknown> | null = null;

    try {
      if (localText) {
        payload = { filename: "pasted-syllabus.txt", text: localText };
      } else if (file) {
        const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
        if (isPdf) {
          const base64 = await readFileAsBase64(file);
          payload = { filename: file.name, mimeType: "application/pdf", base64 };
        } else {
          const extracted = await extractFileContent(file);
          if (!extracted.isSupported || !extracted.content) {
            setError(extracted.reason || "This file could not be read. Upload a PDF or paste the text.");
            return;
          }
          localText = extracted.content;
          payload = { filename: file.name, text: extracted.content };
        }
      } else {
        setError("Upload a syllabus document or paste the syllabus text first.");
        return;
      }

      let parsed: ParsedSubject[] = [];
      let usedAi = false;
      let nextWarnings: string[] = [];

      try {
        const res = await fetch("/api/syllabus/import/parse", {
          method: "POST",
          headers: await getApiAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(payload),
        });
        const data = (await res.json().catch(() => null)) as SyllabusParseResponse & { error?: string };
        if (!res.ok) throw new Error(data?.error || `Parsing failed (${res.status}).`);
        parsed = Array.isArray(data.subjects) ? data.subjects : [];
        usedAi = Boolean(data.usedAi);
        nextWarnings = Array.isArray(data.warnings) ? data.warnings : [];
        if (!localText && data.text) localText = data.text;
      } catch (apiError) {
        // Guests / offline: fall back to the deterministic client parser.
        if (!localText) throw apiError;
        parsed = parseSyllabus(localText, file?.name.replace(/\.[a-z0-9]+$/i, "") || "Imported Subject");
        nextWarnings = ["Structured with the built-in outline parser."];
      }

      if (!parsed.length) {
        setError("No subjects were detected. Try another file or paste the syllabus text.");
        return;
      }

      const nextDrafts = buildImportDrafts(parsed, getStoredSubjects(), localText);
      setDrafts(nextDrafts);
      setWarnings([
        ...nextWarnings,
        usedAi ? "Subjects were identified automatically — review them below." : "Review the outline below before saving.",
      ]);
      setExpanded(Object.fromEntries(nextDrafts.map((draft) => [draft.id, true])));
      setStep("preview");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not process this syllabus.";
      setError(
        /authentication required|invalid or expired session/i.test(message)
          ? "Sign in to import a PDF, or paste the syllabus text instead."
          : message
      );
    } finally {
      setIsParsing(false);
    }
  }, [file, pastedText]);

  const updateDraft = useCallback((id: string, patch: Partial<ImportedSubjectDraft>) => {
    setDrafts((prev) => prev.map((draft) => (draft.id === id ? { ...draft, ...patch } : draft)));
  }, []);

  const commit = useCallback(async () => {
    if (!selectedCount) {
      setError("Select at least one subject to import.");
      return;
    }
    setError(null);
    setStep("saving");
    try {
      const commitResult = await commitSyllabusImport({
        drafts,
        originalFile: file,
        originalText: pastedText.trim() || undefined,
        userId: user?.id,
        onProgress: setProgress,
      });
      setResult(commitResult);
      setStep("done");
      if (commitResult.createdSubjects + commitResult.updatedSubjects > 0) {
        onImported?.();
        toast.success(
          `Imported ${commitResult.createdSubjects + commitResult.updatedSubjects} subject${commitResult.createdSubjects + commitResult.updatedSubjects === 1 ? "" : "s"}.`
        );
      }
      if (commitResult.failures.length) {
        toast.error(`${commitResult.failures.length} subject(s) could not be fully saved.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed. Please try again.");
      setStep("preview");
    }
  }, [drafts, file, pastedText, selectedCount, user?.id, onImported]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-backdrop-in"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-cuims-title"
    >
      <div
        className="relative w-full max-w-2xl max-h-[90vh] bg-[#181818] border border-[#262626] rounded-[10px] overflow-hidden flex flex-col shadow-2xl animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-[#242424] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <img
              src="/cuims-logo.png"
              alt=""
              aria-hidden="true"
              className="w-6 h-6 rounded-[6px] object-contain shrink-0"
            />
            <div>
              <h2 id="import-cuims-title" className="text-[15px] sm:text-[16px] font-semibold text-[#E5E5E5] leading-tight">
                Import Subjects from CUIMS
              </h2>
              <p className="text-[12px] text-[#737373] mt-0.5">
                Bring your official syllabus into Comega — no passwords needed
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            disabled={step === "saving"}
            className="w-7 h-7 rounded-[7px] bg-white/[0.04] text-[#9CA3AF] hover:text-white flex items-center justify-center transition-colors disabled:opacity-40"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {error && (
            <div className="flex items-start gap-2 p-2.5 rounded-[8px] bg-[#E05252]/10 border border-[#E05252]/20 text-[#E05252] text-[12px]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {step === "intro" && (
            <div className="space-y-3.5">
              <div className="flex items-start gap-2.5 p-3 rounded-[10px] bg-[#579BFF]/[0.06] border border-[#579BFF]/20">
                <ShieldCheck className="w-4 h-4 text-[#579BFF] shrink-0 mt-0.5" />
                <p className="text-[12px] text-[#C7CBD1] leading-relaxed">
                  Comega never logs into CUIMS and never asks for your CUIMS password. You download the
                  syllabus yourself and upload it here.
                </p>
              </div>

              <div className="rounded-[10px] border border-[#262626] bg-[#141414] p-3.5">
                <p className="text-[13px] font-medium text-[#E5E5E5] mb-2.5">How to download your syllabus</p>
                <ol className="space-y-2 text-[12px] text-[#A1A1AA] leading-relaxed">
                  <li className="flex gap-2">
                    <span className="text-[#579BFF] font-medium">1.</span> Sign in to CUIMS at{" "}
                    <span className="text-[#C7CBD1]">students.cuchd.in</span> in your browser.
                  </li>
                  <li className="flex gap-2">
                    <span className="text-[#579BFF] font-medium">2.</span> Open your course / syllabus section.
                  </li>
                  <li className="flex gap-2">
                    <span className="text-[#579BFF] font-medium">3.</span> Download the syllabus (PDF), or select and
                    copy the syllabus text.
                  </li>
                  <li className="flex gap-2">
                    <span className="text-[#579BFF] font-medium">4.</span> Upload the file or paste the text below.
                  </li>
                </ol>
              </div>
            </div>
          )}

          {step === "input" && (
            <div className="space-y-3.5">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  handleFiles(e.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`p-5 rounded-[10px] border border-dashed text-center cursor-pointer transition-all duration-200 ${
                  isDragging
                    ? "bg-[#579BFF]/10 border-[#579BFF]/70"
                    : "bg-[#161616] border-[#282828] hover:border-[#383838] hover:bg-[#191919]"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPTED}
                  onChange={(e) => handleFiles(e.target.files)}
                  className="hidden"
                />
                <div className="w-9 h-9 rounded-[8px] bg-[#579BFF]/10 text-[#579BFF] flex items-center justify-center mx-auto mb-2 border border-[#579BFF]/20">
                  <UploadCloud className="w-4 h-4" />
                </div>
                <p className="text-[13px] font-medium text-[#E5E5E5]">
                  Upload your CUIMS syllabus (PDF, DOC/DOCX, TXT)
                </p>
                <p className="text-[11px] text-[#737373] mt-0.5">Click to browse or drop the file here</p>
              </div>

              {file && (
                <div className="flex items-center justify-between p-2.5 rounded-[8px] bg-[#141414] border border-[#242424]">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-4 h-4 text-[#579BFF] shrink-0" />
                    <span className="text-[12px] text-[#E5E5E5] truncate">{file.name}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFile(null)}
                    className="p-1 rounded text-[#737373] hover:text-[#E05252] hover:bg-[#E05252]/10 transition-colors"
                    aria-label="Remove file"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-[#262626]" />
                <span className="text-[11px] text-[#737373]">OR PASTE TEXT</span>
                <div className="h-px flex-1 bg-[#262626]" />
              </div>

              <textarea
                rows={6}
                value={pastedText}
                onChange={(e) => {
                  setPastedText(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Paste your syllabus text here (subjects, codes, units and topics)…"
                className="w-full px-3 py-2 rounded-[8px] bg-[#141414] border border-[#262626] focus:border-[#383838] text-[13px] text-[#E5E5E5] placeholder:text-[#525252] focus:outline-none transition-all duration-200 resize-none"
              />
            </div>
          )}

          {step === "preview" && (
            <div className="space-y-3">
              {warnings.map((warning) => (
                <div
                  key={warning}
                  className="flex items-start gap-2 p-2.5 rounded-[8px] bg-[#E8C65A]/10 border border-[#E8C65A]/20 text-[#E8C65A] text-[12px]"
                >
                  <Sparkles className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{warning}</span>
                </div>
              ))}

              <div className="flex items-center justify-between">
                <p className="text-[13px] text-[#E5E5E5] font-medium">
                  {drafts.length} subject{drafts.length === 1 ? "" : "s"} detected
                </p>
                <span className="text-[11px] text-[#737373]">{selectedCount} selected</span>
              </div>

              <div className="space-y-2.5">
                {drafts.map((draft) => (
                  <div key={draft.id} className="rounded-[10px] border border-[#262626] bg-[#161616] p-3 space-y-2.5">
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={draft.selected}
                        onChange={(e) => updateDraft(draft.id, { selected: e.target.checked })}
                        className="mt-1 w-4 h-4 rounded border-[#333] bg-[#141414] accent-[#579BFF]"
                        aria-label={`Select ${draft.title}`}
                      />
                      <div className="flex-1 space-y-2">
                        <input
                          type="text"
                          value={draft.title}
                          onChange={(e) => updateDraft(draft.id, { title: e.target.value })}
                          placeholder="Subject name"
                          className="w-full px-2.5 py-1.5 rounded-[8px] bg-[#141414] border border-[#262626] focus:border-[#383838] text-[13px] font-medium text-[#E5E5E5] focus:outline-none"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={draft.code ?? ""}
                            onChange={(e) => updateDraft(draft.id, { code: e.target.value })}
                            placeholder="Subject code"
                            className="w-full px-2.5 py-1.5 rounded-[8px] bg-[#141414] border border-[#262626] focus:border-[#383838] text-[12px] text-[#E5E5E5] placeholder:text-[#525252] focus:outline-none"
                          />
                          <input
                            type="text"
                            value={draft.semester ?? ""}
                            onChange={(e) => updateDraft(draft.id, { semester: e.target.value })}
                            placeholder="Semester"
                            className="w-full px-2.5 py-1.5 rounded-[8px] bg-[#141414] border border-[#262626] focus:border-[#383838] text-[12px] text-[#E5E5E5] placeholder:text-[#525252] focus:outline-none"
                          />
                        </div>
                      </div>
                      <span
                        className={`shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded-[4px] border ${
                          draft.action === "update"
                            ? "bg-[#E8C65A]/10 text-[#E8C65A] border-[#E8C65A]/20"
                            : "bg-[#55C98A]/10 text-[#55C98A] border-[#55C98A]/20"
                        }`}
                      >
                        {draft.action === "update" ? "UPDATE" : "NEW"}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpanded((prev) => ({ ...prev, [draft.id]: !prev[draft.id] }))}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A1A1AA] hover:text-[#E5E5E5] transition-colors"
                    >
                      {expanded[draft.id] ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                      {draft.units.length} unit{draft.units.length === 1 ? "" : "s"} · edit outline
                    </button>

                    {expanded[draft.id] && (
                      <SyllabusEditor
                        units={draft.units}
                        onChange={(units) => updateDraft(draft.id, { units })}
                        compact
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === "saving" && (
            <div className="flex flex-col items-center justify-center py-14 text-center">
              <Loader2 className="w-6 h-6 text-[#579BFF] animate-spin mb-3" />
              <p className="text-[13px] text-[#E5E5E5] font-medium">Importing your syllabus…</p>
              <p className="text-[12px] text-[#737373] mt-1">{progress || "Preparing subjects and indexing files…"}</p>
            </div>
          )}

          {step === "done" && result && (
            <div className="space-y-3">
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <CheckCircle2 className="w-9 h-9 text-[#55C98A] mb-3" />
                <p className="text-[15px] font-semibold text-[#E5E5E5]">Import complete</p>
                <p className="text-[12px] text-[#A1A1AA] mt-1">
                  {result.createdSubjects} new · {result.updatedSubjects} updated · {result.documentsSaved} file
                  {result.documentsSaved === 1 ? "" : "s"} saved
                </p>
                <p className="text-[12px] text-[#737373] mt-1">
                  {result.originalPreserved ? "Original document preserved." : "Original document was not stored."}
                </p>
              </div>
              {result.failures.length > 0 && (
                <div className="rounded-[8px] border border-[#E05252]/20 bg-[#E05252]/10 p-2.5 text-[12px] text-[#E05252] space-y-1">
                  {result.failures.map((failure) => (
                    <p key={failure}>{failure}</p>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3.5 border-t border-[#242424] flex items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-[#737373]">
            {step === "intro" && "Manual download · student-initiated"}
            {step === "input" && "PDF, DOC/DOCX, TXT or pasted text"}
            {step === "preview" && `${selectedCount} of ${drafts.length} selected`}
          </span>

          <div className="flex items-center gap-2">
            {step === "intro" && (
              <>
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-3.5 py-1.5 rounded-[10px] text-[13px] font-medium text-[#737373] hover:text-[#E5E5E5] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => setStep("input")}
                  className="px-3.5 py-1.5 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[13px] font-medium text-[#121212] shadow-sm transition-all active:scale-95"
                >
                  Continue
                </button>
              </>
            )}

            {step === "input" && (
              <>
                <button
                  type="button"
                  onClick={() => setStep("intro")}
                  className="px-3.5 py-1.5 rounded-[10px] text-[13px] font-medium text-[#737373] hover:text-[#E5E5E5] transition-colors"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={structure}
                  disabled={isParsing || (!file && !pastedText.trim())}
                  className="px-3.5 py-1.5 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[13px] font-medium text-[#121212] shadow-sm transition-all disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 flex items-center gap-1.5"
                >
                  {isParsing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  {isParsing ? "Analysing…" : "Extract Subjects"}
                </button>
              </>
            )}

            {step === "preview" && (
              <>
                <button
                  type="button"
                  onClick={() => setStep("input")}
                  className="px-3.5 py-1.5 rounded-[10px] text-[13px] font-medium text-[#737373] hover:text-[#E5E5E5] transition-colors"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={commit}
                  disabled={!selectedCount}
                  className="px-3.5 py-1.5 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[13px] font-medium text-[#121212] shadow-sm transition-all disabled:opacity-40 disabled:cursor-not-allowed active:scale-95"
                >
                  Save {selectedCount} subject{selectedCount === 1 ? "" : "s"}
                </button>
              </>
            )}

            {step === "done" && (
              <button
                type="button"
                onClick={handleClose}
                className="px-3.5 py-1.5 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[13px] font-medium text-[#121212] shadow-sm transition-all active:scale-95"
              >
                Done
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

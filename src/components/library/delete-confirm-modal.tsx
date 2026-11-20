"use client";

import { useEffect, useState, useCallback, memo } from "react";
import { AlertTriangle, Trash2, X, Loader2 } from "lucide-react";

interface DeleteConfirmModalProps {
  isOpen: boolean;
  title?: string;
  itemName: string;
  itemType?: string;
  description?: string;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}

export const DeleteConfirmModal = memo(function DeleteConfirmModal({
  isOpen,
  title = "Delete Item",
  itemName,
  itemType = "item",
  description,
  onConfirm,
  onClose,
}: DeleteConfirmModalProps) {
  const [isClosing, setIsClosing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleClose = useCallback(() => {
    if (isSubmitting) return;
    setIsClosing(true);
    const timer = setTimeout(() => {
      setIsClosing(false);
      onClose();
    }, 200);
    return () => clearTimeout(timer);
  }, [isSubmitting, onClose]);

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

  const handleConfirm = async () => {
    try {
      setIsSubmitting(true);
      await onConfirm();
      setIsClosing(true);
      setTimeout(() => {
        setIsClosing(false);
        setIsSubmitting(false);
        onClose();
      }, 180);
    } catch {
      setIsSubmitting(false);
    }
  };

  if (!isOpen && !isClosing) return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm ${
        isClosing ? "animate-backdrop-out" : "animate-backdrop-in"
      }`}
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-dialog-title"
    >
      <div
        className={`relative w-full max-w-sm bg-[#181818] border border-[#262626] rounded-[12px] p-5 shadow-2xl flex flex-col gap-4 ${
          isClosing ? "animate-modal-out" : "animate-modal-in"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="w-9 h-9 rounded-[10px] bg-[#E05252]/10 border border-[#E05252]/20 text-[#E05252] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </div>

          <button
            onClick={handleClose}
            disabled={isSubmitting}
            className="w-7 h-7 rounded-[7px] bg-white/[0.04] text-[#A1A1AA] hover:text-white flex items-center justify-center transition-colors shrink-0"
            aria-label="Cancel delete"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div>
          <h2
            id="delete-dialog-title"
            className="text-[15px] sm:text-[16px] font-semibold text-[#E5E5E5] leading-snug"
          >
            {title}
          </h2>
          <p className="text-[13px] text-[#A1A1AA] mt-1.5 leading-relaxed font-normal">
            {description ? (
              <>
                Are you sure you want to remove{" "}
                <span className="text-white font-medium break-all">&ldquo;{itemName}&rdquo;</span>?{" "}
                {description}
              </>
            ) : (
              <>
                Are you sure you want to remove{" "}
                <span className="text-white font-medium break-all">&ldquo;{itemName}&rdquo;</span>?{" "}
                This {itemType} will be permanently removed.
              </>
            )}
          </p>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={handleClose}
            disabled={isSubmitting}
            className="px-3.5 py-1.5 rounded-[10px] text-[13px] font-medium text-[#A1A1AA] hover:text-[#E5E5E5] hover:bg-white/[0.04] transition-colors"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={handleConfirm}
            disabled={isSubmitting}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[10px] bg-[#E05252] hover:bg-[#E05252]/90 text-white text-[13px] font-medium shadow-sm transition-all active:scale-95 disabled:opacity-50"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Removing...</span>
              </>
            ) : (
              <>
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
});

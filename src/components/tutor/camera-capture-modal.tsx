"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Camera, CameraOff, RotateCcw, SwitchCamera, X } from "lucide-react";

interface CameraCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Fires with a JPEG data URL of the captured photo. */
  onCapture: (dataUrl: string) => void;
}

type CameraState = "starting" | "live" | "preview" | "error";

/**
 * In-browser camera capture. The stream is only ever used locally to paint a
 * frame onto a canvas — nothing is uploaded by this component.
 */
export function CameraCaptureModal({ isOpen, onClose, onCapture }: CameraCaptureModalProps) {
  const reduceMotion = useReducedMotion();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [state, setState] = useState<CameraState>("starting");
  const [error, setError] = useState<string>("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [facing, setFacing] = useState<"user" | "environment">("environment");

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const startCamera = useCallback(async () => {
    stopStream();
    setPhoto(null);
    setError("");
    setState("starting");

    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera is not available in this browser.");
      setState("error");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stopStream();
        setError("Camera preview could not be started.");
        setState("error");
        return;
      }
      video.srcObject = stream;
      await video.play().catch(() => undefined);
      setState("live");
    } catch (err) {
      stopStream();
      const name = err instanceof DOMException ? err.name : "";
      setError(
        name === "NotAllowedError"
          ? "Camera permission was denied. Allow camera access in your browser settings, then try again."
          : name === "NotFoundError"
            ? "No camera was found on this device."
            : "Could not start the camera. Please try again."
      );
      setState("error");
    }
  }, [facing, stopStream]);

  useEffect(() => {
    if (!isOpen) return;
    void startCamera();
    return () => stopStream();
    // `startCamera` already depends on facing; reopening restarts the stream.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, startCamera]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  const capture = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const maxSide = 1600;
    const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) return;
    // Mirror selfies so the captured photo matches what the student sees.
    if (facing === "user") {
      context.translate(canvas.width, 0);
      context.scale(-1, 1);
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    setPhoto(canvas.toDataURL("image/jpeg", 0.85));
    setState("preview");
    stopStream();
  }, [facing, stopStream]);

  const usePhoto = useCallback(() => {
    if (!photo) return;
    onCapture(photo);
    onClose();
  }, [photo, onCapture, onClose]);

  const flip = useCallback(() => {
    setFacing((current) => (current === "user" ? "environment" : "user"));
  }, []);

  const transition = reduceMotion
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 360, damping: 30 };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.2 }}
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="Take a photo"
        >
          <motion.div
            className="relative w-full max-w-[480px] max-h-[94dvh] overflow-y-auto rounded-[24px] border border-white/[0.12] bg-[#141416] shadow-2xl shadow-black/60"
            initial={{ opacity: 0, scale: 0.94, y: 24 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 16 }}
            transition={transition}
            onClick={(event) => event.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-white/[0.07]">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-[#579BFF]/15 text-[#8FC0FF]">
                  <Camera className="h-[18px] w-[18px]" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h3 className="truncate text-[14px] font-semibold text-[#E5E7EB]">Take a photo</h3>
                  <p className="truncate text-[11px] text-[#8E8E9E]">
                    {state === "preview" ? "Looks good? Add it to your chat" : "Capture notes, questions or a whiteboard"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close camera"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[#A1A1AA] transition-colors hover:bg-white/[0.08] hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Viewport */}
            <div className="relative aspect-[4/3] w-full overflow-hidden bg-black sm:aspect-video">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className={`h-full w-full object-cover ${facing === "user" ? "-scale-x-100" : ""} ${
                  state === "live" ? "opacity-100" : "opacity-0"
                } transition-opacity duration-300`}
              />

              {photo && (
                <img src={photo} alt="Captured photo preview" className="absolute inset-0 h-full w-full object-contain" />
              )}

              {state === "starting" && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-[#9CA3AF]">
                  <span className="h-6 w-6 animate-spin rounded-full border-2 border-white/20 border-t-[#579BFF]" />
                  <span className="text-[12px]">Starting camera…</span>
                </div>
              )}

              {state === "error" && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
                  <CameraOff className="h-7 w-7 text-[#71717A]" aria-hidden="true" />
                  <p className="max-w-[280px] text-[12px] leading-relaxed text-[#A1A1AA]">{error}</p>
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className="rounded-[9px] border border-white/[0.12] bg-white/[0.06] px-3 py-2 text-[12px] font-medium text-[#E5E7EB] transition-colors hover:bg-white/[0.1]"
                  >
                    Try again
                  </button>
                </div>
              )}

              {/* Live-view corner hint */}
              {state === "live" && (
                <div className="pointer-events-none absolute left-3 top-3 rounded-full bg-black/50 px-2.5 py-1 text-[10px] font-medium text-white/80 backdrop-blur-sm">
                  {facing === "user" ? "Front camera" : "Back camera"}
                </div>
              )}
            </div>

            {/* Controls */}
            <div className="flex items-center justify-between gap-2 px-4 py-3.5">
              {state === "preview" ? (
                <>
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-white/[0.1] bg-white/[0.04] px-3 text-[12px] font-medium text-[#D4D4D8] transition-colors hover:bg-white/[0.08]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Retake
                  </button>
                  <button
                    type="button"
                    onClick={usePhoto}
                    className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-[#E5E5E5] px-4 text-[12px] font-semibold text-[#121212] transition-colors hover:bg-white active:scale-[0.98]"
                  >
                    Add to chat
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={flip}
                    disabled={state !== "live"}
                    aria-label="Switch camera"
                    className="grid h-10 w-10 place-items-center rounded-full border border-white/[0.1] bg-white/[0.04] text-[#D4D4D8] transition-colors hover:bg-white/[0.08] disabled:opacity-40"
                  >
                    <SwitchCamera className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={capture}
                    disabled={state !== "live"}
                    aria-label="Take photo"
                    className="relative grid h-16 w-16 place-items-center rounded-full border-[3px] border-white/80 transition-all duration-200 active:scale-95 disabled:opacity-40"
                  >
                    <span className="h-12 w-12 rounded-full bg-white shadow-[0_0_20px_rgba(255,255,255,0.35)]" />
                  </button>
                  <span className="w-10" aria-hidden="true" />
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

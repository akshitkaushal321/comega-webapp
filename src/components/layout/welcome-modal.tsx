"use client";

import { X } from "lucide-react";
import Image from "next/image";

export function WelcomeModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pt-[calc(16px+env(safe-area-inset-top))] pb-[calc(16px+env(safe-area-inset-bottom))] bg-black/80 backdrop-blur-md animate-fade-in">
      <div className="relative w-full max-w-[390px] max-h-[92dvh] overflow-y-auto bg-[#0A0A0F] border border-[#272733] rounded-[24px] sm:rounded-[32px] flex flex-col p-5 sm:p-6 shadow-2xl shadow-purple-950/60 text-center">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-3 right-3 z-20 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Hero area: Real Comega Logo large + atmospheric glow */}
        <div className="relative w-full min-h-[140px] sm:min-h-[190px] flex flex-col items-center justify-center overflow-hidden gap-3 shrink-0">
          {/* Soft purple glow behind logo */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="w-64 h-64 rounded-full blur-[80px] bg-purple-600/30" />
          </div>

          {/* Large Comega Purple Icon */}
          <div className="relative z-10 w-20 h-20 flex items-center justify-center">
            <Image
              src="/brand/comega-new-icon.svg"
              alt="Comega"
              width={80}
              height={80}
              className="w-16 h-16 object-contain drop-shadow-[0_0_24px_rgba(103,54,245,0.7)]"
              priority
            />
          </div>

          {/* Wordmark below icon */}
          <span className="relative z-10 text-2xl font-semibold tracking-tight text-white">
            Comega
          </span>
        </div>

        {/* Text Section */}
        <div className="space-y-2 px-2">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">Welcome</h2>
          <p className="text-sm text-[#9B9BAA] leading-relaxed">
            Your personal AI study assistant for college
          </p>
        </div>

        {/* Actions */}
        <div className="space-y-3 pt-4">
          <button
            onClick={onClose}
            className="w-full py-3.5 px-4 rounded-full bg-[#13131A] hover:bg-[#1A1A24] border border-[#272733] hover:border-[#8B5CF6]/50 text-white text-sm font-medium flex items-center justify-center gap-3 transition-all active:scale-[0.98]"
          >
            {/* Google Icon */}
            <svg className="w-4 h-4" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.17 0 9.97 0 12s.45 3.83 1.25 5.42l4.03-3.15Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98Z"
              />
            </svg>
            Continue with Google
          </button>

          <button
            onClick={onClose}
            className="w-full py-3.5 px-4 rounded-full bg-[#13131A] hover:bg-[#1A1A24] border border-[#272733] hover:border-[#8B5CF6]/50 text-white text-sm font-medium transition-all active:scale-[0.98]"
          >
            Continue with Email
          </button>

          <button
            onClick={onClose}
            className="text-xs text-[#9B9BAA] hover:text-white py-1 transition-colors"
          >
            Skip for now
          </button>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-center gap-6 text-[11px] text-[#646473] pt-2">
          <span className="hover:text-[#9B9BAA] cursor-pointer">Privacy Policy</span>
          <span>•</span>
          <span className="hover:text-[#9B9BAA] cursor-pointer">Terms of Service</span>
        </div>
      </div>
    </div>
  );
}

import Link from "next/link";
import { Navbar } from "@/components/navbar";

export default function PrivacyPage() {
  return (
    <main className="comega-site min-h-screen bg-background text-foreground">
      <Navbar />
      <section className="mx-auto max-w-[760px] px-5 pb-24 pt-40 sm:px-8">
        <h1 className="text-[34px] font-semibold tracking-[-0.03em] text-white sm:text-[44px]">Privacy Policy</h1>
        <p className="mt-4 text-[15px] leading-relaxed text-[#9CA3AF]">
          Comega stores your subjects, study materials, and conversations so your learning stays connected across sessions.
        </p>
        <div className="mt-10 space-y-8 text-[15px] leading-relaxed text-[#D4D4D8]">
          <div>
            <h2 className="text-[19px] font-semibold text-white">Your data</h2>
            <p className="mt-2 text-[#9CA3AF]">
              When you sign in, your profile and learning data are stored in Supabase and protected by row-level security. In guest mode, preferences and local study data are kept in your browser.
            </p>
          </div>
          <div>
            <h2 className="text-[19px] font-semibold text-white">Control and export</h2>
            <p className="mt-2 text-[#9CA3AF]">
              You can export your study data as JSON or clear your chat history at any time from Settings → Privacy &amp; Data.
            </p>
          </div>
          <div>
            <h2 className="text-[19px] font-semibold text-white">Questions</h2>
            <p className="mt-2 text-[#9CA3AF]">
              Use Settings → Help &amp; Support to contact us about your data or to request its removal.
            </p>
          </div>
        </div>
        <Link href="/settings" className="mt-12 inline-flex rounded-[12px] border border-white/15 px-5 py-3 text-[14px] font-medium text-white transition-colors hover:bg-white/[0.06]">
          Back to Settings
        </Link>
      </section>
    </main>
  );
}

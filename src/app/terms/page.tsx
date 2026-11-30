import Link from "next/link";
import { Navbar } from "@/components/navbar";

export default function TermsPage() {
  return (
    <main className="comega-site min-h-screen bg-background text-foreground">
      <Navbar />
      <section className="mx-auto max-w-[760px] px-5 pb-24 pt-40 sm:px-8">
        <h1 className="text-[34px] font-semibold tracking-[-0.03em] text-white sm:text-[44px]">Terms of Service</h1>
        <p className="mt-4 text-[15px] leading-relaxed text-[#9CA3AF]">
          Comega is a personal learning space for studying with your own materials. Please use it responsibly and keep your account credentials private.
        </p>
        <div className="mt-10 space-y-8 text-[15px] leading-relaxed text-[#D4D4D8]">
          <div>
            <h2 className="text-[19px] font-semibold text-white">Use of the service</h2>
            <p className="mt-2 text-[#9CA3AF]">
              You are responsible for the materials you add and the questions you ask. AI responses are study aids and should be verified against your sources.
            </p>
          </div>
          <div>
            <h2 className="text-[19px] font-semibold text-white">Availability</h2>
            <p className="mt-2 text-[#9CA3AF]">
              Features may change as Comega develops. Pricing and plan details are shared before access opens.
            </p>
          </div>
          <div>
            <h2 className="text-[19px] font-semibold text-white">Contact</h2>
            <p className="mt-2 text-[#9CA3AF]">
              Reach us through Settings → Help &amp; Support if you have a question about these terms.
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

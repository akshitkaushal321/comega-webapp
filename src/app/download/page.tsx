"use client";

import { useEffect, useState, type CSSProperties, type SVGProps } from "react";
import Link from "next/link";
import {
  AppWindow,
  ArrowDownRight,
  Check,
  Download,
  Sparkles,
} from "lucide-react";
import { Navbar } from "@/components/navbar";

const logo = "/brand/comega-new-lockup.svg";

const platforms = [
  {
    label: "WINDOWS",
    title: "Comega for Windows",
    description: "A focused study window for your materials, tutor, and progress.",
    meta: ["Windows 10 or 11", "Same account as the web app"],
    mark: WindowsMark,
    buttonLabel: "Download for Windows",
    accent: "oklch(0.66 0.19 252)",
  },
  {
    label: "ANDROID",
    title: "Comega for Android",
    description: "Your subjects and tutor close at hand, wherever you study.",
    meta: ["Android 10 or later", "Same account as the web app"],
    mark: AndroidMark,
    buttonLabel: "Download for Android",
    accent: "oklch(0.7 0.18 340)",
  },
];

export default function DownloadPage() {
  const [scrollProgress, setScrollProgress] = useState(0);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("js-ready");

    const updateScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setScrollProgress(max > 0 ? (window.scrollY / max) * 100 : 0);
    };
    updateScroll();
    window.addEventListener("scroll", updateScroll, { passive: true });
    window.addEventListener("resize", updateScroll);

    const targets = document.querySelectorAll<HTMLElement>("[data-reveal]");
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.06 },
    );
    targets.forEach((target, index) => {
      target.setAttribute("data-reveal", "");
      target.style.setProperty("--reveal-delay", `${(index % 4) * 85}ms`);
      observer.observe(target);
    });

    return () => {
      root.classList.remove("js-ready");
      window.removeEventListener("scroll", updateScroll);
      window.removeEventListener("resize", updateScroll);
      observer.disconnect();
      targets.forEach((target) => target.removeAttribute("data-reveal"));
    };
  }, []);

  return (
    <main className="comega-site min-h-screen overflow-hidden bg-background text-foreground">
      <div className="scroll-progress" style={{ "--progress": `${scrollProgress}%` } as CSSProperties} aria-hidden="true" />
      <Navbar />

      <section id="platforms" className="site-hero section-rule">
        <div className="hero-grid" aria-hidden="true" />
        <div className="relative mx-auto max-w-[1240px] px-5 pb-14 pt-24 sm:px-8 sm:pb-16 sm:pt-28 lg:pt-32">
          <div className="hero-copy">
            <h1 data-reveal>Take your learning <span>with you.</span></h1>
            <p className="hero-description" data-reveal>
              Comega is coming to Windows and Android — the same connected learning space, wherever you study.
            </p>
          </div>

          <div className="download-grid">
            {platforms.map((platform) => {
              const Mark = platform.mark;
              return (
                <article
                  className="download-card"
                  key={platform.title}
                  style={{ "--platform-accent": platform.accent } as CSSProperties}
                  data-reveal
                >
                  <div className="download-card-top">
                    <span className="download-platform-mark"><Mark /></span>
                    <span className="download-status">COMING SOON</span>
                  </div>
                  <div className="download-card-body">
                    <div className="eyebrow"><span className="eyebrow-mark" /> {platform.label}</div>
                    <h3>{platform.title}</h3>
                    <p>{platform.description}</p>
                  </div>
                  <div className="download-meta">
                    {platform.meta.map((item) => (
                      <span key={item}>
                        <span className="download-meta-check"><Check aria-hidden="true" /></span>
                        {item}
                      </span>
                    ))}
                  </div>
                  <div className="download-card-footer">
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="site-button site-button-light download-button text-sm"
                    >
                      <Mark aria-hidden="true" className="download-button-platform" />
                      <span className="download-button-label">{platform.buttonLabel}</span>
                      <span className="download-button-arrow-wrap">
                        <ArrowDownRight aria-hidden="true" className="download-button-arrow" />
                      </span>
                    </button>
                    <span className="download-fine">Build not available yet</span>
                  </div>
                </article>
              );
            })}
          </div>

          <p className="download-note" data-reveal>
            Downloads aren&apos;t open yet. These buttons will activate here as each build becomes available.
          </p>
        </div>
      </section>

      <section className="download-section site-section section-band">
        <div className="mx-auto max-w-[1240px] px-5 sm:px-8">
          <div className="section-intro" data-reveal>
            <div className="eyebrow"><span className="eyebrow-mark" /> SETUP, SIMPLY</div>
            <h2>Install once. <span>Keep learning.</span></h2>
            <p>Getting started takes a moment, and everything you already study stays with you.</p>
          </div>
          <div className="download-steps steps-grid">
            <DownloadStep number="01" icon={Download} title="Get the app" text="When your platform is ready, grab the build from this page." />
            <DownloadStep number="02" icon={AppWindow} title="Install and open" text="Follow the standard install flow for Android or Windows. Nothing else to configure." />
            <DownloadStep number="03" icon={Sparkles} title="Sign in and continue" text="Use the same Comega account as the web app. Your subjects and progress come along." />
          </div>
          <div className="download-requirements" data-reveal>
            <span>Android 10 or later</span>
            <span>Windows 10 or 11</span>
            <span>One account across devices</span>
          </div>
        </div>
      </section>

      <footer className="site-footer">
        <div className="mx-auto flex max-w-[1240px] flex-col gap-7 px-5 py-8 sm:px-8 md:flex-row md:items-center md:justify-between">
          <Link href="/" aria-label="Comega home"><img src={logo} alt="Comega" className="h-7 w-auto" /></Link>
          <p>Learning, understood as a whole.</p>
          <nav aria-label="Footer navigation" className="flex flex-wrap gap-x-6 gap-y-3">
            <Link href="/#product">Product</Link><Link href="/#about">About</Link><Link href="/#pricing">Pricing</Link>
          </nav>
          <span className="footer-copyright">© Comega</span>
        </div>
      </footer>
    </main>
  );
}

function DownloadStep({ number, icon: Icon, title, text }: { number: string; icon: typeof Download; title: string; text: string }) {
  return (
    <article className="step-item" data-reveal>
      <div className="step-top"><Icon aria-hidden="true" /><span>{number}</span></div>
      <h3>{title}</h3>
      <p>{text}</p>
    </article>
  );
}

function AndroidMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" {...props}>
      <path d="M8 12.5h16v9.8a3.2 3.2 0 0 1-3.2 3.2H11.2A3.2 3.2 0 0 1 8 22.3v-9.8Z" stroke="currentColor" strokeWidth="1.7" />
      <path d="M10.5 12.5V9.7M21.5 12.5V9.7M9.8 9.1 11 6.6M22.2 9.1 21 6.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="12.8" cy="18" r="1.15" fill="currentColor" />
      <circle cx="19.2" cy="18" r="1.15" fill="currentColor" />
    </svg>
  );
}

function WindowsMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 32 32" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M4 6.6 14.4 5.1v10.1H4V6.6Z" />
      <path d="M16.3 4.8 28 3.2v12H16.3V4.8Z" />
      <path d="M4 16.8h10.4V26.9L4 25.4v-8.6Z" />
      <path d="M16.3 16.8H28V28.8l-11.7-1.6v-10.4Z" />
    </svg>
  );
}

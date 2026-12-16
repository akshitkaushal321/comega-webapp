"use client";

import { useEffect, type SVGProps } from "react";
import Link from "next/link";
import { AppWindow, ArrowDownRight, Check, Download, Sparkles } from "lucide-react";
import { HeroTogetherCanvas } from "@/components/marketing/hero-together-canvas";

const platforms = [
  {
    id: "windows",
    label: "WINDOWS",
    badge: "v1.0.7 · 116.3 MB",
    title: "Comega for Windows",
    description: "A focused study window for your materials, tutor, and progress.",
    meta: [
      "Windows 10 or 11 (64-bit)",
      "Version 1.0.7 · 116.3 MB (.exe)",
      "Same account as the web app",
    ],
    mark: WindowsMark,
    buttonLabel: "Download for Windows",
    downloadUrl:
      "https://github.com/akshitkaushal321/comega-webapp/releases/download/v1.0.7/Comega.Setup.1.0.7.exe",
    fileName: "Comega.Setup.1.0.7.exe",
    hint: "Windows Installer (.exe) · 116.3 MB",
  },
  {
    id: "android",
    label: "ANDROID",
    badge: "v1.3.0 · 22.7 MB",
    title: "Comega for Android",
    description: "Your subjects and tutor close at hand, wherever you study.",
    meta: [
      "Android 10 or later",
      "Version 1.3.0 · 22.7 MB (.apk)",
      "Same account as the web app",
    ],
    mark: AndroidMark,
    buttonLabel: "Download for Android",
    downloadUrl:
      "https://github.com/akshitkaushal321/comega-webapp/releases/download/v1.0.7/app-release.apk",
    fileName: "app-release.apk",
    hint: "Android Release (.apk) · 22.7 MB",
  },
] as const;

export function DownloadClient() {
  useEffect(() => {
    const host = window.location.hostname;
    if (host !== "localhost" && host !== "127.0.0.1" && host !== "::1") return;
    document
      .querySelectorAll<HTMLAnchorElement>(
        'a[href^="https://comega.online/"], a[href^="https://www.comega.online/"]',
      )
      .forEach((a) => {
        const url = new URL(a.href);
        a.href = `${url.pathname}${url.search}${url.hash}`;
      });
  }, []);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    document.documentElement.classList.add("js");

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.06 },
    );
    document.querySelectorAll(".rv").forEach((el) => io.observe(el));

    return () => {
      io.disconnect();
      document.documentElement.classList.remove("js");
    };
  }, []);

  return (
    <div id="top" className="landing-page download-page">
      <nav aria-label="Main">
        <Link href="/" aria-label="Comega home">
          <img
            src="/brand/comega-new-lockup.svg"
            alt="Comega"
            onError={(e) => {
              e.currentTarget.outerHTML = "<b>Comega</b>";
            }}
          />
        </Link>
        <div>
          <Link href="/#product">Product</Link>
          <Link href="/#how">How it works</Link>
          <Link href="/#about">About</Link>
          <Link href="/#pricing">Pricing</Link>
        </div>
        <Link className="btn" href="#platforms" aria-current="page">
          Download
        </Link>
      </nav>

      <section id="platforms" className="hero mid download-hero">
        <HeroTogetherCanvas />
        <div className="orb" />
        <div className="download-orb-secondary" aria-hidden="true" />

        <h1>
          Take your learning
          <br />
          <span>with you.</span>
        </h1>
        <p className="lead">
          Download Comega for Windows and Android — the same connected learning space, wherever you study.
        </p>

        <div className="download-cards">
          {platforms.map((platform) => {
            const Mark = platform.mark;
            return (
              <article
                key={platform.id}
                className="download-card"
                data-platform={platform.id}
              >
                <div className="download-card-head">
                  <span className="download-icon-box">
                    <Mark />
                  </span>
                  <span className="download-badge">
                    <span className="download-badge-dot" aria-hidden="true" />
                    {platform.badge}
                  </span>
                </div>

                <div className="download-card-body">
                  <div className="download-platform-label">{platform.label}</div>
                  <h3>{platform.title}</h3>
                  <p>{platform.description}</p>
                </div>

                <div className="download-specs">
                  {platform.meta.map((item) => (
                    <div key={item} className="download-spec-row">
                      <span className="download-spec-check" aria-hidden="true">
                        <Check />
                      </span>
                      <span>{item}</span>
                    </div>
                  ))}
                </div>

                <div className="download-card-foot">
                  <a
                    href={platform.downloadUrl}
                    download={platform.fileName}
                    className="download-cta-btn"
                  >
                    <Mark aria-hidden="true" />
                    <span>{platform.buttonLabel}</span>
                    <ArrowDownRight aria-hidden="true" />
                  </a>
                  <span className="download-cta-hint">{platform.hint}</span>
                </div>
              </article>
            );
          })}
        </div>

        <p className="download-availability-note">
          Latest production builds are ready to install on Windows and Android.
        </p>
      </section>

      <section className="download-setup rv">
        <div className="download-setup-head">
          <div className="download-setup-eyebrow">Setup, simply</div>
          <h2>Install once. Keep learning.</h2>
          <p className="lead">
            Getting started takes a moment, and everything you already study stays with you.
          </p>
        </div>

        <div className="download-steps-grid">
          <DownloadStep
            number="01"
            icon={Download}
            title="Get the app"
            text="Choose Windows or Android above to download the latest installer."
          />
          <DownloadStep
            number="02"
            icon={AppWindow}
            title="Install and open"
            text="Follow the standard install flow for Android or Windows. Nothing else to configure."
          />
          <DownloadStep
            number="03"
            icon={Sparkles}
            title="Sign in and continue"
            text="Use the same Comega account as the web app. Your subjects and progress come along."
          />
        </div>

        <div className="download-req-pills">
          <span>Android 10 or later</span>
          <span>Windows 10 or 11</span>
          <span>One account across devices</span>
        </div>
      </section>

      <footer>
        <div className="footer-inner">
          <div className="footer-grid">
            <div className="footer-brand">
              <img
                src="/brand/comega-new-lockup.svg"
                alt="Comega"
                onError={(e) => {
                  e.currentTarget.outerHTML = "<b>Comega</b>";
                }}
              />
              <p>Your AI study tutor.</p>
              <a
                className="btn"
                href="https://comega.online/splash?next=/tutor"
                target="_blank"
                rel="noopener noreferrer"
              >
                Try Comega
              </a>
            </div>
            <nav className="footer-col" aria-label="Product">
              <h3>Product</h3>
              <a href="https://comega.online/tutor" target="_blank" rel="noopener noreferrer">
                AI Tutor
              </a>
              <a href="https://comega.online/library">Study Library</a>
              <a href="https://comega.online/assessment">Skill Assessment</a>
              <a href="https://comega.online/planner">Planner</a>
              <a href="https://comega.online/flashcards">AI Flashcards</a>
            </nav>
            <nav className="footer-col" aria-label="Company">
              <h3>Company</h3>
              <Link href="/#about">About</Link>
            </nav>
            <nav className="footer-col" aria-label="Legal">
              <h3>Legal</h3>
              <a href="https://comega.online/privacy">Privacy</a>
              <a href="https://comega.online/terms">Terms</a>
            </nav>
          </div>
          <div className="footer-bottom">
            <span>© {new Date().getFullYear()} Comega</span>
            <span>Comega is AI and can make mistakes.</span>
            <button
              type="button"
              data-instant=""
              className="footer-top"
              onClick={() => {
                const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
              }}
            >
              Back to top
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

function DownloadStep({
  number,
  icon: Icon,
  title,
  text,
}: {
  number: string;
  icon: typeof Download;
  title: string;
  text: string;
}) {
  return (
    <article className="download-step-card">
      <div className="download-step-top">
        <Icon aria-hidden="true" />
        <span className="download-step-num">{number}</span>
      </div>
      <h3>{title}</h3>
      <p>{text}</p>
    </article>
  );
}

function AndroidMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M17.523 15.3414c-.5511 0-.9993-.4486-.9993-.9997s.4483-.9993.9993-.9993c.5511 0 .9993.4483.9993.9993.0001.5511-.4482.9997-.9993.9997m-11.046 0c-.5511 0-.9993-.4486-.9993-.9997s.4482-.9993.9993-.9993c.5511 0 .9993.4483.9993.9993 0 .5511-.4483.9997-.9993.9997m11.4045-6.02l1.9973-3.4592a.416.416 0 00-.1521-.5676.416.416 0 00-.5676.1521l-2.0223 3.503C15.5902 8.2439 13.8533 7.8508 12 7.8508s-3.5902.3931-5.1367 1.0989L4.841 5.4467a.4161.4161 0 00-.5677-.1521.4157.4157 0 00-.1521.5676l1.9973 3.4592C2.6889 11.1867.3432 14.6589 0 18.761h24c-.3435-4.1021-2.6892-7.5743-6.1185-9.4396" />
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

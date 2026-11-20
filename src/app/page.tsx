"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  BookOpen,
  Check,
  ChevronDown,
  Focus,
  Layers3,
  MessageCircle,
  MoveRight,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import { Navbar } from "@/components/navbar";

const logo = { url: "/brand/comega-lockup.png" };
const icon = { url: "/brand/comega-purple-icon.png" };

const capabilities = [
  {
    number: "01",
    icon: MessageCircle,
    name: "AI tutor",
    title: "Understand the why, not just the answer.",
    text: "Ask a question, explore an idea, or work through a tricky step. Your tutor is grounded in what you’re studying.",
    preview: "How does natural selection work?",
    detail: "Let’s connect it to a familiar example…",
  },
  {
    number: "02",
    icon: BookOpen,
    name: "Subject library",
    title: "Your materials, all in context.",
    text: "Bring notes and study files together by subject, so answers and study sessions connect back to your materials.",
    preview: "Biology · 8 materials",
    detail: "Cell structure · Lecture notes.pdf",
  },
  {
    number: "03",
    icon: Target,
    name: "Skill assessment",
    title: "Practice that meets you where you are.",
    text: "Check what you know, reveal the gaps, and turn the parts that need work into a more focused next session.",
    preview: "Cell biology · 10 questions",
    detail: "Your understanding is taking shape",
  },
  {
    number: "04",
    icon: TrendingUp,
    name: "Learning dashboard",
    title: "See a clearer picture of your progress.",
    text: "Study time, assessment results, and subject progress come together in one calm, useful overview.",
    preview: "This week · Learning rhythm",
    detail: "3 subjects · Steady progress",
  },
];

const questions = [
  {
    question: "What is Comega?",
    answer:
      "Comega is a Personal Learning Intelligence System: an AI tutor, subject library, assessments, and progress view built to work together.",
  },
  {
    question: "How does the AI tutor know what I’m studying?",
    answer:
      "Comega connects your tutor to the subjects and study materials in your library, so learning conversations can stay grounded in your work.",
  },
  {
    question: "Can I use Comega for different subjects?",
    answer:
      "Yes. Organize materials by subject and use your learning space to revisit concepts, practice, and follow your progress across them.",
  },
  {
    question: "How much does Comega cost?",
    answer:
      "Pricing details are being finalized. We’ll share the plan and costs before access opens.",
  },
  {
    question: "Is the learning system available now?",
    answer:
      "Yes. You can sign in to the Comega web app from any Get Started button on this page and use AI Tutor, your subject library, assessments, flashcards, and your progress dashboard.",
  },
];

const pricingDetails = {
  planLabel: "STUDENT LEARNING SPACE",
  title: "Coming soon",
  description: "Plan and pricing details will be shared before access opens.",
  includes: [
    "AI tutor connected to your learning",
    "Subjects and study materials together",
    "Practice and progress in one view",
  ],
};

export default function HomePage() {
  const [openQuestion, setOpenQuestion] = useState<number | null>(0);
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

    const targets = document.querySelectorAll<HTMLElement>(
      ".hero-copy > *, .product-frame, .hero-caption, .section-intro, .capability-item, .step-item, .intelligence-copy, .connection-map, .about-section > *, .pricing-panel, .faq-item, .closing-panel, .site-footer > div",
    );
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

      <section id="home" className="site-hero section-rule">
        <div className="hero-grid" aria-hidden="true" />
        <div className="relative mx-auto max-w-[1240px] px-5 pb-12 pt-28 sm:px-8 sm:pb-16 sm:pt-36 lg:pt-40">
          <div className="hero-copy">
            <h1>Learning makes more sense <span>when it comes together.</span></h1>
            <p className="hero-description">
              Meet the intelligence system that brings your subjects, study materials, AI tutor, and progress into one learning space.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link href="/login" className="site-button site-button-light h-12 rounded-[10px] px-5 text-sm">
                Get started <ArrowUpRight aria-hidden="true" />
              </Link>
              <a href="#product" className="site-button site-button-outline h-12 rounded-[10px] px-5 text-sm">
                Explore Comega <ArrowDownRight aria-hidden="true" />
              </a>
            </div>
            <div className="hero-note"><Sparkles aria-hidden="true" /> Your learning, understood as a whole.</div>
            <div className="scroll-cue" aria-hidden="true" />
          </div>

          <ProductPreview />
          <div className="hero-caption"><span>THE COMING TOGETHER OF LEARNING</span><span>01 / 04</span></div>
        </div>
      </section>

      <section id="product" className="site-section mx-auto max-w-[1240px] px-5 py-24 sm:px-8 sm:py-32">
        <SectionIntro label="A connected learning space" title={<>Four parts. <span>One clearer way forward.</span></>} description="Your tutor, materials, practice, and progress aren’t separate tools. They’re parts of the same picture." />
        <div className="capability-grid mt-14">
          {capabilities.map((item) => {
            const Icon = item.icon;
            return (
              <article className="capability-item" key={item.number}>
                <div className="capability-preview">
                  <div className="capability-preview-top"><img src={icon.url} alt="" /><span>{item.name}</span><span className="preview-dots">•••</span></div>
                  <div className="capability-preview-line"><Icon aria-hidden="true" /><span>{item.preview}</span><ArrowUpRight aria-hidden="true" /></div>
                  <div className="capability-preview-detail"><span className="preview-indicator" />{item.detail}</div>
                </div>
                <div className="mt-6 flex items-center justify-between">
                  <span className="eyebrow">{item.name}</span><span className="capability-number">{item.number}</span>
                </div>
                <h3 className="mt-3">{item.title}</h3>
                <p className="mt-3">{item.text}</p>
              </article>
            );
          })}
        </div>
      </section>

      <section id="how-it-works" className="site-section section-band">
        <div className="mx-auto max-w-[1240px] px-5 py-24 sm:px-8 sm:py-32">
          <SectionIntro label="A learning loop that learns with you" title={<>Start with what you’re learning.<br /><span>Build from there.</span></>} description="Comega connects the everyday parts of studying into a rhythm you can return to." />
          <div className="steps-grid mt-16">
            <Step number="01" icon={Layers3} title="Bring your subjects together" text="Create a subject space and add the materials that already help you learn." />
            <Step number="02" icon={AudioLines} title="Learn through conversation" text="Ask your tutor, explore your notes, and make sense of ideas in context." />
            <Step number="03" icon={Focus} title="Practice with purpose" text="Check your understanding and see which ideas are ready for another look." />
            <Step number="04" icon={TrendingUp} title="Find your next step" text="Bring your activity and progress together, then keep the learning loop moving." />
          </div>
          <div className="loop-footer"><span>A MORE CONNECTED WAY TO LEARN</span><MoveRight aria-hidden="true" /><span>YOUR NEXT SESSION STARTS WITH WHAT YOU KNOW</span></div>
        </div>
      </section>

      <section className="site-section mx-auto max-w-[1240px] px-5 py-24 sm:px-8 sm:py-32">
        <div className="intelligence-layout">
          <div className="intelligence-copy">
            <div className="eyebrow"><span className="eyebrow-mark" /> PERSONALIZED BY DESIGN</div>
            <h2>A tutor that sees <span>the bigger picture.</span></h2>
            <p>Comega is built around more than a single chat. Your subjects and study materials give your tutor context; practice and progress help shape what comes next.</p>
            <a href="#about" className="text-link">The Comega vision <ArrowRight aria-hidden="true" /></a>
          </div>
          <div className="connection-map" aria-label="Comega connects your subjects, tutor, assessments, and progress">
            <div className="map-lines" aria-hidden="true"><span /><span /><span /><span /></div>
            <div className="map-center"><img src={icon.url} alt="" /><span>your learning</span><small>connected</small></div>
            <div className="map-node map-node-subject"><BookOpen aria-hidden="true" /><span>Subjects</span></div>
            <div className="map-node map-node-tutor"><MessageCircle aria-hidden="true" /><span>AI tutor</span></div>
            <div className="map-node map-node-assess"><Target aria-hidden="true" /><span>Practice</span></div>
            <div className="map-node map-node-progress"><TrendingUp aria-hidden="true" /><span>Progress</span></div>
            <span className="map-caption">A LITTLE CONTEXT CHANGES EVERYTHING</span>
          </div>
        </div>
      </section>

      <section id="about" className="site-section section-band">
        <div className="about-section mx-auto max-w-[1240px] px-5 py-24 sm:px-8 sm:py-32">
          <div className="eyebrow"><span className="eyebrow-mark" /> ABOUT COMEGA</div>
          <h2>We believe learning should feel <span>like it belongs to you.</span></h2>
          <div className="about-bottom">
            <p>Comega is a Personal Learning Intelligence System built around a simple idea: students learn better when the pieces of their learning understand one another. Not more tabs. Not more noise. A clearer connection between what you’re learning and what comes next.</p>
            <img src={logo.url} alt="Comega" />
          </div>
        </div>
      </section>

      <section id="pricing" className="site-section mx-auto max-w-[1240px] px-5 py-24 sm:px-8 sm:py-32">
        <div className="pricing-layout">
          <div><div className="eyebrow"><span className="eyebrow-mark" /> PRICING</div><h2 className="mt-5">A clearer picture of the product. <span>Pricing, soon.</span></h2></div>
          <div className="pricing-panel">
            <div className="pricing-panel-top"><span className="plan-mark"><Sparkles aria-hidden="true" /></span><span className="plan-tag">{pricingDetails.planLabel}</span></div>
            <div className="pricing-price">{pricingDetails.title}<span>{pricingDetails.description}</span></div>
            <div className="pricing-divider" />
            <ul className="pricing-includes">
              {pricingDetails.includes.map((feature) => <li key={feature}><Check aria-hidden="true" /> {feature}</li>)}
            </ul>
            <Link href="/login" className="site-button site-button-light mt-8 h-11 w-full rounded-[10px]">Get started <ArrowUpRight aria-hidden="true" /></Link>
          </div>
        </div>
      </section>

      <section className="site-section section-band">
        <div className="mx-auto max-w-[900px] px-5 py-24 sm:px-8 sm:py-32">
          <SectionIntro label="Good questions" title={<>A few things you <span>might be wondering.</span></>} />
          <div className="faq-list mt-12">
            {questions.map((item, index) => (
              <div className="faq-item" key={item.question}>
                <button className="faq-trigger cursor-pointer" type="button" aria-expanded={openQuestion === index} onClick={() => setOpenQuestion(openQuestion === index ? null : index)}>
                  <span>{item.question}</span><ChevronDown aria-hidden="true" className={openQuestion === index ? "rotate-180" : ""} />
                </button>
                {openQuestion === index && <p className="faq-answer">{item.answer}</p>}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="get-started" className="site-section mx-auto max-w-[1240px] px-5 py-24 sm:px-8 sm:py-32">
        <div className="closing-panel">
          <div className="closing-orbit" aria-hidden="true"><img src={icon.url} alt="" /></div>
          <div className="eyebrow"><span className="eyebrow-mark" /> YOUR NEXT CHAPTER STARTS HERE</div>
          <h2>Bring your learning <span>into focus.</span></h2>
          <p>One connected space for the subjects, questions, and progress that make learning yours.</p>
          <Link href="/login" className="site-button site-button-light mt-7 h-12 rounded-[10px] px-5">Get started <ArrowUpRight aria-hidden="true" /></Link>
        </div>
      </section>

      <footer className="site-footer">
        <div className="mx-auto flex max-w-[1240px] flex-col gap-7 px-5 py-8 sm:px-8 md:flex-row md:items-center md:justify-between">
          <a href="#home" aria-label="Comega home"><img src={logo.url} alt="Comega" className="h-7 w-auto" /></a>
          <p>Learning, understood as a whole.</p>
          <nav aria-label="Footer navigation" className="flex flex-wrap gap-x-6 gap-y-3">
            <a href="#product">Product</a><a href="#about">About</a><a href="#pricing">Pricing</a>
          </nav>
          <span className="footer-copyright">© Comega</span>
        </div>
      </footer>

    </main>
  );
}

function SectionIntro({ label, title, description }: { label: string; title: ReactNode; description?: string }) {
  return <div className="section-intro"><div className="eyebrow"><span className="eyebrow-mark" /> {label}</div><h2>{title}</h2>{description && <p>{description}</p>}</div>;
}

function Step({ number, icon: Icon, title, text }: { number: string; icon: typeof BookOpen; title: string; text: string }) {
  return <article className="step-item"><div className="step-top"><Icon aria-hidden="true" /><span>{number}</span></div><h3>{title}</h3><p>{text}</p></article>;
}

function ProductPreview() {
  return (
    <div className="product-frame" aria-label="Comega learning dashboard preview">
      <div className="product-topbar"><div className="product-brand"><img src={icon.url} alt="" /><span>Comega</span></div><div className="product-top-center"><span>My learning</span><span>Library</span><span>AI Tutor</span></div><span className="product-avatar">S</span></div>
      <div className="product-workspace">
        <aside className="product-sidebar"><div className="product-side-label">YOUR SPACE</div><div className="product-side-item is-selected"><Layers3 aria-hidden="true" />Overview</div><div className="product-side-item"><BookOpen aria-hidden="true" />My subjects</div><div className="product-side-item"><MessageCircle aria-hidden="true" />AI Tutor</div><div className="product-side-item"><Target aria-hidden="true" />Assessments</div><div className="product-sidebar-bottom"><div className="product-side-label">THIS WEEK</div><div className="study-minutes">4h 20m <span>studied</span></div><div className="mini-bars"><i /><i /><i /><i /><i /><i /><i /></div></div></aside>
        <div className="product-main">
          <div className="product-greeting"><div><div className="product-kicker">YOUR LEARNING OVERVIEW</div><h2>Keep your learning in motion.</h2><p>Your subjects and next steps, all in one place.</p></div><span className="product-date">THIS WEEK <ArrowUpRight aria-hidden="true" /></span></div>
          <div className="product-stats"><div><span>Study time</span><strong>4h 20m</strong><small>Across 3 subjects</small></div><div><span>Practice score</span><strong>86<small>%</small></strong><small>Across recent quizzes</small></div><div><span>Study materials</span><strong>12</strong><small>Ready in your library</small></div></div>
          <div className="product-lower"><div className="subject-panel"><div className="panel-title"><span>Subject progress</span><span>VIEW ALL <ArrowRight aria-hidden="true" /></span></div><SubjectRow label="Biology" detail="Cell structure · 4 materials" amount="76%" progress="76%" tone="violet" /><SubjectRow label="Psychology" detail="Memory & cognition · 5 materials" amount="58%" progress="58%" tone="silver" /><SubjectRow label="Statistics" detail="Probability · 3 materials" amount="42%" progress="42%" tone="light" /></div><div className="tutor-panel"><div className="panel-title"><span><Sparkles aria-hidden="true" /> AI tutor</span><span className="tutor-status">READY</span></div><div className="tutor-context"><BookOpen aria-hidden="true" /> Studying <b>Biology</b></div><div className="tutor-prompt">Why does this matter for cell function?</div><div className="tutor-answer">It helps explain how each structure contributes to what the cell needs to do. Want to explore one part together?</div><div className="tutor-input">Ask about your studies <ArrowUpRight aria-hidden="true" /></div></div></div>
        </div>
      </div>
      <div className="product-frame-caption"><span><span className="caption-dot" /> A MORE CONNECTED LEARNING SPACE</span><span>YOUR PROGRESS, IN CONTEXT</span></div>
    </div>
  );
}

function SubjectRow({ label, detail, amount, progress, tone }: { label: string; detail: string; amount: string; progress: string; tone: string }) {
  return <div className="subject-row"><div className="subject-row-top"><span><i className={`subject-dot ${tone}`} />{label}</span><span>{amount}</span></div><div className="subject-progress"><i style={{ width: progress }} /></div><span className="subject-detail">{detail}</span></div>;
}

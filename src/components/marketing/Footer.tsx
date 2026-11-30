import Link from "next/link";
import { ArrowUpRight, Instagram } from "lucide-react";
import { ComegaLogo } from "@/components/ui/comega-icons";

const COLUMNS = [
  {
    title: "Product",
    links: [
      { label: "Overview", href: "/#product" },
      { label: "How it works", href: "/#how" },
      { label: "About", href: "/#about" },
      { label: "Pricing", href: "/#pricing" },
    ],
  },
  {
    title: "Workspace",
    links: [
      { label: "AI Tutor", href: "/tutor" },
      { label: "Study Library", href: "/library" },
      { label: "Skill Assessment", href: "/assessment" },
      { label: "Flashcards", href: "/flashcards" },
      { label: "Planner", href: "/planner" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "Download", href: "/download" },
      { label: "Privacy Policy", href: "/privacy" },
      { label: "Terms of Service", href: "/terms" },
    ],
  },
];

export function Footer() {
  return (
    <footer className="ck-footer">
      <div className="ck-wrap">
        <div className="ck-footer-top">
          <div className="ck-footer-brand">
            <Link href="/" aria-label="Comega home" className="ck-footer-logo">
              <ComegaLogo height={28} />
            </Link>
            <p>Learning, understood as a whole.</p>
            <span className="ck-footer-status"><i /> Built for students, everywhere.</span>
            <a
              href="https://www.instagram.com/comega.ai/"
              target="_blank"
              rel="noopener noreferrer"
              className="ck-footer-social"
              aria-label="Comega on Instagram (@comega.ai)"
            >
              <Instagram aria-hidden="true" />
              @comega.ai
            </a>
          </div>

          <nav className="ck-footer-cols" aria-label="Footer navigation">
            {COLUMNS.map((column) => (
              <div className="ck-footer-col" key={column.title}>
                <h4>{column.title}</h4>
                {column.links.map((link) => (
                  <Link key={link.label} href={link.href}>{link.label}</Link>
                ))}
              </div>
            ))}
          </nav>
        </div>

        <div className="ck-footer-bottom">
          <span>© Comega</span>
          <span className="ck-footer-tagline">One connected space for everything you study.</span>
          <Link href="/#top" className="ck-footer-top-link">
            Back to top <ArrowUpRight aria-hidden="true" />
          </Link>
        </div>
      </div>
    </footer>
  );
}

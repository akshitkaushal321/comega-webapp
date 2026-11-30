"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Menu, X, ArrowUpRight } from "lucide-react";

const navLinks = [
  { label: "Product", href: "#product", id: "product" },
  { label: "How it works", href: "#how", id: "how" },
  { label: "About", href: "#about", id: "about" },
  { label: "Pricing", href: "#pricing", id: "pricing" },
];

const sectionIds = ["top", ...navLinks.map((link) => link.id), "cta"];

export function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState("top");

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("light");
    root.classList.add("dark");

    let ticking = false;
    const handleScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        const scrollPos = window.scrollY;
        setScrolled(scrollPos > 24);

        let current = "top";
        for (const id of sectionIds) {
          const el = document.getElementById(id);
          if (el && el.getBoundingClientRect().top <= 180) current = id;
        }
        setActiveSection(current);
        ticking = false;
      });
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("resize", handleScroll);
    handleScroll();
    return () => {
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", handleScroll);
    };
  }, []);

  return (
    <nav aria-label="Main Navigation" className="nav-shell">
      <div className={`nav-pill${scrolled ? " is-scrolled" : ""}`}>
        <a href="#top" className="nav-brand" aria-label="Comega home">
          <img src="/brand/comega-new-lockup.svg" alt="Comega" />
        </a>

        <span className="nav-divider" aria-hidden="true" />

        <div className="nav-links">
          {navLinks.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className={`nav-link${activeSection === link.id ? " is-active" : ""}`}
              aria-current={activeSection === link.id ? "true" : undefined}
            >
              {link.label}
            </a>
          ))}
        </div>

        <div className="nav-actions">
          <Link href="/download" className="nav-cta">
            Download <ArrowUpRight aria-hidden="true" />
          </Link>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((open) => !open)}
            className="nav-menu-btn"
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
        </div>
      </div>

      <div className={`nav-mobile${mobileMenuOpen ? " is-open" : ""}`} aria-hidden={!mobileMenuOpen}>
        {navLinks.map((link) => (
          <a
            key={link.href}
            href={link.href}
            onClick={() => setMobileMenuOpen(false)}
            className={`nav-mobile-link${activeSection === link.id ? " is-active" : ""}`}
          >
            {link.label}
          </a>
        ))}
        <div className="nav-mobile-separator" />
        <Link
          href="/download"
          onClick={() => setMobileMenuOpen(false)}
          className="nav-mobile-cta"
        >
          Download <ArrowUpRight aria-hidden="true" />
        </Link>
      </div>
    </nav>
  );
}

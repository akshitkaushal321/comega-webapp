"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Sun, Moon, Menu, X, ArrowUpRight } from "lucide-react";

const navLinks = [
  { label: "Product", href: "#product", id: "product" },
  { label: "How it works", href: "#how-it-works", id: "how-it-works" },
  { label: "About", href: "#about", id: "about" },
  { label: "Pricing", href: "#pricing", id: "pricing" },
];

const sectionIds = ["home", ...navLinks.map((link) => link.id), "get-started"];

export function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(true);
  const [activeSection, setActiveSection] = useState("home");

  useEffect(() => {
    const root = document.documentElement;
    const saved = window.localStorage.getItem("comega-theme");
    const prefersLight = window.matchMedia("(prefers-color-scheme: light)").matches;
    const startDark = saved ? saved === "dark" : !prefersLight;
    setIsDarkMode(startDark);
    root.classList.toggle("light", !startDark);
    root.classList.toggle("dark", startDark);

    let ticking = false;
    const handleScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        const scrollPos = window.scrollY;
        setScrolled(scrollPos > 24);

        let current = "home";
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

  const toggleTheme = () => {
    setIsDarkMode((prev) => {
      const next = !prev;
      const root = document.documentElement;
      root.classList.toggle("light", !next);
      root.classList.toggle("dark", next);
      window.localStorage.setItem("comega-theme", next ? "dark" : "light");
      return next;
    });
  };

  return (
    <nav aria-label="Main Navigation" className="nav-shell">
      <div className={`nav-pill${scrolled ? " is-scrolled" : ""}`}>
        <a href="#home" className="nav-brand" aria-label="Comega home">
          <img src="/brand/comega-purple-icon.png" alt="" />
          <span>Comega</span>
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
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDarkMode ? "Switch to light mode" : "Switch to dark mode"}
            className="nav-theme"
          >
            <Sun className="nav-theme-sun" aria-hidden="true" />
            <Moon className="nav-theme-moon" aria-hidden="true" />
            <span className={`nav-theme-knob${isDarkMode ? " is-dark" : ""}`} />
          </button>

          <Link href="/login" className="nav-cta">
            Get Started <ArrowUpRight aria-hidden="true" />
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
        <button type="button" onClick={toggleTheme} className="nav-mobile-theme">
          {isDarkMode ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}
          {isDarkMode ? "Dark mode" : "Light mode"}
        </button>
        <Link
          href="/login"
          onClick={() => setMobileMenuOpen(false)}
          className="nav-mobile-cta"
        >
          Get Started <ArrowUpRight aria-hidden="true" />
        </Link>
      </div>
    </nav>
  );
}

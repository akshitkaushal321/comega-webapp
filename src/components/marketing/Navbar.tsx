"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { DUR, EASE } from "@/lib/motion";

const LINKS = [
  { label: "Product", href: "#product", id: "product" },
  { label: "How it works", href: "#how", id: "how" },
  { label: "About", href: "#about", id: "about" },
  { label: "Pricing", href: "#pricing", id: "pricing" },
];

export function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [active, setActive] = useState("top");
  const [open, setOpen] = useState(false);
  const reduced = useReducedMotion();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    const ids = ["top", ...LINKS.map((l) => l.id), "cta"];
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(entry.target.id);
        }
      },
      { rootMargin: "-45% 0px -50% 0px" }
    );
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });

    return () => {
      window.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
  }, []);

  return (
    <motion.div
      className="ck-nav-shell"
      initial={reduced ? false : { opacity: 0, y: -20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: DUR.standard, ease: EASE }}
    >
      <nav className={`ck-nav${scrolled ? " scrolled" : ""}`} aria-label="Main navigation">
        <Link href="/" className="ck-nav-logo" aria-label="Comega home">
          <i aria-hidden="true" />
          Comega
        </Link>

        <div className="ck-nav-links">
          {LINKS.map((link) => (
            <a
              key={link.id}
              href={link.href}
              className={`ck-nav-link${active === link.id ? " active" : ""}`}
              aria-current={active === link.id ? "true" : undefined}
            >
              {active === link.id && (
                <motion.span
                  layoutId="ck-nav-active"
                  className="ck-nav-indicator"
                  transition={{ duration: DUR.micro, ease: EASE }}
                />
              )}
              {link.label}
            </a>
          ))}
        </div>

        <Link href="/download" className="ck-btn primary nav-cta">
          Download <ArrowUpRight aria-hidden="true" />
        </Link>

        <button
          type="button"
          className="ck-nav-menu-btn"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
        </button>
      </nav>

      <AnimatePresence>
        {open && (
          <motion.div
            className="ck-nav-mobile"
            initial={reduced ? false : { opacity: 0, scale: 0.94, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: -6 }}
            transition={{ duration: DUR.micro, ease: EASE }}
          >
            {LINKS.map((link) => (
              <a key={link.id} href={link.href} onClick={() => setOpen(false)}>
                {link.label}
              </a>
            ))}
            <Link href="/download" onClick={() => setOpen(false)}>Download</Link>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

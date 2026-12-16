"use client";

/**
 * Study-note PDF export.
 *
 * jsPDF is loaded on demand (dynamic import) so the chat bundle stays light and
 * a student who never downloads a note never pays for the PDF engine.
 *
 * The layout is intentionally plain Comega: black-on-white A4, a small brand
 * rule, wrapped body text, boxed tables, monospace code/maths, page numbers.
 */

import { markdownToBlocks, toPrintable, type DocBlock } from "./markdown-blocks";

export interface PdfResource {
  title: string;
  content: string;
  description?: string;
  type?: string;
  topics?: string[];
  level?: string;
}

const PAGE_WIDTH = 595.28; // A4 portrait, points
const PAGE_HEIGHT = 841.89;
const MARGIN = 46;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const BODY_SIZE = 10.5;
const LINE = 15;
const INK = "#141414";
const MUTED = "#6B6B72";
const RULE = "#D8D8DC";

function safeFilename(title: string): string {
  const base = title
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\.(pdf|md)$/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${base || "comega-note"}.pdf`;
}

/** Renders the blocks into an already-created document, returning the last y. */
function renderBlocks(doc: import("jspdf").jsPDF, blocks: DocBlock[], startY = MARGIN) {
  let y = startY;

  const newPage = () => {
    doc.addPage();
    y = MARGIN;
  };
  const ensure = (height: number) => {
    if (y + height > PAGE_HEIGHT - MARGIN - 18) newPage();
  };
  const write = (text: string, options: { size?: number; style?: "normal" | "bold" | "italic"; font?: "helvetica" | "courier"; color?: string; indent?: number; lineHeight?: number; gap?: number }) => {
    const {
      size = BODY_SIZE,
      style = "normal",
      font = "helvetica",
      color = INK,
      indent = 0,
      lineHeight = LINE,
      gap = 0,
    } = options;
    doc.setFont(font, style);
    doc.setFontSize(size);
    doc.setTextColor(color);
    const width = CONTENT_WIDTH - indent;
    const lines = doc.splitTextToSize(toPrintable(text), width) as string[];
    for (const line of lines) {
      ensure(lineHeight);
      doc.text(line, MARGIN + indent, y + size * 0.35);
      y += lineHeight;
    }
    y += gap;
  };

  for (const block of blocks) {
    switch (block.kind) {
      case "heading": {
        const size = block.level === 1 ? 15 : block.level === 2 ? 12.5 : 11;
        ensure(size + 22);
        y += block.level <= 2 ? 8 : 5;
        doc.setDrawColor(RULE);
        doc.setLineWidth(0.6);
        if (block.level <= 2) {
          doc.line(MARGIN, y - 4, MARGIN + CONTENT_WIDTH, y - 4);
          y += 6;
        }
        write(block.text, { size, style: "bold", gap: 4 });
        break;
      }
      case "paragraph":
        write(block.text, { gap: 4 });
        break;
      case "bullets":
      case "numbers": {
        block.items.forEach((item, index) => {
          const marker = block.kind === "numbers" ? `${index + 1}.` : "-";
          const text = toPrintable(`${marker}  ${item}`);
          const lines = doc.splitTextToSize(text, CONTENT_WIDTH - 16) as string[];
          doc.setFont("helvetica", "normal");
          doc.setFontSize(BODY_SIZE);
          doc.setTextColor(INK);
          lines.forEach((line, lineIndex) => {
            ensure(LINE);
            doc.text(line, MARGIN + (lineIndex === 0 ? 0 : 14), y + BODY_SIZE * 0.35);
            y += LINE;
          });
        });
        y += 4;
        break;
      }
      case "code": {
        const lines = (block.text.match(/.{1,92}(\s|$)/g) ?? [block.text]).map((line) => line.trimEnd());
        const height = lines.length * 12 + 12;
        ensure(Math.min(height, PAGE_HEIGHT - MARGIN * 2));
        doc.setFillColor("#F4F4F6");
        doc.setDrawColor(RULE);
        doc.roundedRect(MARGIN, y, CONTENT_WIDTH, Math.min(height, PAGE_HEIGHT - MARGIN * 2 - y + MARGIN), 3, 3, "FD");
        y += 8;
        doc.setFont("courier", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor("#26262B");
        for (const line of lines) {
          ensure(12);
          doc.text(toPrintable(line).slice(0, 96), MARGIN + 7, y + 8 * 0.35);
          y += 12;
        }
        y += 8;
        break;
      }
      case "math": {
        ensure(34);
        doc.setFillColor("#FAF1F5");
        doc.setDrawColor("#F3D2E2");
        doc.roundedRect(MARGIN, y, CONTENT_WIDTH, 26, 3, 3, "FD");
        doc.setFont("courier", "normal");
        doc.setFontSize(10);
        doc.setTextColor("#8A1247");
        const line = toPrintable(block.text).replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1)/($2)").replace(/\\[a-z]+/gi, "").slice(0, 100);
        doc.text(line, MARGIN + 8, y + 16);
        y += 32;
        break;
      }
      case "table": {
        const columns = Math.max(block.header.length, 1);
        const cellPadding = 4;
        const columnWidth = CONTENT_WIDTH / columns;
        const drawRow = (cells: string[], header: boolean) => {
          doc.setFont("helvetica", header ? "bold" : "normal");
          doc.setFontSize(9);
          const wrapped = cells.map((cell) => doc.splitTextToSize(toPrintable(cell), columnWidth - cellPadding * 2) as string[]);
          const rowHeight = Math.max(...wrapped.map((lines) => Math.max(lines.length, 1))) * 11 + cellPadding * 2;
          ensure(rowHeight + 2);
          if (header) {
            doc.setFillColor("#F1F1F3");
            doc.rect(MARGIN, y, CONTENT_WIDTH, rowHeight, "F");
          }
          doc.setDrawColor(RULE);
          doc.setLineWidth(0.5);
          doc.rect(MARGIN, y, CONTENT_WIDTH, rowHeight);
          wrapped.forEach((lines, columnIndex) => {
            if (columnIndex > 0) {
              doc.line(MARGIN + columnWidth * columnIndex, y, MARGIN + columnWidth * columnIndex, y + rowHeight);
            }
            doc.setTextColor(header ? "#141414" : "#26262B");
            lines.forEach((line, lineIndex) => {
              doc.text(line, MARGIN + columnWidth * columnIndex + cellPadding, y + cellPadding + 8 + lineIndex * 11);
            });
          });
          y += rowHeight;
        };
        ensure(28);
        drawRow(block.header, true);
        for (const row of block.rows.slice(0, 40)) {
          drawRow([...row, ...Array(Math.max(0, columns - row.length)).fill("")].slice(0, columns), false);
        }
        y += 6;
        break;
      }
      case "rule":
        ensure(12);
        doc.setDrawColor(RULE);
        doc.setLineWidth(0.6);
        doc.line(MARGIN, y + 2, MARGIN + CONTENT_WIDTH, y + 2);
        y += 12;
        break;
    }
  }
  return y;
}

/**
 * Builds the document without saving it. Exported so the layout can be tested
 * and reused; `downloadResourcePdf` is the user-facing entry point.
 * Returns null when the PDF engine cannot be loaded.
 */
export async function buildResourcePdf(resource: PdfResource): Promise<import("jspdf").jsPDF | null> {
  try {
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ unit: "pt", format: "a4", compress: true });
    doc.setProperties({
      title: toPrintable(resource.title),
      subject: toPrintable(resource.description ?? "Comega study note"),
      creator: "Comega",
      author: "Comega AI Tutor",
    });

    // ── Brand header ────────────────────────────────────────────────────
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor("#8A1247");
    doc.text("COMEGA", MARGIN, MARGIN);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(MUTED);
    doc.text("AI STUDY NOTE", MARGIN + 42, MARGIN);
    doc.setDrawColor("#EE217F");
    doc.setLineWidth(1.2);
    doc.line(MARGIN, MARGIN + 6, MARGIN + CONTENT_WIDTH, MARGIN + 6);

    let y = MARGIN + 30;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(19);
    doc.setTextColor(INK);
    const titleLines = doc.splitTextToSize(toPrintable(resource.title), CONTENT_WIDTH) as string[];
    for (const line of titleLines) {
      doc.text(line, MARGIN, y + 16);
      y += 23;
    }

    const meta = [
      resource.type ? resource.type.toUpperCase() : null,
      resource.level ?? null,
      resource.topics?.slice(0, 4).join(" · ") ?? null,
      new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }),
    ]
      .filter(Boolean)
      .join("  |  ");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(MUTED);
    doc.text(toPrintable(meta), MARGIN, y + 12);
    y += 26;

    if (resource.description) {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(10);
      doc.setTextColor("#4B4B52");
      const description = doc.splitTextToSize(toPrintable(resource.description), CONTENT_WIDTH) as string[];
      for (const line of description) {
        doc.text(line, MARGIN, y + 8);
        y += 14;
      }
      y += 8;
    }

    // ── Body ────────────────────────────────────────────────────────────
    const blocks = markdownToBlocks(resource.content ?? "");
    renderBlocks(doc, blocks, y);

    // ── Footer on every page ────────────────────────────────────────────
    const pages = doc.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
      doc.setPage(page);
      doc.setDrawColor(RULE);
      doc.setLineWidth(0.5);
      doc.line(MARGIN, PAGE_HEIGHT - MARGIN + 6, MARGIN + CONTENT_WIDTH, PAGE_HEIGHT - MARGIN + 6);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(MUTED);
      doc.text("Generated by Comega · always verify against your source material", MARGIN, PAGE_HEIGHT - MARGIN + 18);
      doc.text(`Page ${page} of ${pages}`, MARGIN + CONTENT_WIDTH, PAGE_HEIGHT - MARGIN + 18, { align: "right" });
    }

    return doc;
  } catch (error) {
    console.error("PDF export failed:", error);
    return null;
  }
}

/**
 * Builds and saves the PDF. Returns false when the engine cannot be loaded
 * (offline environments) so the caller can fall back to a Markdown download.
 */
export async function downloadResourcePdf(resource: PdfResource): Promise<boolean> {
  const doc = await buildResourcePdf(resource);
  if (!doc) return false;
  try {
    doc.save(safeFilename(resource.title));
    return true;
  } catch (error) {
    console.error("PDF save failed:", error);
    return false;
  }
}

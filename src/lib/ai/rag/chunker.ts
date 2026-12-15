import type { DocumentChunk } from "./types.ts";

export interface ChunkerOptions {
  chunkSize?: number; // Target character length per chunk (default: 800)
  chunkOverlap?: number; // Character overlap between adjacent chunks (default: 150)
  minChunkLength?: number; // Minimum meaningful chunk length (default: 100)
}

export interface DocumentPageText {
  pageNumber: number;
  text: string;
}

interface ResolvedOptions {
  chunkSize: number;
  chunkOverlap: number;
  minChunkLength: number;
}

function resolveOptions(options: ChunkerOptions): ResolvedOptions {
  return {
    chunkSize: options.chunkSize || 800,
    chunkOverlap: options.chunkOverlap || 150,
    minChunkLength: options.minChunkLength || 100,
  };
}

/**
 * Splits extracted document text into semantically coherent chunks.
 *
 * Page fidelity: when the text carries `[Page N]` markers (the extraction
 * prompt emits one per PDF page), chunks keep their true page numbers so
 * citations stay honest. Without markers everything belongs to the single
 * page the caller supplies.
 */
export function chunkDocumentText(
  text: string,
  documentId: string,
  subjectId: string,
  pageNumber: number = 1,
  options: ChunkerOptions = {}
): DocumentChunk[] {
  if (!text || text.trim().length === 0) return [];

  if (/^\[Page \d+\]/m.test(text)) {
    const marked = splitPageMarkers(text);
    if (marked.length > 0) {
      return chunkDocumentPages(marked, documentId, subjectId, options);
    }
  }

  return chunkDocumentPages([{ pageNumber, text }], documentId, subjectId, options);
}

/**
 * Chunks a document page by page. Page numbers are preserved on every chunk,
 * section headings carry within their page, and short remainders are merged
 * into the previous chunk instead of being silently dropped.
 */
export function chunkDocumentPages(
  pages: DocumentPageText[],
  documentId: string,
  subjectId: string,
  options: ChunkerOptions = {}
): DocumentChunk[] {
  const opts = resolveOptions(options);
  const chunks: DocumentChunk[] = [];
  let chunkIndex = 0;
  let currentBuffer = "";
  let currentPage = pages[0]?.pageNumber ?? 1;
  let pendingHeading: string | undefined;

  const flush = () => {
    const trimmed = currentBuffer.trim();
    currentBuffer = "";
    if (!trimmed) {
      pendingHeading = undefined;
      return;
    }
    if (trimmed.length >= opts.minChunkLength || chunks.length === 0) {
      // A whole document/page shorter than the minimum is still content:
      // keep it (above the noise floor) rather than indexing nothing.
      if (trimmed.length < 20 && chunks.length > 0) return;
      chunks.push(createChunk(trimmed, documentId, subjectId, chunkIndex++, currentPage, pendingHeading));
    } else {
      // Short remainder: merge into the previous chunk on the same page so
      // no readable text is lost between chunks.
      const last = chunks[chunks.length - 1];
      if (last && last.pageNumber === currentPage) {
        last.content = `${last.content}\n\n${trimmed}`;
        last.contextualContent = last.content;
        last.tokenCount = Math.ceil(last.content.length / 4);
      } else if (trimmed.length >= 20) {
        chunks.push(createChunk(trimmed, documentId, subjectId, chunkIndex++, currentPage, pendingHeading));
      }
    }
    pendingHeading = undefined;
  };

  for (const page of pages) {
    if (!page.text || !page.text.trim()) continue;
    currentPage = page.pageNumber;
    const paragraphs = page.text
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    for (const para of paragraphs) {
      const heading = para.match(/^(#{1,6})\s+(.+)$/);
      if (heading) {
        // A heading flushes the previous section so chunks never mix topics.
        if (currentBuffer.trim()) flush();
        pendingHeading = heading[2].trim();
        continue;
      }
      if ((currentBuffer + "\n\n" + para).length <= opts.chunkSize) {
        currentBuffer = currentBuffer ? `${currentBuffer}\n\n${para}` : para;
      } else {
        const overlapStart = Math.max(0, currentBuffer.length - opts.chunkOverlap);
        const overlapText = currentBuffer.slice(overlapStart).trim();
        const headingForChunk = pendingHeading;
        flush();
        currentBuffer = overlapText ? `${overlapText}\n\n${para}` : para;
        if (currentBuffer.length > opts.chunkSize) {
          const subChunks = splitLongBlock(currentBuffer, opts.chunkSize, opts.chunkOverlap);
          for (const sub of subChunks) {
            chunks.push(createChunk(sub, documentId, subjectId, chunkIndex++, currentPage, headingForChunk));
          }
          currentBuffer = "";
          pendingHeading = undefined;
        }
      }
    }
    // Page boundary: close the page's last chunk so page numbers stay exact
    // and the next page starts clean (heading context resets per page).
    flush();
  }

  return chunks;
}

/** Splits `[Page N]`-marked extraction text back into per-page segments. */
export function splitPageMarkers(text: string): DocumentPageText[] {
  const parts: DocumentPageText[] = [];
  const marker = /^\[Page (\d+)\][^\n]*$/gm;
  let match: RegExpExecArray | null;
  let lastIndex = 0;
  let lastPage = 0;
  let sawMarker = false;
  while ((match = marker.exec(text)) !== null) {
    sawMarker = true;
    const before = text.slice(lastIndex, match.index).trim();
    if (lastPage > 0 && before) parts.push({ pageNumber: lastPage, text: before });
    else if (lastPage === 0 && before) parts.push({ pageNumber: 1, text: before });
    lastPage = Number(match[1]) || 1;
    lastIndex = match.index + match[0].length;
  }
  if (!sawMarker) return [{ pageNumber: 1, text }];
  const tail = text.slice(lastIndex).trim();
  if (tail) parts.push({ pageNumber: lastPage || 1, text: tail });
  return parts.filter((part) => part.text.length > 0);
}

function createChunk(
  content: string,
  documentId: string,
  subjectId: string,
  chunkIndex: number,
  pageNumber: number,
  sectionHeading?: string
): DocumentChunk {
  const hasEquations = content.includes("$") || content.includes("\\");
  const hasCodeBlock = content.includes("```");

  const trimmed = content.trim();
  const contextualContent = sectionHeading
    ? `[Section: ${sectionHeading}]\n${trimmed}`
    : trimmed;

  return {
    id: `chk-${documentId}-${chunkIndex}`,
    documentId,
    subjectId,
    chunkIndex,
    content: trimmed,
    contextualContent,
    pageNumber,
    tokenCount: Math.ceil(content.length / 4), // standard approximation
    metadata: {
      sectionHeading,
      hasEquations,
      hasCodeBlock,
    },
  };
}

/**
 * Splits an over-long block. Markdown tables (≥2 pipe-led lines) are kept
 * intact line-by-line so rows are never shredded mid-row; other text splits
 * on sentence boundaries.
 */
function splitLongBlock(text: string, chunkSize: number, overlap: number): string[] {
  const lines = text.split("\n");
  const tableLines = lines.filter((line) => line.trim().startsWith("|")).length;
  if (tableLines >= 2) return splitKeepingLines(lines, chunkSize, overlap);
  return splitBySentences(text, chunkSize, overlap);
}

function splitKeepingLines(lines: string[], chunkSize: number, overlap: number): string[] {
  const parts: string[] = [];
  let current = "";
  for (const line of lines) {
    if ((current + "\n" + line).length <= chunkSize) {
      current = current ? `${current}\n${line}` : line;
    } else {
      if (current.trim()) parts.push(current.trim());
      const overlapStart = Math.max(0, current.length - overlap);
      current = `${current.slice(overlapStart).trim()}\n${line}`;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function splitBySentences(text: string, chunkSize: number, overlap: number): string[] {
  const sentences = text.match(/[^.!?]+[.!?]+(\s+|$)/g) || [text];
  const parts: string[] = [];
  let current = "";

  for (const s of sentences) {
    if ((current + s).length <= chunkSize) {
      current += s;
    } else {
      if (current) parts.push(current.trim());
      const overlapStart = Math.max(0, current.length - overlap);
      current = current.slice(overlapStart) + s;
    }
  }

  if (current.trim()) {
    parts.push(current.trim());
  }

  return parts;
}

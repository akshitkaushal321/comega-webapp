import type { DocumentChunk } from "./types.ts";

export interface ChunkerOptions {
  chunkSize?: number; // Target character length per chunk (default: 800)
  chunkOverlap?: number; // Character overlap between adjacent chunks (default: 150)
  minChunkLength?: number; // Minimum meaningful chunk length (default: 100)
}

/**
 * Splits extracted document text (e.g. from PDFs or lecture notes)
 * into semantically coherent chunks with overlap for pgvector indexing.
 */
export function chunkDocumentText(
  text: string,
  documentId: string,
  subjectId: string,
  pageNumber: number = 1,
  options: ChunkerOptions = {}
): DocumentChunk[] {
  const chunkSize = options.chunkSize || 800;
  const chunkOverlap = options.chunkOverlap || 150;
  const minChunkLength = options.minChunkLength || 100;

  if (!text || text.trim().length === 0) {
    return [];
  }

  // Split primarily on double line breaks (paragraphs) or section headings.
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const chunks: DocumentChunk[] = [];
  let currentBuffer = "";
  let chunkIndex = 0;
  // Markdown-style headings label the section a chunk belongs to, so headings
  // and their content stay addressable after chunking instead of being flattened.
  let pendingHeading: string | undefined;

  const flush = () => {
    if (currentBuffer.trim().length >= minChunkLength) {
      chunks.push(createChunk(currentBuffer, documentId, subjectId, chunkIndex++, pageNumber, pendingHeading));
    }
    currentBuffer = "";
    pendingHeading = undefined;
  };

  for (const para of paragraphs) {
    const heading = para.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      pendingHeading = heading[2].trim();
      continue;
    }
    if ((currentBuffer + "\n\n" + para).length <= chunkSize) {
      currentBuffer = currentBuffer ? `${currentBuffer}\n\n${para}` : para;
    } else {
      const overlapStart = Math.max(0, currentBuffer.length - chunkOverlap);
      const overlapText = currentBuffer.slice(overlapStart).trim();
      const headingForChunk = pendingHeading;
      flush();
      currentBuffer = overlapText ? `${overlapText}\n\n${para}` : para;
      if (currentBuffer.length > chunkSize) {
        const subChunks = splitBySentences(currentBuffer, chunkSize, chunkOverlap);
        for (const sub of subChunks) {
          chunks.push(createChunk(sub, documentId, subjectId, chunkIndex++, pageNumber, headingForChunk));
        }
        currentBuffer = "";
        pendingHeading = undefined;
      }
    }
  }

  flush();

  return chunks;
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

import { DocumentChunk } from "./types";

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

  // Split primarily on double line breaks (paragraphs) or section headings
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const chunks: DocumentChunk[] = [];
  let currentBuffer = "";
  let chunkIndex = 0;

  for (const para of paragraphs) {
    if ((currentBuffer + "\n\n" + para).length <= chunkSize) {
      currentBuffer = currentBuffer ? `${currentBuffer}\n\n${para}` : para;
    } else {
      if (currentBuffer.length >= minChunkLength) {
        chunks.push(createChunk(currentBuffer, documentId, subjectId, chunkIndex++, pageNumber));
      }

      // Preserve overlap from the end of the previous buffer
      const overlapStart = Math.max(0, currentBuffer.length - chunkOverlap);
      const overlapText = currentBuffer.slice(overlapStart).trim();

      currentBuffer = overlapText ? `${overlapText}\n\n${para}` : para;

      // If a single paragraph is larger than chunkSize, split it by sentence boundaries
      if (currentBuffer.length > chunkSize) {
        const subChunks = splitBySentences(currentBuffer, chunkSize, chunkOverlap);
        for (const sub of subChunks) {
          chunks.push(createChunk(sub, documentId, subjectId, chunkIndex++, pageNumber));
        }
        currentBuffer = "";
      }
    }
  }

  if (currentBuffer.trim().length >= minChunkLength) {
    chunks.push(createChunk(currentBuffer.trim(), documentId, subjectId, chunkIndex++, pageNumber));
  }

  return chunks;
}

function createChunk(
  content: string,
  documentId: string,
  subjectId: string,
  chunkIndex: number,
  pageNumber: number
): DocumentChunk {
  const hasEquations = content.includes("$") || content.includes("\\");
  const hasCodeBlock = content.includes("```");

  return {
    id: `chk-${documentId}-${chunkIndex}`,
    documentId,
    subjectId,
    chunkIndex,
    content: content.trim(),
    pageNumber,
    tokenCount: Math.ceil(content.length / 4), // standard approximation
    metadata: {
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

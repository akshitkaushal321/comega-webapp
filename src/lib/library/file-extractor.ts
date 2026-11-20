/**
 * lib/library/file-extractor.ts
 *
 * Client-side file content extraction utility for the Subject Library.
 * - Text/code files  → reads raw UTF-8 text via file.text()
 * - PDFs             → reads as base64 DataURL for Gemini inline injection
 * - DOCX / PPTX      → unzips the Office (OOXML) package and reads the text
 * - Legacy .doc/.ppt → returns null content (binary OLE format, not readable here)
 * - Other binary     → returns null content (unsupported for context extraction)
 *
 * The extracted `content` is what the AI Tutor later injects into the system
 * prompt as the subject knowledge base. Nothing is uploaded or persisted
 * server-side — everything lives in localStorage for the current session.
 */

export interface ExtractedFileContent {
  /** Plain text content (text/code files, DOCX, PPTX). Null for PDFs or unreadable files. */
  content: string | null;
  /** Base64 DataURL (for PDFs, so they can be injected as Gemini inline parts). */
  fileUrl: string | undefined;
  /** Whether the file is supported for AI analysis. */
  isSupported: boolean;
  /** Plain-language explanation shown to the user when the file can't be read. */
  reason?: string;
}

const TEXT_EXTENSIONS = new Set([
  "txt", "md", "csv", "json",
  "c", "cpp", "h", "hpp",
  "py", "java",
  "js", "jsx", "ts", "tsx",
  "html", "htm", "css", "scss", "sass",
  "sql", "sh", "bash", "xml", "yaml", "yml",
  "rs", "go", "rb", "php", "swift", "kt", "r",
]);

const DOCX_EXTENSIONS = new Set(["docx"]);
const PPTX_EXTENSIONS = new Set(["pptx"]);
const LEGACY_OFFICE_EXTENSIONS = new Set(["doc", "ppt", "xls"]);

const MAX_TEXT_CHARS = 60_000; // hard cap per file stored in localStorage

function getExtension(filename: string): string {
  return filename.split(".").pop()?.toLowerCase() ?? "";
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("Failed to read file as DataURL"));
    reader.readAsDataURL(file);
  });
}

/* ─── OOXML (.docx / .pptx) text extraction ────────────────────────────────
   A .docx is a ZIP archive containing word/document.xml. Browsers ship
   DecompressionStream("deflate-raw"), so we can unzip it without adding a
   dependency. Only the entries we need are decompressed. */

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  localHeaderOffset: number;
}

function readZipEntries(buffer: ArrayBuffer): ZipEntry[] {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const length = bytes.length;

  // End Of Central Directory record (signature 0x06054b50). A ZIP comment can
  // be up to 64 KB, so scan back from the end within that window.
  const scanFloor = Math.max(0, length - 66_000);
  let eocd = -1;
  for (let i = length - 22; i >= scanFloor; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a readable Office document.");

  const entryCount = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];

  for (let i = 0; i < entryCount; i += 1) {
    if (offset + 46 > length || view.getUint32(offset, true) !== 0x02014b50) break;
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    entries.push({
      method: view.getUint16(offset + 10, true),
      compressedSize: view.getUint32(offset + 20, true),
      localHeaderOffset: view.getUint32(offset + 42, true),
      // Some Windows archivers store "\" separators; normalize so part lookup works.
      name: new TextDecoder()
        .decode(bytes.subarray(offset + 46, offset + 46 + nameLength))
        .replace(/\\/g, "/"),
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }

  return entries;
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("This browser cannot read compressed Office documents.");
  }
  const stream = new Blob([bytes as unknown as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readZipEntryBuffer(
  buffer: ArrayBuffer,
  entry: ZipEntry
): Promise<Uint8Array> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const localOffset = entry.localHeaderOffset;
  if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
    throw new Error("Corrupted Office document.");
  }
  const nameLength = view.getUint16(localOffset + 26, true);
  const extraLength = view.getUint16(localOffset + 28, true);
  const dataStart = localOffset + 30 + nameLength + extraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (entry.compressedSize <= 0 || dataEnd > bytes.length) {
    throw new Error("Corrupted Office document.");
  }

  const raw = bytes.subarray(dataStart, dataEnd);
  if (entry.method === 0) return raw; // stored, no compression
  if (entry.method === 8) return inflateRaw(raw); // deflate
  throw new Error("Unsupported compression inside the Office document.");
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_match, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function tidyText(value: string): string {
  return value
    .replace(/\r/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function clampText(value: string): string {
  if (value.length <= MAX_TEXT_CHARS) return value;
  return `${value.slice(0, MAX_TEXT_CHARS)}\n\n[Content truncated — file is very large]`;
}

function docxXmlToText(xml: string): string {
  const withBreaks = xml
    .replace(/<w:tab[^>]*\/>/gi, "\t")
    .replace(/<w:br[^>]*\/>/gi, "\n")
    .replace(/<\/w:p>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  return tidyText(decodeXmlEntities(withBreaks));
}

async function extractDocxText(buffer: ArrayBuffer): Promise<string> {
  const entries = readZipEntries(buffer);
  const mainPart = entries.find((entry) => entry.name === "word/document.xml");
  if (!mainPart) throw new Error("This Word file has no readable document body.");
  const xml = new TextDecoder("utf-8").decode(await readZipEntryBuffer(buffer, mainPart));
  return docxXmlToText(xml);
}

async function extractPptxText(buffer: ArrayBuffer): Promise<string> {
  const entries = readZipEntries(buffer);
  const slides = entries
    .map((entry) => {
      const match = /^ppt\/slides\/slide(\d+)\.xml$/.exec(entry.name);
      return match ? { entry, index: Number(match[1]) } : null;
    })
    .filter((slide): slide is { entry: ZipEntry; index: number } => slide !== null)
    .sort((a, b) => a.index - b.index);

  if (slides.length === 0) throw new Error("This presentation has no readable slides.");

  const blocks: string[] = [];
  for (const { entry, index } of slides) {
    const xml = new TextDecoder("utf-8").decode(await readZipEntryBuffer(buffer, entry));
    const runs = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/gi)].map((match) =>
      decodeXmlEntities(match[1])
    );
    const text = tidyText(runs.join(" "));
    if (text) blocks.push(`Slide ${index}: ${text}`);
  }

  return blocks.join("\n\n");
}

/* ─── Public API ─────────────────────────────────────────────────────────── */

export async function extractFileContent(file: File): Promise<ExtractedFileContent> {
  const ext = getExtension(file.name);
  const isPdf = ext === "pdf" || file.type === "application/pdf";

  if (isPdf) {
    try {
      const fileUrl = await readAsDataUrl(file);
      return { content: null, fileUrl, isSupported: true };
    } catch {
      return {
        content: null,
        fileUrl: undefined,
        isSupported: false,
        reason: "The PDF could not be read. Try uploading it again.",
      };
    }
  }

  if (DOCX_EXTENSIONS.has(ext) || PPTX_EXTENSIONS.has(ext)) {
    try {
      const buffer = await file.arrayBuffer();
      const text = DOCX_EXTENSIONS.has(ext)
        ? await extractDocxText(buffer)
        : await extractPptxText(buffer);

      if (!text) {
        return {
          content: null,
          fileUrl: undefined,
          isSupported: false,
          reason: "This file contains no extractable text (it may be image-only).",
        };
      }

      return { content: clampText(text), fileUrl: undefined, isSupported: true };
    } catch {
      return {
        content: null,
        fileUrl: undefined,
        isSupported: false,
        reason:
          "This Office file could not be read. Re-save it as PDF or DOCX and upload it again.",
      };
    }
  }

  if (TEXT_EXTENSIONS.has(ext) || file.type.startsWith("text/")) {
    try {
      let text = await file.text();
      // Sanitize: remove null bytes (binary garbage)
      if (text.includes("\u0000")) {
        return {
          content: null,
          fileUrl: undefined,
          isSupported: false,
          reason: "This file is not readable as plain text.",
        };
      }
      // Truncate to prevent localStorage overflow
      if (text.length > MAX_TEXT_CHARS) {
        text = text.slice(0, MAX_TEXT_CHARS) + "\n\n[Content truncated — file is very large]";
      }
      return { content: text, fileUrl: undefined, isSupported: true };
    } catch {
      return {
        content: null,
        fileUrl: undefined,
        isSupported: false,
        reason: "This file could not be read.",
      };
    }
  }

  if (LEGACY_OFFICE_EXTENSIONS.has(ext)) {
    return {
      content: null,
      fileUrl: undefined,
      isSupported: false,
      reason: "Old .doc/.ppt files can't be read in the browser. Save as .docx or PDF and upload again.",
    };
  }

  if (file.type.startsWith("image/")) {
    return {
      content: null,
      fileUrl: undefined,
      isSupported: false,
      reason: "Images can't be used as subject context yet — attach them directly in the chat instead.",
    };
  }

  // Unsupported file type for AI context
  return {
    content: null,
    fileUrl: undefined,
    isSupported: false,
    reason: "This file type can't be read as text. Use PDF, DOCX, PPTX, TXT, MD, CSV or code files.",
  };
}

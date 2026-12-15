/**
 * Server-side Office (.docx/.pptx) text extraction for tutor attachments.
 *
 * Node's built-in zlib inflates OOXML parts — no new dependency. Mirrors the
 * client extractor's ZIP walking (central directory) so server and browser
 * reads agree. Throws on unreadable archives; callers decide how to degrade.
 */
import { inflateRawSync } from "node:zlib";

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  localHeaderOffset: number;
}

function readZipEntries(buffer: Buffer): ZipEntry[] {
  const length = buffer.length;
  const scanFloor = Math.max(0, length - 66_000);
  let eocd = -1;
  for (let i = length - 22; i >= scanFloor; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a readable Office document.");

  const entryCount = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt16LE(eocd + 16);
  const entries: ZipEntry[] = [];

  for (let i = 0; i < entryCount; i += 1) {
    if (offset + 46 > length || buffer.readUInt32LE(offset) !== 0x02014b50) break;
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    entries.push({
      method: buffer.readUInt16LE(offset + 10),
      compressedSize: buffer.readUInt32LE(offset + 20),
      localHeaderOffset: buffer.readUInt32LE(offset + 42),
      name: buffer
        .subarray(offset + 46, offset + 46 + nameLength)
        .toString("utf8")
        .replace(/\\/g, "/"),
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }

  return entries;
}

function readEntry(buffer: Buffer, entry: ZipEntry): string {
  const header = entry.localHeaderOffset;
  if (header + 30 > buffer.length || buffer.readUInt32LE(header) !== 0x04034b50) {
    throw new Error("Corrupt Office document entry.");
  }
  const nameLength = buffer.readUInt16LE(header + 26);
  const extraLength = buffer.readUInt16LE(header + 28);
  const dataStart = header + 30 + nameLength + extraLength;
  const dataEnd = Math.min(buffer.length, dataStart + entry.compressedSize);
  const compressed = buffer.subarray(dataStart, dataEnd);
  const inflated = entry.method === 0 ? compressed : inflateRawSync(compressed);
  return inflated.toString("utf8");
}

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&");
}

function docxXmlToText(xml: string): string {
  const withBreaks = xml
    .replace(/<w:tab[^>]+\/>/gi, "\t")
    .replace(/<w:br[^>]+\/>/gi, "\n")
    .replace(/<\/w:tc>/gi, " | ")
    .replace(/<\/w:tr>/gi, "\n")
    .replace(/<\/w:p>/gi, "\n");
  const text = decodeEntities(withBreaks.replace(/<[^>]+>/g, ""));
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function pptxXmlToText(xml: string): string {
  const withBreaks = xml
    .replace(/<\/a:p>/gi, "\n")
    .replace(/<a:br[^>]*>/gi, "\n");
  const text = decodeEntities(withBreaks.replace(/<[^>]+>/g, ""));
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join(" ");
}

/**
 * Extracts plain text from a base64-encoded .docx or .pptx attachment.
 * Preserves document order (paragraphs, table rows/cells, slides).
 * Throws when the archive is unreadable; returns "" when it contains no text.
 */
export function extractOfficeTextFromBase64(base64: string, filename: string): string {
  const buffer = Buffer.from(base64.replace(/\s/g, ""), "base64");
  const entries = readZipEntries(buffer);
  const byName = new Map(entries.map((entry) => [entry.name, entry]));
  const lowerName = filename.toLowerCase();

  if (lowerName.endsWith(".pptx")) {
    const slideEntries = entries
      .filter((entry) => /^ppt\/slides\/slide\d+\.xml$/i.test(entry.name))
      .sort((a, b) => {
        const num = (name: string) => Number(name.match(/slide(\d+)\.xml$/i)?.[1] ?? 0);
        return num(a.name) - num(b.name);
      });
    if (!slideEntries.length) return "";
    return slideEntries
      .map((entry, index) => {
        const text = pptxXmlToText(readEntry(buffer, entry));
        return text ? `[Slide ${index + 1}]\n${text}` : "";
      })
      .filter(Boolean)
      .join("\n\n");
  }

  // DOCX (default): main document body, then headers/footers.
  const main = byName.get("word/document.xml");
  if (!main) throw new Error("Not a readable Word document.");
  const parts = [docxXmlToText(readEntry(buffer, main))];
  const extras = entries
    .filter((entry) => /^word\/(header|footer)\d*\.xml$/i.test(entry.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of extras) {
    parts.push(docxXmlToText(readEntry(buffer, entry)));
  }
  return parts.filter(Boolean).join("\n");
}

export function isOfficeAttachment(name: string, mimeType: string): boolean {
  const mime = mimeType.toLowerCase();
  return (
    mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    mime === "application/vnd.openxmlformats-officedocument.presentationml.presentation" ||
    /\.(docx|pptx)$/i.test(name)
  );
}

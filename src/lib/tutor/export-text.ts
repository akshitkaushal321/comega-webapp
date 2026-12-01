import { stripChartBlocks } from "../ai/chart-parser.ts";

/**
 * Converts a Comega Markdown response into clean plain text suitable for
 * pasting into any app (Notepad, Word, Google Docs, email, chat) or saving
 * as a `.txt` file, while preserving code indentation verbatim.
 */
export function toPlainTextForClipboard(markdown: string): string {
  const withoutCharts = stripChartBlocks(markdown).replace(/\r\n/g, "\n");
  const lines = withoutCharts.split("\n");
  const output: string[] = [];
  let inCode = false;

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inCode = !inCode;
      continue;
    }

    if (inCode) {
      // Preserve exact leading whitespace, tabs, and code characters.
      output.push(line);
      continue;
    }

    let cleaned = line
      // Headings: "## Title" -> "Title"
      .replace(/^\s{0,3}#{1,6}\s+/, "")
      // Blockquotes: "> quote" -> "quote"
      .replace(/^\s*>\s?/, "")
      // Links: "[label](url)" -> "label (url)"
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1 ($2)")
      // Bold / italic / strikethrough / inline code markers
      .replace(/\*\*(.*?)\*\*/g, "$1")
      .replace(/__(.*?)__/g, "$1")
      .replace(/~~(.*?)~~/g, "$1")
      .replace(/`([^`]+)`/g, "$1");

    // Bullet points: normalize "* item" / "- item" -> "- item"
    cleaned = cleaned.replace(/^(\s*)\*\s+/, "$1- ");
    output.push(cleaned);
  }

  return output.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Writes clean `text/plain` content to the system clipboard so it can be
 * pasted into any editor or application without rich-text formatting issues.
 */
export async function copyAsPlainText(text: string): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.clipboard) {
    if (typeof ClipboardItem !== "undefined" && typeof navigator.clipboard.write === "function") {
      try {
        const blob = new Blob([text], { type: "text/plain" });
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
        return;
      } catch {
        // Fall through to writeText
      }
    }
    if (typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return;
    }
  }

  // Legacy DOM fallback
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  document.body.removeChild(textarea);
}

/**
 * Downloads the text as a UTF-8 `.txt` file.
 */
export function downloadAsTxtFile(text: string, filename = "comega-response.txt"): void {
  const safeName = filename.endsWith(".txt") ? filename : `${filename}.txt`;
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

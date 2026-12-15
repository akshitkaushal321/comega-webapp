"use client";

/**
 * AppContextMenu — the small right-click menu shared by the browser app and
 * the Electron desktop app (the desktop window loads this same web app, so
 * one renderer-side menu covers both).
 *
 * Right-clicking anywhere shows Select All / Cut / Copy / Paste, styled to
 * the app's dark monochrome identity. Cut/Copy enable only when text is
 * selected; Paste enables only over an editable target (input, textarea, or
 * contenteditable). Mouse-only: touch long-press keeps the platform default.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { ClipboardPaste, Copy, ListChecks, Scissors } from "lucide-react";
import { toast } from "sonner";

type EditableField = HTMLInputElement | HTMLTextAreaElement;

interface MenuState {
  x: number;
  y: number;
  /** Editable element the click landed in, if any. */
  editable: EditableField | HTMLElement | null;
  hasSelection: boolean;
}

const MENU_WIDTH = 188;
const MENU_HEIGHT = 152;

function isField(element: HTMLElement | null): element is EditableField {
  return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;
}

function findEditable(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  return target.closest<HTMLElement>('input, textarea, [contenteditable="true"], [contenteditable=""]');
}

function fieldSelection(field: EditableField): { start: number; end: number; text: string } | null {
  const start = field.selectionStart;
  const end = field.selectionEnd;
  if (start === null || end === null || start === end) return null;
  return { start, end, text: field.value.slice(start, end) };
}

function selectedText(editable: HTMLElement | null): string {
  if (isField(editable)) return fieldSelection(editable)?.text ?? "";
  return window.getSelection()?.toString() ?? "";
}

function copyText(text: string): void {
  if (!text) return;
  // execCommand first: it fires the native copy event (so any onCopy handlers
  // run) and needs no clipboard permission. Clipboard API is the fallback.
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  if (!copied) {
    void navigator.clipboard?.writeText(text).catch(() => undefined);
  }
}

function dispatchFieldInput(field: EditableField): void {
  field.dispatchEvent(new InputEvent("input", { bubbles: true, cancelable: true }));
}

export function AppContextMenu() {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const close = useCallback(() => setMenu(null), []);

  useEffect(() => {
    // Touch long-press keeps the platform behaviour; this menu is for mice.
    if (!window.matchMedia("(pointer: fine)").matches) return;

    const onContextMenu = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      // Right-clicking the menu itself just keeps it in place.
      if (target?.closest("[data-app-context-menu]")) {
        event.preventDefault();
        return;
      }
      event.preventDefault();

      const editable = findEditable(event.target);
      const hasSelection = isField(editable)
        ? fieldSelection(editable) !== null
        : (window.getSelection()?.toString().length ?? 0) > 0;

      const x = Math.max(8, Math.min(event.clientX, window.innerWidth - MENU_WIDTH - 8));
      const y = Math.max(8, Math.min(event.clientY, window.innerHeight - MENU_HEIGHT - 8));
      setMenu({ x, y, editable, hasSelection });
    };

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target?.closest("[data-app-context-menu]")) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };

    document.addEventListener("contextmenu", onContextMenu);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", close, { capture: true });
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("contextmenu", onContextMenu);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", close, { capture: true });
      window.removeEventListener("resize", close);
    };
  }, [close]);

  if (!menu) return null;

  const editable = menu.editable;
  const field = isField(editable) ? editable : null;
  const richEditable = editable && !field ? editable : null;
  const readOnly = field ? field.readOnly || field.disabled : false;
  const canCutCopy = menu.hasSelection;
  const canCut = canCutCopy && editable !== null && !readOnly;
  const canPaste = editable !== null && !readOnly;

  const handleSelectAll = () => {
    if (field) {
      field.focus();
      field.select();
    } else if (richEditable) {
      richEditable.focus();
      window.getSelection()?.selectAllChildren(richEditable);
    } else {
      window.getSelection()?.selectAllChildren(document.body);
    }
  };

  const handleCopy = () => {
    copyText(selectedText(editable));
  };

  const handleCut = () => {
    if (!editable || readOnly) return;
    copyText(selectedText(editable));
    if (field) {
      const selection = fieldSelection(field);
      if (!selection) return;
      field.focus();
      field.setRangeText("", selection.start, selection.end, "select");
      dispatchFieldInput(field);
    } else if (richEditable) {
      richEditable.focus();
      // Restore nothing fancy: the click was prevented from collapsing the
      // selection (menu mousedown), so delete acts on the selected range.
      try {
        document.execCommand("delete");
      } catch {
        /* selection already copied above */
      }
    }
  };

  const handlePaste = () => {
    if (!editable || readOnly) return;
    const insert = (text: string) => {
      if (!text) return;
      if (field) {
        field.focus();
        const start = field.selectionStart ?? field.value.length;
        const end = field.selectionEnd ?? start;
        field.setRangeText(text, start, end, "end");
        dispatchFieldInput(field);
        return;
      }
      richEditable?.focus();
      let inserted = false;
      try {
        inserted = document.execCommand("insertText", false, text);
      } catch {
        inserted = false;
      }
      if (!inserted) {
        const selection = window.getSelection();
        if (selection && selection.rangeCount > 0) {
          const range = selection.getRangeAt(0);
          range.deleteContents();
          const node = document.createTextNode(text);
          range.insertNode(node);
          range.setStartAfter(node);
          range.collapse(true);
          selection.removeAllRanges();
          selection.addRange(range);
        }
      }
    };

    if (navigator.clipboard?.readText) {
      void navigator.clipboard
        .readText()
        .then(insert)
        .catch(() => toast.error("Couldn't read the clipboard. Try Ctrl+V instead."));
    } else {
      toast.error("Paste isn't available in this browser. Try Ctrl+V instead.");
    }
  };

  const items = [
    { label: "Select All", icon: ListChecks, disabled: false, onSelect: handleSelectAll },
    { label: "Cut", icon: Scissors, disabled: !canCut, onSelect: handleCut },
    { label: "Copy", icon: Copy, disabled: !canCutCopy, onSelect: handleCopy },
    { label: "Paste", icon: ClipboardPaste, disabled: !canPaste, onSelect: handlePaste },
  ] as const;

  return (
    <div
      ref={menuRef}
      data-app-context-menu=""
      role="menu"
      aria-label="Edit"
      className="fixed z-[200] min-w-[188px] rounded-[12px] border border-white/10 bg-[#161618]/95 p-1 shadow-[0_16px_40px_rgba(0,0,0,0.55)] backdrop-blur-xl animate-fade-in"
      style={{ left: menu.x, top: menu.y }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          // Keep the underlying selection/focus intact, then run on click.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (item.disabled) return;
            item.onSelect();
            close();
          }}
          className="flex w-full items-center gap-2.5 rounded-[8px] px-2.5 py-[7px] text-left text-[13px] font-light text-zinc-200 transition-colors hover:bg-white/[0.08] disabled:pointer-events-none disabled:text-zinc-600"
        >
          <item.icon className="h-4 w-4 shrink-0 text-zinc-400" strokeWidth={1.75} />
          {item.label}
        </button>
      ))}
    </div>
  );
}

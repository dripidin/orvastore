"use client";

import { useEffect, useRef } from "react";

export interface DesignerShortcutHandlers {
  onUndo?: () => void;
  onRedo?: () => void;
  onSave?: () => void;
  onPublish?: () => void;
  onEscape?: () => void;
  onDelete?: () => void;
  onDuplicate?: () => void;
  onSelectAdjacent?: (direction: "next" | "previous") => void;
}

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || EDITABLE_TAGS.has(target.tagName);
}

/**
 * Global designer key bindings. Undo/redo and arrow navigation stay out of
 * the way while the caret is inside a text field; save and Escape are always
 * available.
 */
export function useDesignerShortcuts(handlers: DesignerShortcutHandlers, enabled = true) {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.altKey) return;

      const current = handlersRef.current;
      const key = event.key.toLowerCase();
      const mod = event.metaKey || event.ctrlKey;
      const editable = isEditableTarget(event.target);

      if (mod && key === "s") {
        event.preventDefault();
        if (event.shiftKey) current.onPublish?.();
        else current.onSave?.();
        return;
      }

      if (mod && !editable && (key === "z" || key === "y")) {
        event.preventDefault();
        const isRedo = key === "y" || event.shiftKey;
        if (isRedo) current.onRedo?.();
        else current.onUndo?.();
        return;
      }

      if (mod && !editable && key === "d") {
        event.preventDefault();
        current.onDuplicate?.();
        return;
      }

      if (mod) return;

      if (!editable && (key === "delete" || key === "backspace")) {
        event.preventDefault();
        current.onDelete?.();
        return;
      }

      if (key === "escape") {
        current.onEscape?.();
        return;
      }

      if (!editable && (key === "arrowdown" || key === "arrowup")) {
        event.preventDefault();
        current.onSelectAdjacent?.(key === "arrowdown" ? "next" : "previous");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled]);
}

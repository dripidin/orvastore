"use client";

import { useEffect, useRef } from "react";

/**
 * Debounced auto-save: fires `onSave` after `delayMs` of inactivity while
 * `isDirty` is true. Resets the timer on every config change. Does not fire
 * while a save is already in progress.
 */
export function useAutoSave(isDirty: boolean, saving: boolean, onSave: () => void, delayMs = 2000) {
  const saveRef = useRef(onSave);
  saveRef.current = onSave;

  useEffect(() => {
    if (!isDirty || saving) return;

    const timer = setTimeout(() => {
      saveRef.current();
    }, delayMs);

    return () => clearTimeout(timer);
  }, [isDirty, saving, delayMs]);
}

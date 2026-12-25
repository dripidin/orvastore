/** Returns the canonical `data-unsaved` attribute value for the dashboard-wide 3-point glow indicator. */
export function unsavedAttr(isDirty: boolean): "true" | undefined {
  return isDirty ? "true" : undefined;
}

/** Stable JSON serialization for comparing form drafts against their last saved snapshot. */
export function serializeUnsaved(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

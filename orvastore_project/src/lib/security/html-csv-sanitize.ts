/**
 * ORVA Store — Dual Client/Server XSS, CSV Formula, Pixel Path & Error Sanitization Helpers
 *
 * Zero server-only imports so client dashboards, storefront components,
 * and Next.js route handlers can share identical sanitization primitives.
 */

const PIXEL_PAGE_PATH_REGEX = /^\/[a-zA-Z0-9/_-]{0,120}$/;
const MAX_PIXEL_PAGES = 50;

/**
 * Serializes a value for safe embedding inside HTML `<script>` elements (e.g. JSON-LD or inline config),
 * preventing `</script>` breakouts and JS line-terminator syntax errors.
 */
export function safeJsonForScript(value: unknown): string {
  const json = JSON.stringify(value) ?? "null";
  return json
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Neutralizes CSV formula injection (DDE / Excel / LibreOffice Calc) and strips NUL bytes,
 * always returning a properly double-quoted CSV cell.
 */
export function sanitizeCsvCell(raw: unknown): string {
  let str = String(raw ?? "").replaceAll("\0", "");
  if (/^[\s\t\r]*[=+\-@]/.test(str) || /^[\t\r]/.test(str)) {
    str = `'${str}`;
  }
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

/**
 * Masks unexpected internal DB/network/IMAP error messages in production responses
 * while preserving detailed Error messages in development and test environments.
 */
export function safePublicErrorMessage(err: unknown, fallbackMessage: string): string {
  if (process.env.NODE_ENV === "production") {
    return fallbackMessage;
  }
  if (err instanceof Error) {
    return err.message || fallbackMessage;
  }
  if (
    typeof err === "object" &&
    err !== null &&
    "message" in err &&
    typeof (err as { message?: unknown }).message === "string"
  ) {
    return String((err as { message: string }).message) || fallbackMessage;
  }
  return fallbackMessage;
}

/**
 * Validates and deduplicates storefront pixel page path allowlists,
 * capping at 50 strict `/path` entries to prevent script injection.
 */
export function sanitizePixelPages(pages: unknown): string[] {
  if (!Array.isArray(pages)) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const entry of pages) {
    if (typeof entry !== "string") continue;
    const trimmed = entry.trim();
    if (!PIXEL_PAGE_PATH_REGEX.test(trimmed)) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
    if (result.length >= MAX_PIXEL_PAGES) break;
  }
  return result;
}

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/**
 * Escapes untrusted strings for safe HTML text and attribute interpolation
 * (e.g. printable thermal labels and commercial invoices).
 */
export function escapeHtml(raw: unknown): string {
  return String(raw ?? "")
    .replaceAll("\0", "")
    .replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

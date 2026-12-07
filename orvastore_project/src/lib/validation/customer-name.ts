export function parseStrictCustomerName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const clean = raw.replace(/\s+/g, " ").trim();
  if (clean.length < 2 || clean.length > 120) return null;
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x3c || code === 0x3e) {
      return null;
    }
  }
  if (!/[\p{L}]/u.test(clean)) return null;
  return clean;
}

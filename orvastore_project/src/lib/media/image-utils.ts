const CONFIGURED_IMAGE_HOSTS = new Set([
  "media.orva-store.com",
  "www.media.orva-store.com",
  "orva-store.com",
  "www.orva-store.com",
]);

/**
 * Returns true when Next.js `<Image>` should bypass `/_next/image` optimization
 * (empty strings, data/blob URLs, SVGs, or external hosts outside `remotePatterns`).
 */
export function shouldUseUnoptimizedImage(src: string | null | undefined): boolean {
  const clean = typeof src === "string" ? src.trim() : "";
  if (!clean) return true;
  if (clean.startsWith("data:") || clean.startsWith("blob:")) return true;
  const pathOnly = clean.toLowerCase().split("?")[0]?.split("#")[0] ?? "";
  if (pathOnly.endsWith(".svg")) return true;
  if (clean.startsWith("/") && !clean.startsWith("//")) return false;
  try {
    const parsed = new URL(clean.startsWith("//") ? `https:${clean}` : clean);
    return !CONFIGURED_IMAGE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return true;
  }
}

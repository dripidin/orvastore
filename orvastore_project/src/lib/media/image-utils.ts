const CONFIGURED_IMAGE_HOSTS = new Set([
  "media.orva-store.com",
  "www.media.orva-store.com",
  "orva-store.com",
  "www.orva-store.com",
]);

function resolveConfiguredImageHosts(): Set<string> {
  const envUrl =
    typeof process !== "undefined"
      ? (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "").trim()
      : "";
  if (!envUrl) return CONFIGURED_IMAGE_HOSTS;
  try {
    const host = new URL(envUrl).hostname.toLowerCase();
    if (host && !CONFIGURED_IMAGE_HOSTS.has(host)) {
      const next = new Set(CONFIGURED_IMAGE_HOSTS);
      next.add(host);
      return next;
    }
  } catch {
    // Ignore invalid env URL
  }
  return CONFIGURED_IMAGE_HOSTS;
}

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
    return !resolveConfiguredImageHosts().has(parsed.hostname.toLowerCase());
  } catch {
    return true;
  }
}

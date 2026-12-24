import { buildMetaPixelHeadScript, type MetaPixelScope, sanitizeMetaPixelId } from "@/lib/analytics/meta-pixel";

export interface MetaPixelHeadScriptProps {
  pixelId?: string;
  enabled?: boolean;
  scope?: MetaPixelScope;
  pages?: string[];
  usdToDzdRate?: number;
}

/**
 * Renders the Meta Pixel `<head>` bootstrap immediately during HTML parse (before React hydration)
 * across storefront pages while excluding `/dashboard` and `/auth` routes.
 */
export function MetaPixelHeadScript({
  pixelId,
  enabled = true,
  scope = "all",
  pages = [],
  usdToDzdRate,
}: MetaPixelHeadScriptProps) {
  const activePixelId =
    pixelId !== undefined
      ? sanitizeMetaPixelId(pixelId)
      : sanitizeMetaPixelId(process.env.NEXT_PUBLIC_META_PIXEL_ID || process.env.META_PIXEL_ID);

  if (!enabled || !activePixelId) {
    return null;
  }

  const code = buildMetaPixelHeadScript({
    pixelId: activePixelId,
    enabled,
    scope,
    pages,
    usdToDzdRate,
  });

  if (!code) return null;

  return (
    <script
      id="meta-pixel-base"
      suppressHydrationWarning
      // biome-ignore lint/security/noDangerouslySetInnerHtml: Validated Meta Pixel ID head bootstrap snippet
      dangerouslySetInnerHTML={{ __html: code }}
    />
  );
}

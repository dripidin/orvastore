import { NextResponse } from "next/server";

import { listPublishedProducts } from "@/lib/catalog/server";
import { escapeXml } from "@/lib/integrations/apps-extensions";
import { ORVA_CANONICAL_ORIGIN } from "@/lib/seo/storefront-schema";
import { getAdminSettingsInternal } from "@/lib/settings/server";

export const dynamic = "force-dynamic";

function absolutizeUrl(raw: string): string {
  const cleaned = (raw || "").trim();
  if (!cleaned) return ORVA_CANONICAL_ORIGIN;
  if (cleaned.startsWith("https://") || cleaned.startsWith("http://")) return cleaned;
  return `${ORVA_CANONICAL_ORIGIN}${cleaned.startsWith("/") ? cleaned : `/${cleaned}`}`;
}

/**
 * Meta Commerce & Google Merchant compatible XML catalog feed of published storefront products.
 */
export async function GET() {
  const settings = await getAdminSettingsInternal().catch(() => null);
  if (settings?.appsExtensions && !settings.appsExtensions.catalogFeedEnabled) {
    return new NextResponse("Catalog XML feed is disabled in store settings.", { status: 404 });
  }

  const products = await listPublishedProducts();
  const brandTitle = escapeXml(settings?.store.brandName ?? "ORVA Store");

  const itemsXml = products
    .map((p) => {
      const link = `${ORVA_CANONICAL_ORIGIN}${p.route}`;
      const imageLink = absolutizeUrl(p.landing.heroImage || p.images[0] || "/images/orva-logo.png");
      const availability = p.showOutOfStock || p.stockQuantity <= 0 ? "out of stock" : "in stock";
      const salePriceXml =
        p.originalPriceDzd && p.originalPriceDzd > p.priceDzd
          ? `\n      <g:price>${p.originalPriceDzd} DZD</g:price>\n      <g:sale_price>${p.priceDzd} DZD</g:sale_price>`
          : `\n      <g:price>${p.priceDzd} DZD</g:price>`;

      return `    <item>
      <g:id>${escapeXml(p.packId)}</g:id>
      <g:title>${escapeXml(p.title)}</g:title>
      <g:description>${escapeXml(p.subtitle || p.description || p.title)}</g:description>
      <g:link>${escapeXml(link)}</g:link>
      <g:image_link>${escapeXml(imageLink)}</g:image_link>
      <g:condition>new</g:condition>
      <g:availability>${availability}</g:availability>${salePriceXml}
      <g:brand>${brandTitle}</g:brand>
    </item>`;
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>${brandTitle}</title>
    <link>${ORVA_CANONICAL_ORIGIN}/</link>
    <description>Official ORVA Store DZ Product Catalog Feed</description>
${itemsXml}
  </channel>
</rss>`;

  return new NextResponse(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=300",
    },
  });
}

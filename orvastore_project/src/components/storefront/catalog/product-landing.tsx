import type { Metadata } from "next";

import { DynamicPackLayout } from "@/components/storefront/pack/dynamic-pack-layout";
import type { StorefrontCatalogPreviewItem } from "@/components/storefront/pack/storefront-cms-section";
import { listPublishedProducts } from "@/lib/catalog/server";
import type { StoreProduct } from "@/lib/catalog/types";
import { safeJsonForScript } from "@/lib/security/html-csv-sanitize";
import { buildProductPageJsonLd } from "@/lib/seo/storefront-schema";
import { getCachedPublicSettingsSnapshot } from "@/lib/settings/server";

export function productMetadata(product: StoreProduct): Metadata {
  const { landing } = product;
  const canonicalUrl = `https://orva-store.com${product.route}`;
  return {
    title: landing.seo.title,
    description: landing.seo.description,
    keywords: landing.seo.keywords,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: landing.seo.title,
      description: landing.seo.description,
      url: canonicalUrl,
      images: [{ url: landing.heroImage, alt: landing.heroImageAlt }],
      locale: "ar_DZ",
      type: "website",
    },
  };
}

/** Server wrapper: picks the recommended product from the live catalog and renders the landing page. */
export async function ProductLanding({ product }: { product: StoreProduct }) {
  const [published, settings] = await Promise.all([listPublishedProducts(), getCachedPublicSettingsSnapshot()]);
  const others = published.filter((p) => p.id !== product.id);
  const related =
    others.find((p) => p.packId === product.landing.crossSellTargetId) ??
    others.find((p) => !p.showOutOfStock) ??
    others[0] ??
    null;

  const catalogProducts: StorefrontCatalogPreviewItem[] = published.map((p) => ({
    id: p.id,
    title: p.title,
    slug: p.slug,
    route: p.route,
    heroImage: p.landing.heroImage || p.images[0] || "",
    priceDzd: p.priceDzd,
    originalPriceDzd: p.originalPriceDzd,
    categoryId: p.categoryId ?? null,
  }));

  const jsonLd = buildProductPageJsonLd(product);

  return (
    <>
      <script
        type="application/ld+json"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: Serializes escaped Schema.org Product + BreadcrumbList via safeJsonForScript
        dangerouslySetInnerHTML={{ __html: safeJsonForScript(jsonLd) }}
      />
      <DynamicPackLayout
        packId={product.packId}
        pack={product.landing}
        layout={product.layout}
        pageSchema={product.pageSchema}
        catalogProducts={catalogProducts}
        categoryId={product.categoryId ?? null}
        categoryName={product.categoryName ?? null}
        related={related?.landing ?? null}
        showOutOfStock={product.showOutOfStock}
        shippingPolicy={product.shippingPolicy}
        optionGroups={product.optionGroups}
        variants={product.variants}
        customFields={product.customFields}
        extraImages={product.images}
        themeTemplate={settings.store.themeTemplate}
        spreeTheme={settings.store.spreeTheme}
        codFormConfig={settings.store.codFormConfig}
      />
    </>
  );
}

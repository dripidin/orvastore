import { notFound } from "next/navigation";

import type { Metadata } from "next";

import { ProductLanding, productMetadata } from "@/components/storefront/catalog/product-landing";
import { getPublishedProductBySlug, listPublishedProducts } from "@/lib/catalog/server";
import { getCachedPublicSettingsSnapshot } from "@/lib/settings/server";

export const revalidate = 60;
export const dynamicParams = true;

const FALLBACK_STATIC_SLUGS = ["pack1", "pack2", "pack3"] as const;

export async function generateStaticParams(): Promise<Array<{ slug: string }>> {
  try {
    const products = await listPublishedProducts();
    if (products.length > 0) {
      return products.map((p) => ({ slug: p.slug }));
    }
  } catch {
    // Fall back to canonical slugs when DB is unavailable at build time
  }
  return FALLBACK_STATIC_SLUGS.map((slug) => ({ slug }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await getPublishedProductBySlug(decodeURIComponent((await params).slug));
  return product ? productMetadata(product) : { title: "المنتج غير متوفر | متجر أورفا" };
}

export default async function ProductPage({ params }: Props) {
  const slug = decodeURIComponent((await params).slug);
  const [product] = await Promise.all([
    getPublishedProductBySlug(slug),
    listPublishedProducts(),
    getCachedPublicSettingsSnapshot(),
  ]);
  if (!product) notFound();
  return <ProductLanding product={product} />;
}

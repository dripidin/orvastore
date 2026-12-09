import { notFound } from "next/navigation";

import type { Metadata } from "next";

import { ProductLanding, productMetadata } from "@/components/storefront/catalog/product-landing";
import { getPublishedProductBySlug, listPublishedProducts } from "@/lib/catalog/server";
import { getCachedPublicSettingsSnapshot } from "@/lib/settings/server";

export const dynamic = "force-dynamic";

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

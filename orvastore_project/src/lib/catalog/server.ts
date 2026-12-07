import { type PackBoxItem, STOREFRONT_PACKS, type StorefrontPack } from "@/data/storefront-packs";
import { adminListCategories } from "@/lib/categories/server";
import type { CategoryRecord } from "@/lib/categories/types";
import { getDatabaseClient } from "@/lib/db";
import { uploadMediaBuffer, uploadMediaDataUrl } from "@/lib/media/hostinger-media";
import { createDefaultLayoutConfig, type ProductPageLayoutConfig } from "@/lib/repository/layout-types";
import type { Product, ProductStatus } from "@/lib/repository/product-types";

import {
  type CatalogStatus,
  type LandingOverrides,
  packIdFromSlug,
  productRoute,
  type StoreProduct,
  slugify,
} from "./types";

/* eslint-disable @typescript-eslint/no-explicit-any */
type ProductRow = {
  id: string;
  name: string;
  name_fr: string | null;
  slug: string;
  sku: string | null;
  short_description: string | null;
  description: string | null;
  base_price: number | string;
  original_price: number | string | null;
  status: CatalogStatus;
  is_featured: boolean | null;
  stock_quantity: number | null;
  metadata: Record<string, any> | null;
  created_at: string;
  updated_at: string;
};

const LEGACY_BY_SLUG: Record<string, StorefrontPack> = {
  pack1: STOREFRONT_PACKS.PACK1,
  pack2: STOREFRONT_PACKS.PACK2,
  pack3: STOREFRONT_PACKS.PACK3,
};

function db(): any {
  return getDatabaseClient() as any;
}

function num(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function rowImages(row: ProductRow): string[] {
  const meta = row.metadata ?? {};
  if (Array.isArray(meta.images) && meta.images.length > 0) return meta.images.map(String);
  const legacy = LEGACY_BY_SLUG[row.slug];
  if (legacy) return [legacy.heroImage, legacy.allProductsImage];
  return ["/placeholder.svg"];
}

function boxItemsFromList(items: string[]): PackBoxItem[] {
  return items.map((name, i) => ({ id: i + 1, name, tag: "", desc: "", iconName: "Wrench" as const }));
}

/** Builds the landing-page content for a product: admin data first, legacy pack copy as fallback. */
function buildLanding(row: ProductRow, images: string[]): StorefrontPack {
  const meta = row.metadata ?? {};
  const landing: LandingOverrides = meta.landing ?? {};
  const legacy = LEGACY_BY_SLUG[row.slug];
  const price = num(row.base_price);
  const original = row.original_price == null ? null : num(row.original_price);
  const subtitle = meta.subtitle || row.short_description || legacy?.subtitleAr || "";
  const description = row.description || legacy?.descriptionAr || subtitle;
  const seedItems: string[] = Array.isArray(meta.items) ? meta.items.map(String) : [];
  const highlights =
    landing.highlightsAr && landing.highlightsAr.length > 0
      ? landing.highlightsAr
      : (legacy?.highlightsAr ?? seedItems);
  const boxItems =
    landing.boxItems && landing.boxItems.length > 0
      ? landing.boxItems
      : (legacy?.boxItems ?? boxItemsFromList(highlights));
  const originalPrice = original && original > price ? original : price;

  return {
    id: packIdFromSlug(row.slug),
    slug: row.slug,
    route: productRoute(row.slug),
    nameAr: row.name,
    nameFr: row.name_fr ?? legacy?.nameFr ?? row.name,
    subtitleAr: subtitle,
    badgeAr: landing.badgeAr ?? legacy?.badgeAr ?? "عرض خاص",
    badgeColor: legacy?.badgeColor ?? "bg-amber-600",
    priceDzd: price,
    alternatePriceDzd: landing.alternatePriceDzd ?? legacy?.alternatePriceDzd,
    originalPriceDzd: originalPrice,
    savingsDzd: Math.max(0, originalPrice - price),
    rating: landing.rating ?? legacy?.rating ?? 4.9,
    reviewsCount: landing.reviewsCount ?? legacy?.reviewsCount ?? 0,
    heroImage: images[0],
    allProductsImage: images[1] ?? images[0],
    heroImageAlt: row.name,
    descriptionAr: description,
    highlightsAr: highlights,
    boxItems,
    crossSellTargetId: landing.crossSellSlug
      ? packIdFromSlug(landing.crossSellSlug)
      : (legacy?.crossSellTargetId ?? ""),
    crossSellHeading: legacy?.crossSellHeading ?? "منتجات أخرى قد تعجبك",
    crossSellSubtitle:
      legacy?.crossSellSubtitle ?? "اكتشف باقي منتجات متجر أورفا بنفس شروط التوصيل والدفع عند الاستلام",
    crossSellCtaText: legacy?.crossSellCtaText ?? "شاهد المنتج",
    seo: {
      title:
        landing.seoTitle || `${row.name} — ${new Intl.NumberFormat("fr-DZ").format(price)} د.ج | متجر أورفا ORVA Store`,
      description: landing.seoDescription || description,
      keywords: legacy?.seo.keywords ?? [row.name, "ORVA", "الجزائر", "الدفع عند الاستلام"],
    },
  };
}

function toStoreProduct(row: ProductRow, categoryMap?: Map<string, CategoryRecord>): StoreProduct {
  const meta = row.metadata ?? {};
  const images = rowImages(row);
  const categoryId = (row as ProductRow & { category_id?: string | null }).category_id ?? null;
  const cat = categoryId ? categoryMap?.get(categoryId) : undefined;
  const parentCat = cat?.parent_id ? categoryMap?.get(cat.parent_id) : undefined;
  const categoryPath = cat ? (parentCat ? `${parentCat.name} / ${cat.name}` : cat.name) : null;
  return {
    id: row.id,
    slug: row.slug,
    packId: packIdFromSlug(row.slug),
    route: productRoute(row.slug),
    sku: row.sku ?? "",
    title: row.name,
    subtitle: meta.subtitle || row.short_description || "",
    description: row.description ?? "",
    priceDzd: num(row.base_price),
    originalPriceDzd: row.original_price == null ? null : num(row.original_price),
    images,
    stockQuantity: num(row.stock_quantity),
    showOutOfStock: meta.landing?.showOutOfStock === true,
    status: row.status,
    isFeatured: row.is_featured !== false,
    sortOrder: num(meta.sortOrder, 100),
    categoryId,
    categoryName: cat?.name ?? null,
    categorySlug: cat?.slug ?? null,
    categoryIcon: cat?.icon_name ?? null,
    categoryPath,
    updatedAt: row.updated_at,
    landing: buildLanding(row, images),
    layout: meta.layout ?? null,
  };
}

/** Static fallback when the database is unreachable, so the store never renders empty. */
function legacyFallback(): StoreProduct[] {
  return Object.values(LEGACY_BY_SLUG).map((pack, i) =>
    toStoreProduct({
      id: `legacy-${pack.slug}`,
      name: pack.nameAr,
      name_fr: pack.nameFr,
      slug: pack.slug,
      sku: pack.id,
      short_description: pack.subtitleAr,
      description: pack.descriptionAr,
      base_price: pack.priceDzd,
      original_price: pack.originalPriceDzd,
      status: "PUBLISHED",
      is_featured: true,
      stock_quantity: 50,
      metadata: { sortOrder: i + 1 },
      created_at: "",
      updated_at: "",
    }),
  );
}

function sortProducts(list: StoreProduct[]): StoreProduct[] {
  return [...list].sort((a, b) => a.sortOrder - b.sortOrder || a.priceDzd - b.priceDzd);
}

// ── Storefront reads ─────────────────────────────────────────────────────────

async function readCategoryLookupMap(): Promise<Map<string, CategoryRecord>> {
  try {
    const { categories } = await adminListCategories();
    return new Map(categories.map((c) => [c.id, c]));
  } catch {
    return new Map();
  }
}

export async function listPublishedProducts(): Promise<StoreProduct[]> {
  try {
    const [{ data, error }, categoryMap] = await Promise.all([
      db().from("products").select("*").eq("status", "PUBLISHED"),
      readCategoryLookupMap(),
    ]);
    if (error) throw error;
    return sortProducts((data as ProductRow[]).map((row) => toStoreProduct(row, categoryMap)));
  } catch (err) {
    console.warn("[catalog] listPublishedProducts fallback:", err);
    return legacyFallback();
  }
}

export async function getPublishedProductBySlug(slug: string): Promise<StoreProduct | null> {
  try {
    const [{ data, error }, categoryMap] = await Promise.all([
      db().from("products").select("*").eq("slug", slug).eq("status", "PUBLISHED").maybeSingle(),
      readCategoryLookupMap(),
    ]);
    if (error) throw error;
    return data ? toStoreProduct(data as ProductRow, categoryMap) : null;
  } catch (err) {
    console.warn("[catalog] getPublishedProductBySlug fallback:", err);
    return legacyFallback().find((p) => p.slug === slug) ?? null;
  }
}

/** Published products ranked by number of (non-cancelled) orders; ties fall back to catalog order. */
export async function listBestSellers(limit = 2, published?: StoreProduct[]): Promise<StoreProduct[]> {
  const products = published ?? (await listPublishedProducts());
  const counts = new Map<string, number>();
  try {
    const { data, error } = await db()
      .from("orders")
      .select("pack_id, status")
      .not("pack_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(5000);
    if (error) throw error;
    for (const row of data ?? []) {
      const status = String(row.status || "").toUpperCase();
      if (status === "CANCELLED" || status === "DELETED") continue;
      const key = String(row.pack_id).toUpperCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  } catch (err) {
    console.warn("[catalog] listBestSellers: order counts unavailable:", err);
  }
  return products
    .map((p, index) => ({ p, index, n: counts.get(p.packId) ?? 0 }))
    .sort((a, b) => b.n - a.n || a.index - b.index)
    .slice(0, limit)
    .map((x) => x.p);
}

/** Accepted unit prices for an order line, read from the DB (null = product unknown / DB offline). */
export async function getAllowedPricesForPack(packId: string): Promise<number[] | null> {
  try {
    const { data, error } = await db()
      .from("products")
      .select("base_price, metadata, status")
      .eq("slug", packId.toLowerCase())
      .maybeSingle();
    if (error) return null;
    if (data?.status !== "PUBLISHED") return [];
    const prices = [num(data.base_price)];
    const alt = data.metadata?.landing?.alternatePriceDzd;
    if (alt) prices.push(num(alt));
    return prices;
  } catch {
    return null;
  }
}

// ── Admin (dashboard) ────────────────────────────────────────────────────────

const STATUS_TO_DB: Record<ProductStatus, CatalogStatus> = {
  active: "PUBLISHED",
  draft: "DRAFT",
  archived: "ARCHIVED",
};
const STATUS_FROM_DB: Record<CatalogStatus, ProductStatus> = {
  PUBLISHED: "active",
  DRAFT: "draft",
  ARCHIVED: "archived",
};

async function readPrivate(ids: string[]): Promise<Map<string, { purchase: number; marketing: number }>> {
  const map = new Map<string, { purchase: number; marketing: number }>();
  if (ids.length === 0) return map;
  try {
    const { data } = await db().from("product_private").select("*").in("product_id", ids);
    for (const r of data ?? []) {
      map.set(r.product_id, { purchase: num(r.purchase_cost), marketing: num(r.marketing_cost_per_order) });
    }
  } catch {
    // migration not applied yet: costs default to 0
  }
  return map;
}

async function readCampaignLinksMap(ids: string[]): Promise<Map<string, Product["metaAdsLinks"]>> {
  const map = new Map<string, NonNullable<Product["metaAdsLinks"]>>();
  if (ids.length === 0) return map;
  try {
    const { data, error } = await db().from("product_campaign_links").select("*").in("product_id", ids);
    if (error || !Array.isArray(data)) return map;
    for (const r of data) {
      const pid = String(r.product_id);
      const list = map.get(pid) ?? [];
      list.push({
        id: String(r.id),
        enabled: r.enabled !== false,
        campaignId: r.campaign_id ?? null,
        campaignName: r.campaign_name ?? null,
        adsetId: r.adset_id ?? null,
        adsetName: r.adset_name ?? null,
        adId: r.ad_id ?? null,
        adName: r.ad_name ?? null,
        costMode: r.cost_mode || "campaign_budget_cpa",
        campaignSpendUsd: r.campaign_spend_usd != null ? Number(r.campaign_spend_usd) : null,
        campaignSpendDzd: r.campaign_spend_dzd != null ? Number(r.campaign_spend_dzd) : null,
        exchangeRateDzd: r.exchange_rate_dzd != null ? Number(r.exchange_rate_dzd) : 245,
        attributedOrdersCount: r.attributed_orders_count != null ? Number(r.attributed_orders_count) : null,
        allocationWeight: r.allocation_weight != null ? Number(r.allocation_weight) : 1,
        isPrimary: Boolean(r.is_primary),
        computedCpaDzd: Number(r.computed_cpa_dzd ?? 0),
        lastSyncedAt: r.last_synced_at ?? null,
      });
      map.set(pid, list);
    }
  } catch {
    // Migration pending fallback -> metadata.metaAdsLinks
  }
  return map;
}

async function writeCampaignLinks(productId: string, links: NonNullable<Product["metaAdsLinks"]>) {
  try {
    await db().from("product_campaign_links").delete().eq("product_id", productId);
    if (links.length === 0) return;
    const rows = links.map((l, idx) => ({
      product_id: productId,
      campaign_key:
        (l.campaignId?.trim() && `fb:${l.campaignId.trim()}`) ||
        (l.campaignName?.trim() && `utm:${l.campaignName.trim()}`) ||
        l.id ||
        `lnk-${idx}`,
      campaign_id: l.campaignId?.trim() || null,
      campaign_name: l.campaignName?.trim() || null,
      adset_id: l.adsetId?.trim() || null,
      adset_name: l.adsetName?.trim() || null,
      ad_id: l.adId?.trim() || null,
      ad_name: l.adName?.trim() || null,
      cost_mode: l.costMode || "campaign_budget_cpa",
      campaign_spend_usd: l.campaignSpendUsd ?? 0,
      campaign_spend_dzd: l.campaignSpendDzd ?? 0,
      exchange_rate_dzd: l.exchangeRateDzd ?? 245,
      attributed_orders_count: Math.max(1, Math.round(Number(l.attributedOrdersCount ?? 1))),
      allocation_weight: Math.max(0.01, Number(l.allocationWeight ?? 1)),
      computed_cpa_dzd: Math.max(0, Math.round(Number(l.computedCpaDzd ?? 0))),
      is_primary: l.isPrimary ?? idx === 0,
      enabled: l.enabled !== false,
      last_synced_at: l.lastSyncedAt || new Date().toISOString(),
    }));
    await db().from("product_campaign_links").insert(rows);
  } catch {
    // Graceful skip when live DB lacks product_campaign_links
  }
}

function toAdminProduct(
  row: ProductRow,
  priv?: { purchase: number; marketing: number },
  categoryMap?: Map<string, CategoryRecord>,
  tableLinks?: Product["metaAdsLinks"],
): Product {
  const sp = toStoreProduct(row, categoryMap);
  const rawMeta = (row.metadata ?? {}) as Record<string, any>;
  const legacySingle =
    rawMeta.metaAdsLink && typeof rawMeta.metaAdsLink === "object"
      ? (rawMeta.metaAdsLink as NonNullable<Product["metaAdsLink"]>)
      : null;
  const metaListFromMeta = Array.isArray(rawMeta.metaAdsLinks)
    ? (rawMeta.metaAdsLinks as NonNullable<Product["metaAdsLinks"]>)
    : [];
  const resolvedLinks =
    tableLinks && tableLinks.length > 0
      ? tableLinks
      : metaListFromMeta.length > 0
        ? metaListFromMeta
        : legacySingle
          ? [legacySingle]
          : [];
  const primaryLink =
    resolvedLinks.find((l) => l.isPrimary && l.enabled) ?? resolvedLinks.find((l) => l.enabled) ?? legacySingle ?? null;

  const activeWeighted = resolvedLinks.filter((l) => l.enabled && Number(l.computedCpaDzd) > 0);
  let weightedCpa = 0;
  if (activeWeighted.length > 0) {
    let sum = 0;
    let weights = 0;
    for (const l of activeWeighted) {
      const w = Math.max(0.01, Number(l.allocationWeight ?? l.attributedOrdersCount ?? 1));
      sum += Number(l.computedCpaDzd) * w;
      weights += w;
    }
    weightedCpa = weights > 0 ? Math.round(sum / weights) : 0;
  }

  const resolvedMarketingCost =
    priv?.marketing && priv.marketing > 0
      ? priv.marketing
      : weightedCpa > 0
        ? weightedCpa
        : primaryLink?.enabled && Number(primaryLink.computedCpaDzd) > 0
          ? Math.round(Number(primaryLink.computedCpaDzd))
          : num(rawMeta.marketingCostPerOrder, 0);
  const resolvedPurchaseCost = priv?.purchase && priv.purchase > 0 ? priv.purchase : num(rawMeta.purchaseCost, 0);

  return {
    id: row.id,
    sku: row.sku ?? "",
    title: row.name,
    subtitle: sp.subtitle,
    description: row.description ?? "",
    images: sp.images,
    sellingPrice: sp.priceDzd,
    purchaseCost: resolvedPurchaseCost,
    marketingCostPerOrder: resolvedMarketingCost,
    metaAdsLink: primaryLink,
    metaAdsLinks: resolvedLinks,
    stockQuantity: sp.stockQuantity,
    lowStockThreshold: num(row.metadata?.lowStockThreshold, 5),
    status: STATUS_FROM_DB[row.status] ?? "draft",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    slug: row.slug,
    publicUrl: sp.route,
    originalPrice: sp.originalPriceDzd,
    highlights: sp.landing.highlightsAr,
    layout: sp.layout,
    layoutDraft: row.metadata?.layoutDraft ?? null,
    showOutOfStock: sp.showOutOfStock,
    categoryId: sp.categoryId ?? null,
    categoryName: sp.categoryName ?? null,
    categoryIcon: sp.categoryIcon ?? null,
    categoryPath: sp.categoryPath ?? null,
  };
}

export async function adminListProducts(): Promise<Product[]> {
  try {
    const [{ data, error }, categoryMap] = await Promise.all([
      db().from("products").select("*").order("created_at", { ascending: true }),
      readCategoryLookupMap(),
    ]);
    if (error) throw new Error(error.message);
    const rows = data as ProductRow[];
    const ids = rows.map((r) => r.id);
    const [priv, linksMap] = await Promise.all([readPrivate(ids), readCampaignLinksMap(ids)]);
    return rows.map((r) => toAdminProduct(r, priv.get(r.id), categoryMap, linksMap.get(r.id)));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || "");
    if (
      process.env.NODE_ENV === "development" &&
      /Access denied for user|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH|Database connection is not configured/i.test(
        msg,
      )
    ) {
      const now = new Date().toISOString();
      return legacyFallback().map((sp) => ({
        id: sp.id,
        sku: sp.sku || sp.packId,
        title: sp.title,
        subtitle: sp.subtitle,
        description: sp.description,
        images: sp.images,
        sellingPrice: sp.priceDzd,
        purchaseCost: 0,
        marketingCostPerOrder: 0,
        stockQuantity: sp.stockQuantity,
        lowStockThreshold: 5,
        status: "active",
        createdAt: now,
        updatedAt: now,
        slug: sp.slug,
        publicUrl: sp.route,
        originalPrice: sp.originalPriceDzd ?? undefined,
      }));
    }
    throw err;
  }
}

export async function adminGetProduct(id: string): Promise<Product | null> {
  const [{ data, error }, categoryMap] = await Promise.all([
    db().from("products").select("*").eq("id", id).maybeSingle(),
    readCategoryLookupMap(),
  ]);
  if (error) throw new Error(error.message);
  if (!data) return null;
  const [priv, linksMap] = await Promise.all([readPrivate([id]), readCampaignLinksMap([id])]);
  return toAdminProduct(data as ProductRow, priv.get(id), categoryMap, linksMap.get(id));
}

async function uniqueSlug(base: string): Promise<string> {
  let slug = base;
  for (let i = 2; i < 50; i++) {
    const { data } = await db().from("products").select("id").eq("slug", slug).maybeSingle();
    if (!data) return slug;
    slug = `${base}-${i}`;
  }
  return `${base}-${Date.now().toString(36)}`;
}

async function writePrivate(id: string, input: Partial<Product>) {
  if (input.purchaseCost === undefined && input.marketingCostPerOrder === undefined) return;
  try {
    const { data } = await db().from("product_private").select("*").eq("product_id", id).maybeSingle();
    await db()
      .from("product_private")
      .upsert({
        product_id: id,
        purchase_cost: input.purchaseCost ?? data?.purchase_cost ?? 0,
        marketing_cost_per_order: input.marketingCostPerOrder ?? data?.marketing_cost_per_order ?? 0,
        updated_at: new Date().toISOString(),
      });
  } catch (err) {
    console.warn("[catalog] product_private write skipped (run migration 20261111_000003):", err);
  }
}

export interface AdminProductInput extends Partial<Product> {
  layout?: ProductPageLayoutConfig;
  layoutDraft?: ProductPageLayoutConfig | null;
  landing?: LandingOverrides;
}

export async function adminCreateProduct(input: AdminProductInput): Promise<Product> {
  const title = (input.title ?? "").trim();
  if (title.length < 2) throw new Error("اسم المنتج مطلوب");
  const price = num(input.sellingPrice);
  if (price <= 0) throw new Error("سعر البيع غير صالح");

  const slug = await uniqueSlug(slugify(input.slug || input.sku || title));
  const normalizedLinks = input.metaAdsLinks ?? (input.metaAdsLink ? [input.metaAdsLink] : []);
  const primaryFromLinks =
    normalizedLinks.find((l) => l.isPrimary && l.enabled) ??
    normalizedLinks.find((l) => l.enabled) ??
    input.metaAdsLink ??
    null;

  const resolvedMarketingCost =
    primaryFromLinks?.enabled && Number(primaryFromLinks.computedCpaDzd) > 0
      ? Math.round(Number(primaryFromLinks.computedCpaDzd))
      : num(input.marketingCostPerOrder, 0);
  const metadata: Record<string, any> = {
    subtitle: input.subtitle ?? "",
    images: input.images?.length ? input.images : [],
    lowStockThreshold: input.lowStockThreshold ?? 5,
    sortOrder: 100,
    landing: { highlightsAr: input.highlights ?? [], showOutOfStock: input.showOutOfStock === true },
    layout: input.layout ?? createDefaultLayoutConfig(slug),
    purchaseCost: num(input.purchaseCost, 0),
    marketingCostPerOrder: resolvedMarketingCost,
    ...(primaryFromLinks !== undefined ? { metaAdsLink: primaryFromLinks } : {}),
    ...(normalizedLinks.length > 0 ? { metaAdsLinks: normalizedLinks } : {}),
  };

  const { data, error } = await db()
    .from("products")
    .insert({
      name: title,
      slug,
      sku: input.sku?.trim() || null,
      short_description: input.subtitle ?? null,
      description: input.description ?? null,
      base_price: price,
      original_price: input.originalPrice && input.originalPrice > price ? input.originalPrice : null,
      status: STATUS_TO_DB[input.status ?? "draft"],
      is_featured: true,
      stock_quantity: Math.max(0, Math.round(num(input.stockQuantity))),
      metadata,
      category_id: input.categoryId ?? null,
    })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  await Promise.all([
    writePrivate(data.id, { ...input, marketingCostPerOrder: resolvedMarketingCost }),
    normalizedLinks.length > 0 ? writeCampaignLinks(data.id, normalizedLinks) : Promise.resolve(),
  ]);
  return (await adminGetProduct(data.id)) as Product;
}

export async function adminUpdateProduct(id: string, input: AdminProductInput): Promise<Product> {
  const { data: current, error: readErr } = await db().from("products").select("*").eq("id", id).maybeSingle();
  if (readErr) throw new Error(readErr.message);
  if (!current) throw new Error("المنتج غير موجود");

  const meta: Record<string, any> = { ...(current.metadata ?? {}) };
  const patch: Record<string, any> = { updated_at: new Date().toISOString() };

  if (input.title !== undefined) patch.name = input.title.trim();
  if (input.sku !== undefined) patch.sku = input.sku.trim() || null;
  if (input.subtitle !== undefined) {
    patch.short_description = input.subtitle;
    meta.subtitle = input.subtitle;
  }
  if (input.description !== undefined) patch.description = input.description;
  if (input.sellingPrice !== undefined) patch.base_price = num(input.sellingPrice);
  if (input.originalPrice !== undefined) patch.original_price = input.originalPrice || null;
  if (input.stockQuantity !== undefined) patch.stock_quantity = Math.max(0, Math.round(num(input.stockQuantity)));
  if (input.status !== undefined) patch.status = STATUS_TO_DB[input.status];
  if (input.categoryId !== undefined) patch.category_id = input.categoryId || null;
  if (input.images !== undefined) meta.images = input.images;
  if (input.lowStockThreshold !== undefined) meta.lowStockThreshold = input.lowStockThreshold;
  if (input.highlights !== undefined) meta.landing = { ...(meta.landing ?? {}), highlightsAr: input.highlights };
  if (input.landing !== undefined) meta.landing = { ...(meta.landing ?? {}), ...input.landing };
  if (input.showOutOfStock !== undefined) {
    meta.landing = { ...(meta.landing ?? {}), showOutOfStock: input.showOutOfStock === true };
  }
  if (input.purchaseCost !== undefined) {
    meta.purchaseCost = Math.max(0, num(input.purchaseCost, 0));
  }
  if (input.metaAdsLinks !== undefined) {
    meta.metaAdsLinks = input.metaAdsLinks;
    const primaryLink =
      input.metaAdsLinks.find((l) => l.isPrimary && l.enabled) ?? input.metaAdsLinks.find((l) => l.enabled) ?? null;
    meta.metaAdsLink = primaryLink;
    if (primaryLink && Number(primaryLink.computedCpaDzd) > 0 && input.marketingCostPerOrder === undefined) {
      input.marketingCostPerOrder = Math.round(Number(primaryLink.computedCpaDzd));
    }
  } else if (input.metaAdsLink !== undefined) {
    meta.metaAdsLink = input.metaAdsLink;
    meta.metaAdsLinks = input.metaAdsLink ? [input.metaAdsLink] : [];
    if (
      input.metaAdsLink?.enabled &&
      Number(input.metaAdsLink.computedCpaDzd) > 0 &&
      input.marketingCostPerOrder === undefined
    ) {
      input.marketingCostPerOrder = Math.round(Number(input.metaAdsLink.computedCpaDzd));
    }
  }
  if (input.marketingCostPerOrder !== undefined) {
    meta.marketingCostPerOrder = Math.max(0, num(input.marketingCostPerOrder, 0));
  }
  if (input.layoutDraft !== undefined) meta.layoutDraft = input.layoutDraft;
  if (input.layout !== undefined) {
    meta.layout = input.layout;
    delete meta.layoutDraft;
  }
  patch.metadata = meta;

  const { error } = await db().from("products").update(patch).eq("id", id);
  if (error) throw new Error(error.message);
  await Promise.all([
    writePrivate(id, input),
    input.metaAdsLinks !== undefined
      ? writeCampaignLinks(id, input.metaAdsLinks)
      : input.metaAdsLink !== undefined
        ? writeCampaignLinks(id, input.metaAdsLink ? [input.metaAdsLink] : [])
        : Promise.resolve(),
  ]);
  return (await adminGetProduct(id)) as Product;
}

/** Hard delete when no order references the product; otherwise archive it (keeps order history intact). */
export async function adminDeleteProduct(
  id: string,
): Promise<{ actionTaken: "deleted" | "archived"; orderReferenceCount: number }> {
  let refs = 0;
  try {
    const { count } = await db().from("order_items").select("id", { count: "exact", head: true }).eq("product_id", id);
    refs = count ?? 0;
  } catch {
    refs = 0;
  }
  if (refs > 0) {
    await adminUpdateProduct(id, { status: "archived" });
    return { actionTaken: "archived", orderReferenceCount: refs };
  }
  const { error } = await db().from("products").delete().eq("id", id);
  if (error) throw new Error(error.message);
  return { actionTaken: "deleted", orderReferenceCount: 0 };
}

/** Uploads a data: URL to Hostinger media storage (media.orva-store.com) and returns its public URL. */
export async function uploadProductImage(dataUrl: string, name = "image"): Promise<string> {
  const result = await uploadMediaDataUrl({ dataUrl, name, folder: "products" });
  return result.url;
}

/** Uploads a binary image Buffer to Hostinger media storage (media.orva-store.com) and returns its public URL. */
export async function uploadProductImageBuffer(
  bytes: Buffer,
  name = "image",
  claimedMime?: string | null,
): Promise<{ url: string; provider: string }> {
  const result = await uploadMediaBuffer({ bytes, name, folder: "products", claimedMime });
  return { url: result.url, provider: result.provider };
}

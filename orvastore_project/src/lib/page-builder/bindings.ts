/**
 * ORVA Store Page Builder v2 — Dynamic Data Binding Resolver & Mock Entities
 *
 * Resolves `DynamicBinding` structures and `{{ source.path }}` mustache expressions
 * against the active preview/live data context, falling back to realistic ORVA mock data.
 */

import type { Product } from "@/lib/repository/product-types";

import { resolveEffectiveSettings } from "./tree-ops";
import type { BlockNode, Breakpoint, DynamicBinding, SectionNode, Settings } from "./types";

export interface PreviewCollectionEntity {
  id: string;
  name: string;
  products: Partial<Product>[];
}

export interface PreviewPostEntity {
  id: string;
  title: string;
  excerpt: string;
}

export interface DataContextValue {
  product: Partial<Product> | null;
  collection: PreviewCollectionEntity | null;
  post: PreviewPostEntity | null;
  settings: Record<string, unknown>;
  useMockFallback: boolean;
}

export const MOCK_PREVIEW_PRODUCT: Partial<Product> = {
  id: "mock_orva_product",
  sku: "ORVA-DEMO-01",
  title: "باقة العناية المتكاملة (معاينة)",
  subtitle: "الأكثر طلباً في متجر ORVA مع توصيل سريع لـ 69 ولاية",
  description: "منتج عالي الجودة مصمم للاستخدام اليومي مع ضمان الاستبدال وحق المعاينة قبل الدفع.",
  sellingPrice: 4900,
  originalPrice: 6500,
  stockQuantity: 24,
  showOutOfStock: false,
  shippingPolicy: { mode: "free_all", badgeTextAr: "توصيل مجاني" },
  images: [],
};

export const MOCK_PREVIEW_COLLECTION: PreviewCollectionEntity = {
  id: "mock_collection",
  name: "تشكيلة العروض الخاصة",
  products: [MOCK_PREVIEW_PRODUCT],
};

export const MOCK_PREVIEW_POST: PreviewPostEntity = {
  id: "mock_post",
  title: "كيف تختار الباقة المناسبة لك؟",
  excerpt: "دليل سريع يساعدك على اختيار المنتج الأنسب لاحتياجاتك اليومية.",
};

export const AVAILABLE_DYNAMIC_BINDINGS: readonly { label: string; binding: DynamicBinding }[] = [
  { label: "عنوان المنتج (product.title)", binding: { source: "product", path: "title" } },
  { label: "سعر المنتج (product.price)", binding: { source: "product", path: "price" } },
  { label: "السعر قبل الخصم (product.compareAtPrice)", binding: { source: "product", path: "compareAtPrice" } },
  { label: "وصف المنتج (product.description)", binding: { source: "product", path: "description" } },
  { label: "اسم المجموعة (collection.name)", binding: { source: "collection", path: "name" } },
  { label: "مقتطف المقال (post.excerpt)", binding: { source: "post", path: "excerpt" } },
];

const MUSTACHE_REGEX = /\{\{\s*(product|collection|post|setting)\.([a-zA-Z0-9_.-]+)\s*\}\}/g;

function normalizeEntityPath(source: DynamicBinding["source"], path: string): string {
  if (source === "product") {
    if (path === "price") return "sellingPrice";
    if (path === "compareAtPrice") return "originalPrice";
  }
  return path;
}

function readPath(obj: unknown, dotPath: string): unknown {
  if (!obj || typeof obj !== "object") return undefined;
  let cursor: unknown = obj;
  for (const segment of dotPath.split(".")) {
    if (!cursor || typeof cursor !== "object") return undefined;
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  return cursor;
}

export function resolveBindingExpression(binding: DynamicBinding, ctx: DataContextValue): unknown {
  const path = normalizeEntityPath(binding.source, binding.path.trim());
  let entity: unknown = null;
  let mockEntity: unknown = null;

  switch (binding.source) {
    case "product":
      entity = ctx.product;
      mockEntity = MOCK_PREVIEW_PRODUCT;
      break;
    case "collection":
      entity = ctx.collection;
      mockEntity = MOCK_PREVIEW_COLLECTION;
      break;
    case "post":
      entity = ctx.post;
      mockEntity = MOCK_PREVIEW_POST;
      break;
    case "setting":
      entity = ctx.settings;
      mockEntity = ctx.settings;
      break;
  }

  const liveVal = readPath(entity, path);
  if (liveVal !== undefined && liveVal !== null && liveVal !== "") {
    return liveVal;
  }

  if (ctx.useMockFallback) {
    const mockVal = readPath(mockEntity, path);
    if (mockVal !== undefined && mockVal !== null && mockVal !== "") {
      return mockVal;
    }
  }

  return binding.fallback;
}

export function interpolateTemplateString(input: string, ctx: DataContextValue): string {
  if (!input.includes("{{")) return input;
  return input.replace(MUSTACHE_REGEX, (fullMatch, source, path) => {
    const resolved = resolveBindingExpression({ source: source as DynamicBinding["source"], path: String(path) }, ctx);
    if (resolved === undefined || resolved === null) return fullMatch;
    if (typeof resolved === "object") return fullMatch;
    return String(resolved);
  });
}

/**
 * Resolves effective settings at a given breakpoint AND applies both structured
 * `block.bindings` overrides and inline `{{ source.path }}` mustache interpolation.
 */
export function resolveNodeWithBindings(
  node: SectionNode | BlockNode,
  viewport: Breakpoint,
  ctx: DataContextValue,
): Settings {
  const base = resolveEffectiveSettings(node, viewport);
  const next: Settings = { ...base };

  for (const [key, value] of Object.entries(next)) {
    if (typeof value === "string") {
      next[key] = interpolateTemplateString(value, ctx);
    }
  }

  if ("bindings" in node && node.bindings) {
    for (const [key, binding] of Object.entries(node.bindings)) {
      const val = resolveBindingExpression(binding, ctx);
      if (val !== undefined) {
        next[key] = val;
      }
    }
  }

  return next;
}

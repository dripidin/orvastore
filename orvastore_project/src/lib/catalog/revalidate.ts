import { revalidatePath, revalidateTag } from "next/cache";

/** Cache tags for catalog & best-sellers queries cached via unstable_cache. */
export const CATALOG_CACHE_TAGS = {
  all: "catalog",
  products: "catalog-products",
  bestSellers: "catalog-best-sellers",
  categories: "catalog-categories",
} as const;

/** Storefront routes that render catalog data (navbar, grids, landing pages). */
export const STORE_PATHS = ["/", "/shop", "/pack1", "/pack2", "/pack3", "/checkout"];

/** Clears cached storefront pages and tags so admin changes are visible to customers immediately. */
export function revalidateStore(extraPaths: string[] = []): void {
  for (const tag of Object.values(CATALOG_CACHE_TAGS)) {
    try {
      revalidateTag(tag);
    } catch {
      // ignore outside Next.js request/cache runtime
    }
  }
  for (const path of [...STORE_PATHS, ...extraPaths]) {
    try {
      revalidatePath(path);
    } catch {
      // ignore: path may not be cached
    }
  }
  try {
    revalidatePath("/p/[slug]", "page");
    revalidatePath("/", "layout");
  } catch {
    // ignore
  }
}

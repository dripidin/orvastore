import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getDatabaseClient, isDatabaseConfigured } from "@/lib/db";

/**
 * Customer product requests storage.
 * Primary: MySQL product_requests table.
 * Fallback: Temporary local JSON store only when DB is unconfigured in local dev.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface ProductRequestRecord {
  id: string;
  customer_name: string;
  phone: string | null;
  wilaya: string | null;
  product_wanted: string;
  message: string | null;
  is_read: boolean;
  created_at: string;
}

export type NewProductRequest = Omit<ProductRequestRecord, "id" | "is_read" | "created_at">;

const TABLE = "product_requests";
const FALLBACK_PATH = path.join(os.tmpdir(), "orva-product-requests-fallback.json");

function db(): any {
  return getDatabaseClient() as any;
}

function readLocalFallback(): ProductRequestRecord[] {
  try {
    if (!fs.existsSync(FALLBACK_PATH)) return [];
    const parsed = JSON.parse(fs.readFileSync(FALLBACK_PATH, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalFallback(rows: ProductRequestRecord[]): void {
  fs.writeFileSync(FALLBACK_PATH, JSON.stringify(rows), "utf8");
}

export async function addProductRequest(input: NewProductRequest): Promise<void> {
  if (isDatabaseConfigured()) {
    const { error } = await db().from(TABLE).insert(input);
    if (!error) return;
    console.error("[product-requests] table insert failed:", error.message);
    if (process.env.NODE_ENV === "production") {
      throw new Error(error.message);
    }
  }
  const existing = readLocalFallback();
  existing.unshift({
    ...input,
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    is_read: false,
    created_at: new Date().toISOString(),
  });
  writeLocalFallback(existing);
}

export async function listProductRequests(): Promise<ProductRequestRecord[]> {
  let rows: ProductRequestRecord[] = [];
  if (isDatabaseConfigured()) {
    const { data, error } = await db().from(TABLE).select("*").order("created_at", { ascending: false }).limit(500);
    if (!error && data) rows = data as ProductRequestRecord[];
  }
  const localRows = process.env.NODE_ENV === "production" ? [] : readLocalFallback();
  return [...rows, ...localRows].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
}

export async function countUnreadProductRequests(): Promise<number> {
  return (await listProductRequests()).filter((r) => !r.is_read).length;
}

export async function markProductRequestsRead(ids: string[] | "all"): Promise<void> {
  if (isDatabaseConfigured()) {
    const tableQuery = db().from(TABLE).update({ is_read: true });
    await (ids === "all" ? tableQuery.eq("is_read", false) : tableQuery.in("id", ids));
  }
  if (process.env.NODE_ENV !== "production") {
    const existing = readLocalFallback();
    if (existing.length > 0) {
      writeLocalFallback(
        existing.map((r) => (!r.is_read && (ids === "all" || ids.includes(r.id)) ? { ...r, is_read: true } : r)),
      );
    }
  }
}

export async function deleteProductRequest(id: string): Promise<void> {
  if (isDatabaseConfigured()) {
    await db().from(TABLE).delete().eq("id", id);
  }
  if (process.env.NODE_ENV !== "production") {
    const existing = readLocalFallback();
    if (existing.length > 0) {
      writeLocalFallback(existing.filter((r) => r.id !== id));
    }
  }
}

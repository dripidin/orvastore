import { type NextRequest, NextResponse } from "next/server";

import { verifyAdminSession } from "@/lib/auth/admin-auth";
import {
  addProductRequest,
  deleteProductRequest,
  listProductRequests,
  markProductRequestsRead,
} from "@/lib/product-requests-store";
import { extractTrustedClientIp } from "@/lib/security/client-ip";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";
import { isValidAlgerianPhone, normalizeAlgerianPhone } from "@/lib/types/checkout";

export const dynamic = "force-dynamic";

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status });
}

const MAX_REQ_BUCKETS = 2000;
const REQ_WINDOW_MS = 10 * 60 * 1000;

// Simple per-IP throttle for the public form (5 requests / 10 min per instance).
function getOrCreateReqHitsMap(): Map<string, number[]> {
  const g = globalThis as { __orvaReqHits?: Map<string, number[]> };
  g.__orvaReqHits ??= new Map();
  return g.__orvaReqHits;
}
const hits: Map<string, number[]> = getOrCreateReqHitsMap();

function throttled(ip: string): boolean {
  const now = Date.now();
  const cutoff = now - REQ_WINDOW_MS;
  for (const [bucketKey, timestamps] of hits.entries()) {
    const fresh = timestamps.filter((t) => t > cutoff);
    if (fresh.length === 0) {
      hits.delete(bucketKey);
    } else if (fresh.length !== timestamps.length) {
      hits.set(bucketKey, fresh);
    }
  }
  if (!hits.has(ip) && hits.size >= MAX_REQ_BUCKETS) {
    const oldestKey = hits.keys().next().value;
    if (oldestKey !== undefined) {
      hits.delete(oldestKey);
    }
  }
  const recent = (hits.get(ip) ?? []).filter((t) => t > cutoff);
  recent.push(now);
  hits.set(ip, recent.slice(-10));
  return recent.length > 5;
}

const clean = (v: unknown, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);

/** Public: a customer asks for a product we do not sell yet. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (clean(body.website, 50)) return NextResponse.json({ success: true }); // honeypot: silently drop bots

  const ip = extractTrustedClientIp(request);
  if (throttled(ip)) return fail("أرسلت عدة طلبات، حاول بعد قليل.", 429);

  const customerName = clean(body.customerName, 80);
  const productWanted = clean(body.productWanted, 200);
  const phoneRaw = clean(body.phone, 20);
  if (customerName.length < 2) return fail("يرجى كتابة الاسم.");
  if (productWanted.length < 3) return fail("يرجى كتابة المنتج الذي تبحث عنه.");
  if (phoneRaw && !isValidAlgerianPhone(phoneRaw)) return fail("رقم الهاتف غير صحيح.");

  try {
    await addProductRequest({
      customer_name: customerName,
      phone: phoneRaw ? normalizeAlgerianPhone(phoneRaw) : null,
      wilaya: clean(body.wilaya, 60) || null,
      product_wanted: productWanted,
      message: clean(body.message, 1000) || null,
    });
  } catch (err) {
    console.error("[product-requests] save failed:", err);
    return fail("تعذر إرسال طلبك حالياً، حاول لاحقاً.", 500);
  }
  return NextResponse.json({ success: true });
}

/** Admin: list requests (newest first) with the unread count. ?count=1 returns only the count. */
export async function GET(request: NextRequest) {
  if (!(await verifyAdminSession(request))) return fail("Unauthorized", 401);
  const onlyCount = new URL(request.url).searchParams.get("count") === "1";
  try {
    const data = await listProductRequests();
    const unread = data.filter((r) => !r.is_read).length;
    if (onlyCount) return NextResponse.json({ success: true, unread });
    return NextResponse.json({ success: true, unread, data });
  } catch (err) {
    console.error("[API /api/product-requests] GET error:", err);
    return fail(safePublicErrorMessage(err, "Lookup failed"), 500);
  }
}

/** Admin: mark requests as read ({ all: true } or { ids: [...] }). */
export async function PATCH(request: NextRequest) {
  if (!(await verifyAdminSession(request))) return fail("Unauthorized", 401);
  const body = (await request.json().catch(() => ({}))) as { all?: boolean; ids?: string[] };
  try {
    await markProductRequestsRead(body.all ? "all" : (body.ids ?? []));
  } catch (err) {
    console.error("[API /api/product-requests] PATCH error:", err);
    return fail(safePublicErrorMessage(err, "Update failed"), 500);
  }
  return NextResponse.json({ success: true });
}

/** Admin: delete one request (?id=...). */
export async function DELETE(request: NextRequest) {
  if (!(await verifyAdminSession(request))) return fail("Unauthorized", 401);
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return fail("id required");
  try {
    await deleteProductRequest(id);
  } catch (err) {
    console.error("[API /api/product-requests] DELETE error:", err);
    return fail(safePublicErrorMessage(err, "Delete failed"), 500);
  }
  return NextResponse.json({ success: true });
}

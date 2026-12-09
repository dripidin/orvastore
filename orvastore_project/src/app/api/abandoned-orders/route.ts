import { type NextRequest, NextResponse } from "next/server";

import { z } from "zod";

import { normalizeCapturedPhone, recordAbandonedDraft } from "@/lib/conversion/abandoned-orders";
import { extractTrustedClientIp } from "@/lib/security/client-ip";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";

const MAX_BUCKETS = 1500;
const WINDOW_MS = 60_000;
const MAX_REQ_PER_WINDOW = 30;

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isSafeSourceUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\") || trimmed.includes("\\") || hasControlChars(trimmed)) {
    return false;
  }
  if (trimmed.startsWith("/")) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function sanitizeSourceUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim().slice(0, 512);
  if (!trimmed || !isSafeSourceUrl(trimmed)) return undefined;
  if (trimmed.startsWith("/")) return trimmed;
  try {
    return new URL(trimmed).toString().slice(0, 512);
  } catch {
    return undefined;
  }
}

const AbandonedDraftInputSchema = z.object({
  honeypot: z.string().max(120).optional(),
  draftKey: z.string().trim().min(8).max(120),
  customerPhone: z.string().trim().min(6).max(32),
  customerName: z.string().trim().max(120).optional(),
  wilayaCode: z.coerce.number().int().min(1).max(69).optional(),
  wilayaName: z.string().trim().max(80).optional(),
  communeName: z.string().trim().max(80).optional(),
  packId: z.string().trim().max(80).optional(),
  productName: z.string().trim().max(200).optional(),
  variantLabel: z.string().trim().max(160).optional(),
  estimatedTotalDzd: z.coerce.number().min(0).max(10_000_000).optional(),
  sourceUrl: z
    .string()
    .trim()
    .max(512)
    .refine((val) => isSafeSourceUrl(val), { message: "Invalid sourceUrl protocol" })
    .optional(),
  utmCampaign: z.string().trim().max(255).optional(),
});

function getRateMap(): Map<string, number[]> {
  const g = globalThis as { __orvaAbandonedRateMap?: Map<string, number[]> };
  g.__orvaAbandonedRateMap ??= new Map();
  return g.__orvaAbandonedRateMap;
}

function isRateLimited(ipKey: string): boolean {
  const now = Date.now();
  const cutoff = now - WINDOW_MS;
  const store = getRateMap();

  for (const [key, timestamps] of store.entries()) {
    const fresh = timestamps.filter((ts) => ts > cutoff);
    if (fresh.length === 0) {
      store.delete(key);
    } else if (fresh.length !== timestamps.length) {
      store.set(key, fresh);
    }
  }

  if (!store.has(ipKey) && store.size >= MAX_BUCKETS) {
    const oldest = store.keys().next().value;
    if (oldest !== undefined) store.delete(oldest);
  }

  const existing = (store.get(ipKey) ?? []).filter((ts) => ts > cutoff);
  if (existing.length >= MAX_REQ_PER_WINDOW) {
    store.set(ipKey, existing);
    return true;
  }
  existing.push(now);
  store.set(ipKey, existing);
  return false;
}

/** Public storefront endpoint: records an incomplete COD checkout draft for cart recovery. */
export async function POST(request: NextRequest) {
  const clientIp = extractTrustedClientIp(request);

  if (isRateLimited(clientIp)) {
    return NextResponse.json({ success: false, error: "Too many requests" }, { status: 429 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON payload" }, { status: 400 });
  }

  if (
    rawBody &&
    typeof rawBody === "object" &&
    "honeypot" in rawBody &&
    typeof (rawBody as { honeypot?: unknown }).honeypot === "string" &&
    (rawBody as { honeypot: string }).honeypot.trim().length > 0
  ) {
    return NextResponse.json({ success: true });
  }

  const parsed = AbandonedDraftInputSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ success: false, captured: false, error: "بيانات المسودة غير صالحة." }, { status: 400 });
  }

  const data = parsed.data;
  const cleanPhone = normalizeCapturedPhone(data.customerPhone);
  if (!cleanPhone) {
    return NextResponse.json({ success: false, captured: false }, { status: 400 });
  }

  try {
    const saved = await recordAbandonedDraft({
      draftKey: data.draftKey,
      customerName: data.customerName ?? "",
      customerPhone: cleanPhone,
      wilayaCode: data.wilayaCode ?? 16,
      wilayaName: data.wilayaName ?? "",
      communeName: data.communeName ?? "",
      packId: data.packId ?? "",
      productName: data.productName ?? "",
      variantLabel: data.variantLabel ?? "",
      estimatedTotalDzd: data.estimatedTotalDzd ?? 0,
      sourceUrl: sanitizeSourceUrl(data.sourceUrl),
      utmCampaign: data.utmCampaign,
    });

    return NextResponse.json({ success: Boolean(saved), id: saved?.id ?? null });
  } catch (err) {
    console.error("[API /api/abandoned-orders] POST error:", err);
    return NextResponse.json(
      { success: false, error: safePublicErrorMessage(err, "تعذر تسجيل مسودة الطلب.") },
      { status: 500 },
    );
  }
}

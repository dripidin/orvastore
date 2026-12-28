import { NextRequest, NextResponse } from "next/server";

import { runReconciliationGet, runReconciliationPost } from "@/app/api/reconciliation/route";
import { verifyStaffCsrfOrigin } from "@/lib/auth/staff-auth";
import { stripAdSourceFields } from "@/lib/team/confirmation-payout";
import { listStaffOrderQueue, maskPhoneNumber, verifyActiveStaffSession } from "@/lib/team/confirmation-team";

export const dynamic = "force-dynamic";

const SENSITIVE_STAFF_RECON_KEYS = new Set([
  "netRealizedProfitDzd",
  "totalCogsDzd",
  "metaAdSpendDzd",
  "metaAdSpendUsd",
  "actualRoas",
  "breakEvenRoas",
  "actualCpaDzd",
  "breakEvenCpaDzd",
  "totalReturnLossDzd",
  "capturedExternalReturnLossDzd",
  "returnLossDzd",
  "purchaseCost",
  "purchase_cost",
  "marketingCostPerOrder",
  "marketing_cost_per_order",
  "unitMarginDzd",
  "estimatedProfit",
  "estimatedNetProfitDzd",
  "profit",
  "margin",
  "cogs",
  "accounting",
  "rawStoreOrder",
  "rawCourierRow",
]);

const ALGERIAN_PHONE_TEXT_RE = /(?<!\d)(?:\+?2130?|002130?|0)[567]\d{8}(?!\d)/g;

function sanitizeReconValueForStaff(
  value: unknown,
  revealedKeys: Set<string>,
  parentRevealed: boolean,
  seen = new WeakMap<object, unknown>(),
): unknown {
  if (typeof value === "string") {
    return parentRevealed ? value : value.replace(ALGERIAN_PHONE_TEXT_RE, (m) => maskPhoneNumber(m));
  }
  if (Array.isArray(value)) {
    const existing = seen.get(value);
    if (existing) return existing;
    const out: unknown[] = [];
    seen.set(value, out);
    for (const item of value) {
      out.push(sanitizeReconValueForStaff(item, revealedKeys, parentRevealed, seen));
    }
    return out;
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  const existing = seen.get(value);
  if (existing) return existing;

  const rec = value as Record<string, unknown>;
  const rowKeys = [rec.storeOrderId, rec.reference, rec.orderNumber, rec.orderId, rec.id]
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean);
  const isRowWithPhone = "customerPhone" in rec || "customerPhone2" in rec || "storeOrderId" in rec;
  const rowRevealed = isRowWithPhone ? rowKeys.some((k) => revealedKeys.has(k)) : parentRevealed;

  const out: Record<string, unknown> = {};
  seen.set(value, out);
  for (const [key, nested] of Object.entries(rec)) {
    if (SENSITIVE_STAFF_RECON_KEYS.has(key)) continue;
    if ((key === "customerPhone" || key === "customerPhone2" || key === "phone" || key === "phone2") && !rowRevealed) {
      out[key] = typeof nested === "string" && nested.trim() ? maskPhoneNumber(nested) : nested;
      continue;
    }
    out[key] = sanitizeReconValueForStaff(nested, revealedKeys, rowRevealed, seen);
  }
  return out;
}

async function loadRevealedOrderKeys(memberId: string): Promise<Set<string>> {
  const allOrders = await listStaffOrderQueue(memberId, "all");
  const revealed = new Set<string>();
  for (const ord of allOrders) {
    if (ord.phoneRevealed) {
      if (ord.id) revealed.add(ord.id.trim());
      if (ord.orderNumber) revealed.add(ord.orderNumber.trim());
    }
  }
  return revealed;
}

async function sanitizedForStaff(res: Response, memberId: string) {
  const [data, revealedKeys] = await Promise.all([
    res.json().catch(() => ({ success: false })),
    loadRevealedOrderKeys(memberId),
  ]);
  const clean = sanitizeReconValueForStaff(stripAdSourceFields(data), revealedKeys, false);
  return NextResponse.json(clean, { status: res.status });
}

export async function GET(request: NextRequest) {
  const staff = await verifyActiveStaffSession(request);
  if (!staff) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  return sanitizedForStaff(await runReconciliationGet(), staff.sub);
}

export async function POST(request: NextRequest) {
  if (!verifyStaffCsrfOrigin(request)) {
    return NextResponse.json({ success: false, error: "Invalid request origin" }, { status: 403 });
  }
  const staff = await verifyActiveStaffSession(request);
  if (!staff) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  // Staff cannot trigger full courier auto-heal mutations; enforce read-only comparison server-side.
  const contentType = request.headers.get("content-type") || "";
  let readOnlyRequest = request;
  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData();
    formData.set("autoHeal", "false");
    const headers = new Headers(request.headers);
    headers.delete("content-length");
    headers.delete("content-type");
    readOnlyRequest = new NextRequest(request.url, { method: "POST", headers, body: formData });
  } else {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const headers = new Headers(request.headers);
    headers.delete("content-length");
    headers.set("content-type", "application/json");
    readOnlyRequest = new NextRequest(request.url, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...body, autoHeal: false }),
    });
  }

  return sanitizedForStaff(await runReconciliationPost(readOnlyRequest), staff.sub);
}

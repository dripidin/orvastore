import { getCourierProviderManager } from "@/lib/couriers";
import { applyOrEquals, getDatabaseClient } from "@/lib/db";
import { getStoredFallbackOrders, saveAllFallbackOrders } from "@/lib/orders-store";

export interface UpdateOrderContactInput {
  orderId: string;
  customerName?: string;
  phone?: string;
  phone2?: string | null;
  commune?: string;
  deliveryAddress?: string | null;
  deliveryType?: "home" | "desk" | string;
  adminNote?: string | null;
  actor?: string;
  syncCourier?: boolean;
}

export interface UpdateOrderContactResult {
  success: boolean;
  orderId: string;
  customerName?: string;
  phone?: string;
  phone2?: string | null;
  commune?: string;
  deliveryAddress?: string | null;
  deliveryTypeLabel?: string;
  adminNote?: string | null;
  courierSynced?: boolean;
  updatedAt: string;
  error?: string;
  httpStatus?: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeCleanAlgerianPhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const digits = raw.replace(/[^\d+]/g, "").trim();
  if (!digits) return null;
  if (/^\+?213[567]\d{8}$/.test(digits)) {
    return `0${digits.replace(/^\+?213/, "")}`;
  }
  if (/^0[567]\d{8}$/.test(digits)) {
    return digits;
  }
  return null;
}

function hasControlOrAngleChars(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x3c || code === 0x3e) {
      return true;
    }
  }
  return false;
}

function stripControlAndAngleChars(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out += code <= 0x1f || code === 0x7f || code === 0x3c || code === 0x3e ? " " : text[i];
  }
  return out;
}

export function sanitizeOrderCustomerName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const clean = raw.replace(/\s+/g, " ").trim();
  if (clean.length < 2 || clean.length > 120) return null;
  if (hasControlOrAngleChars(clean)) return null;
  if (!/[\p{L}]/u.test(clean)) return null;
  return clean;
}

function sanitizeShortText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return stripControlAndAngleChars(raw).replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function resolveDeliveryTypePair(raw?: string): { method: "DOMICILE" | "STOP_DESK"; labelAr: string } | null {
  if (!raw) return null;
  const norm = raw.trim().toLowerCase();
  if (norm === "desk" || norm === "stop_desk" || norm.includes("مكتب") || norm.includes("desk")) {
    return { method: "STOP_DESK", labelAr: "استلام من المكتب (Stop Desk)" };
  }
  if (norm === "home" || norm === "domicile" || norm.includes("منزل")) {
    return { method: "DOMICILE", labelAr: "توصيل للمنزل" };
  }
  return null;
}

export async function updateOrderContactAndDetails(input: UpdateOrderContactInput): Promise<UpdateOrderContactResult> {
  const cleanOrderId = String(input.orderId ?? "").trim();
  const timestamp = new Date().toISOString();
  if (!cleanOrderId) {
    return {
      success: false,
      orderId: "",
      updatedAt: timestamp,
      error: "معرّف الطلبية مطلوب.",
      httpStatus: 400,
    };
  }

  let nextName: string | undefined;
  if (input.customerName !== undefined) {
    const validName = sanitizeOrderCustomerName(input.customerName);
    if (!validName) {
      return {
        success: false,
        orderId: cleanOrderId,
        updatedAt: timestamp,
        error: "اسم الزبون غير صالح (حرفان على الأقل بدون رموز خاصة).",
        httpStatus: 400,
      };
    }
    nextName = validName;
  }

  let nextPhone: string | undefined;
  if (input.phone !== undefined) {
    const validPhone = normalizeCleanAlgerianPhone(input.phone);
    if (!validPhone) {
      return {
        success: false,
        orderId: cleanOrderId,
        updatedAt: timestamp,
        error: "رقم الهاتف غير صالح (يجب أن يبدأ بـ 05 أو 06 أو 07 ويتكون من 10 أرقام).",
        httpStatus: 400,
      };
    }
    nextPhone = validPhone;
  }

  let nextPhone2: string | null | undefined;
  if (input.phone2 !== undefined) {
    const rawP2 = typeof input.phone2 === "string" ? input.phone2.trim() : "";
    if (!rawP2) {
      nextPhone2 = null;
    } else {
      const validP2 = normalizeCleanAlgerianPhone(rawP2);
      if (!validP2) {
        return {
          success: false,
          orderId: cleanOrderId,
          updatedAt: timestamp,
          error: "رقم الهاتف الإضافي غير صالح.",
          httpStatus: 400,
        };
      }
      nextPhone2 = validP2;
    }
  }

  const nextCommune = input.commune !== undefined ? sanitizeShortText(input.commune, 120) : undefined;
  const nextAddress =
    input.deliveryAddress !== undefined ? sanitizeShortText(input.deliveryAddress ?? "", 240) || null : undefined;
  const nextDeliveryPair = resolveDeliveryTypePair(input.deliveryType);
  const nextNote = input.adminNote ? sanitizeShortText(input.adminNote, 280) : "";
  const actor = input.actor ?? "admin";

  let updatedInDb = false;
  let canonicalOrderId = cleanOrderId;
  let resolvedTracking = "";
  let resolvedCourierId = "redex";

  try {
    const db = getDatabaseClient();
    const orPairs: Array<[string, string]> = UUID_RE.test(cleanOrderId)
      ? [
          ["id", cleanOrderId],
          ["order_id", cleanOrderId],
          ["order_number", cleanOrderId],
        ]
      : [
          ["order_id", cleanOrderId],
          ["order_number", cleanOrderId],
        ];

    const { data: existing } = await applyOrEquals(
      db
        .from("orders")
        .select(
          "id, order_id, order_number, customer_id, customer_name, full_name, customer_phone, phone, customer_phone2, commune, delivery_address, delivery_type, delivery_method, tracking_code, redex_tracking_code, courier_id, courier, metadata, remarks",
        ),
      orPairs,
    )
      .limit(1)
      .maybeSingle();

    if (existing) {
      const row = existing as Record<string, unknown>;
      canonicalOrderId = String(row.order_id ?? row.order_number ?? cleanOrderId);
      resolvedTracking = String(row.tracking_code ?? row.redex_tracking_code ?? "").trim();
      resolvedCourierId = String(row.courier_id ?? row.courier ?? "redex")
        .trim()
        .toLowerCase();

      const metadata =
        row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
          ? { ...(row.metadata as Record<string, unknown>) }
          : {};
      const remarks = Array.isArray(row.remarks) ? [...row.remarks] : [];

      const dbPatch: Record<string, unknown> = {
        updated_at: timestamp,
      };

      if (nextName !== undefined) {
        dbPatch.customer_name = nextName;
        dbPatch.full_name = nextName;
      }
      if (nextPhone !== undefined) {
        dbPatch.customer_phone = nextPhone;
        dbPatch.phone = nextPhone;
      }
      if (nextPhone2 !== undefined) {
        dbPatch.customer_phone2 = nextPhone2;
        metadata.phone2 = nextPhone2;
      }
      if (nextCommune !== undefined && nextCommune.length > 0) {
        dbPatch.commune = nextCommune;
        dbPatch.commune_name = nextCommune;
        dbPatch.delivery_commune = nextCommune;
      }
      if (nextAddress !== undefined) {
        dbPatch.delivery_address = nextAddress;
      }
      if (nextDeliveryPair) {
        dbPatch.delivery_method = nextDeliveryPair.method;
        dbPatch.delivery_type = nextDeliveryPair.labelAr;
      }
      if (nextNote) {
        const noteRecord = {
          event: "ADMIN_NOTE",
          note: nextNote,
          actor,
          timestamp_utc: timestamp,
        };
        remarks.push(noteRecord);
        metadata.lastAdminNote = noteRecord;
      } else {
        remarks.push({
          event: "ORDER_CONTACT_UPDATED",
          actor,
          timestamp_utc: timestamp,
        });
      }

      dbPatch.metadata = metadata;
      dbPatch.remarks = remarks;

      const { error: updErr } = await db.from("orders").update(dbPatch).eq("id", String(row.id));
      if (!updErr) {
        updatedInDb = true;
        const custId = typeof row.customer_id === "string" ? row.customer_id : "";
        if (custId && UUID_RE.test(custId) && (nextName !== undefined || nextPhone !== undefined)) {
          const custPatch: Record<string, unknown> = { updated_at: timestamp };
          if (nextName !== undefined) custPatch.name = nextName;
          if (nextPhone !== undefined) custPatch.phone = nextPhone;
          await db
            .from("customers")
            .update(custPatch)
            .eq("id", custId)
            .then(
              () => undefined,
              () => undefined,
            );
        }
      }
    }
  } catch {
    // Fallback store path handles offline/local environments
  }

  let updatedInFallback = false;
  try {
    const allStored = getStoredFallbackOrders();
    for (const fb of allStored) {
      if (
        fb.id === cleanOrderId ||
        fb.orderNumber === cleanOrderId ||
        fb.id === canonicalOrderId ||
        fb.orderNumber === canonicalOrderId
      ) {
        const fbAny = fb as unknown as Record<string, unknown>;
        if (!resolvedTracking) {
          resolvedTracking = String(fbAny.redex_tracking_code ?? fbAny.trackingCode ?? "").trim();
        }
        if (nextName !== undefined) {
          fb.customerName = nextName;
          fbAny.fullName = nextName;
          fbAny.full_name = nextName;
          fbAny.customer_name = nextName;
        }
        if (nextPhone !== undefined) {
          fb.customerPhone = nextPhone;
          fbAny.phone = nextPhone;
          fbAny.customer_phone = nextPhone;
        }
        if (nextPhone2 !== undefined) {
          fbAny.customer_phone2 = nextPhone2;
          fbAny.phone2 = nextPhone2;
        }
        if (nextCommune !== undefined && nextCommune.length > 0) {
          fb.communeName = nextCommune;
          fbAny.commune = nextCommune;
          fbAny.commune_name = nextCommune;
        }
        if (nextAddress !== undefined) {
          fb.deliveryAddress = nextAddress ?? "";
          fbAny.delivery_address = nextAddress;
        }
        if (nextDeliveryPair) {
          fb.deliveryType = nextDeliveryPair.method;
          fbAny.delivery_type = nextDeliveryPair.labelAr;
          fbAny.delivery_method = nextDeliveryPair.method;
        }
        const fbRemarks = Array.isArray(fb.remarks) ? [...fb.remarks] : [];
        if (nextNote) {
          fbRemarks.push({
            event: "ADMIN_NOTE",
            note: nextNote,
            actor,
            timestamp_utc: timestamp,
          });
        }
        fb.remarks = fbRemarks;
        updatedInFallback = true;
      }
    }
    if (updatedInFallback) {
      saveAllFallbackOrders(allStored);
    }
  } catch {
    // Ignore fallback persistence errors
  }

  if (!updatedInDb && !updatedInFallback) {
    return {
      success: false,
      orderId: cleanOrderId,
      updatedAt: timestamp,
      error: "الطلبية غير موجودة.",
      httpStatus: 404,
    };
  }

  let courierSynced = false;
  if (
    input.syncCourier !== false &&
    resolvedTracking &&
    (nextName !== undefined ||
      nextPhone !== undefined ||
      nextPhone2 !== undefined ||
      nextCommune !== undefined ||
      nextAddress !== undefined ||
      nextDeliveryPair !== null)
  ) {
    try {
      const { provider, credentials } = await getCourierProviderManager().resolveConfiguredProvider(
        resolvedCourierId || "redex",
      );
      if (provider.updateParcel) {
        const res = await provider.updateParcel(
          resolvedTracking,
          {
            customerName: nextName,
            customerPhone: nextPhone,
            customerPhone2: nextPhone2 ?? undefined,
            communeName: nextCommune,
            address: nextAddress ?? undefined,
            deliveryType: nextDeliveryPair?.method,
            remark: nextNote || undefined,
          },
          credentials,
        );
        courierSynced = Boolean(res.success);
      }
    } catch {
      courierSynced = false;
    }
  }

  return {
    success: true,
    orderId: canonicalOrderId,
    customerName: nextName,
    phone: nextPhone,
    phone2: nextPhone2,
    commune: nextCommune,
    deliveryAddress: nextAddress,
    deliveryTypeLabel: nextDeliveryPair?.labelAr,
    adminNote: nextNote || null,
    courierSynced,
    updatedAt: timestamp,
  };
}

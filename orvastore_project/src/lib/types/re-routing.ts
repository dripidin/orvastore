/**
 * ORVA COD Store — Order Re-routing Interface Contracts & Utilities
 * Aligned with PROJECT.md § Interface Contracts § 2 and Algerian COD Logistics Rules
 */

import { z } from "zod";

import {
  ALGERIA_69_WILAYAS,
  calculateDeliveryTariff,
  isValidAlgerianPhone,
  normalizeAlgerianPhone,
} from "./checkout";

export interface OrderReRoutingPayload {
  orderId: string;
  sourceOrderId?: string;
  newCustomerName: string;
  newCustomerPhone: string;
  newCustomerPhone2?: string;
  newWilayaCode: number;
  newWilayaName: string;
  newCommuneName: string;
  newDeliveryType: "DOMICILE" | "STOP_DESK";
  newDeliveryAddress?: string;
  reason: string;
  operator: string;
  shippedOverrideConfirmed: boolean;
  targetOrderId?: string;
  discountDzd?: number;
  weightKg?: number | null;
  weightConfirmed?: boolean;
  totalQuantity?: number;
  courierId?: string;
  items?: Array<{
    productId?: string | null;
    productName: string;
    quantity: number;
    unitPrice: number;
  }>;
}

export interface OrderReRoutingResult {
  success: boolean;
  orderId: string;
  sequence: number;
  formattedCourierNote: string;
  compactCourierMaj?: string;
  majPushedToCourier?: boolean;
  majTrackingCode?: string;
  majError?: string;
  updatedShippingFee: number;
  updatedTotal: number;
  timestampUtc: string;
  error?: string;
}

export function generateCompactCourierSwitchMaj(params: {
  originalOrderNumber: string;
  newCustomerName: string;
  newCustomerPhone: string;
  newWilayaCode: number;
  newCommuneName: string;
  newDeliveryType: "DOMICILE" | "STOP_DESK";
  updatedCodAmount: number;
}): string {
  const normPhone = normalizeAlgerianPhone(params.newCustomerPhone);
  const wCode = String(params.newWilayaCode).padStart(2, "0");
  const mode = params.newDeliveryType === "STOP_DESK" ? "DESK" : "DOM";
  const raw = `SWITCH -> ${params.newCustomerName.trim()} | Tel: ${normPhone} | W${wCode} ${params.newCommuneName.trim()} (${mode}) | COD: ${Math.round(params.updatedCodAmount)} DA | Ref: ${params.originalOrderNumber}`;
  return raw.slice(0, 240);
}

export const TERMINAL_ORDER_STATUSES = ["DELIVERED", "delivered", "RECONCILED", "reconciled"] as const;

export function isTerminalStatus(status: string): boolean {
  const s = (status || "").trim().toUpperCase();
  return s === "DELIVERED" || s === "RECONCILED";
}

export function generateCourierInstructionNote(params: {
  originalOrderNumber: string;
  originalCustomerName?: string;
  originalWilaya?: string;
  newCustomerName: string;
  newCustomerPhone: string;
  newWilayaCode: number;
  newWilayaName: string;
  newCommuneName: string;
  newDeliveryType: "DOMICILE" | "STOP_DESK";
  newAddress?: string;
  newDeliveryAddress?: string;
  updatedCodAmount: number;
  operator: string;
  reason: string;
}): string {
  const normPhone = normalizeAlgerianPhone(params.newCustomerPhone);
  const deliveryAddress = (params.newAddress || params.newDeliveryAddress || "").trim();
  const deliveryTypeLabelAr =
    params.newDeliveryType === "STOP_DESK"
      ? "استلام من مكتب التوصيل (Stop-Desk Bureau)"
      : "توصيل لباب المنزل (À Domicile)";
  const formattedAmount = `${new Intl.NumberFormat("en-US").format(params.updatedCodAmount)} د.ج`;
  const timestamp = new Date().toISOString();
  const origCustomer = params.originalCustomerName || "زبون سابق";
  const origWilaya = params.originalWilaya ? ` (${params.originalWilaya})` : "";

  return [
    "************************************************************",
    "*** تحويل مسار الطرد / INSTRUCTION RE-ROUTING COLIS ***",
    "════════════════════════════════════════════",
    "طلب تحويل طرد (Réacheminement de Colis)",
    "════════════════════════════════════════════",
    `رقم الطلبية الأصلية: ${params.originalOrderNumber}`,
    `رقم الطلب الأصلي: ${params.originalOrderNumber}`,
    `الزبون القديم: ${origCustomer}${origWilaya}`,
    "------------------------------------------------------------",
    "المعلومات الجديدة للمستلم الجديد:",
    `• الاسم واللقب: ${params.newCustomerName}`,
    `العميل الجديد: ${params.newCustomerName}`,
    `• رقم الهاتف: ${normPhone}`,
    `الهاتف: ${normPhone}`,
    `• الولاية الجديدة: [${params.newWilayaCode}] ${params.newWilayaName}`,
    `• البلدية: ${params.newCommuneName}`,
    `الوجهة الجديدة: [${params.newWilayaCode}] ${params.newWilayaName} — ${params.newCommuneName}`,
    `• نوع التوصيل: ${deliveryTypeLabelAr}`,
    `نوع التوصيل: ${deliveryTypeLabelAr}`,
    deliveryAddress ? `• العنوان: ${deliveryAddress}` : "",
    deliveryAddress ? `العنوان: ${deliveryAddress}` : "",
    "------------------------------------------------------------",
    `المبلغ الجديد الواجب تحصيله (COD): ${formattedAmount}`,
    `المبلغ الصافي المطلوب تحصيله (COD): ${formattedAmount}`,
    `سبب التحويل: ${params.reason}`,
    `المشرف المنفّذ: ${params.operator} | التاريخ: ${timestamp}`,
    `تاريخ التحويل: ${timestamp}`,
    "************************************************************",
    "════════════════════════════════════════════",
  ]
    .filter(Boolean)
    .join("\n");
}

export const orderReRoutingSchema = z
  .object({
    orderId: z.string({ message: "Identifiant de commande requis" }).min(1),
    sourceOrderId: z.string().optional(),
    newCustomerName: z
      .string({ message: "Nom du nouveau client requis" })
      .trim()
      .min(2, "Le nom doit comporter au moins 2 caractères")
      .max(100, "Le nom ne doit pas dépasser 100 caractères"),
    newCustomerPhone: z
      .string({ message: "Numéro de téléphone requis" })
      .trim()
      .refine((val) => isValidAlgerianPhone(val), {
        message: "Numéro de téléphone mobile algérien invalide (doit commencer par 05, 06 ou 07)",
      }),
    newCustomerPhone2: z
      .string()
      .optional()
      .refine((val) => !val || val.trim() === "" || isValidAlgerianPhone(val), {
        message: "Numéro de téléphone secondaire invalide",
      }),
    newWilayaCode: z
      .number({ message: "Code Wilaya invalide" })
      .int()
      .min(1, "Code Wilaya invalide (doit être entre 1 et 69)")
      .max(69, "Code Wilaya invalide (doit être entre 1 et 69)"),
    newWilayaName: z.string().min(1, "Nom de la Wilaya requis"),
    newCommuneName: z.string().min(1, "Nom de la Commune requis"),
    newDeliveryType: z.enum(["DOMICILE", "STOP_DESK"]),
    newDeliveryAddress: z.string().optional(),
    reason: z.string().trim().min(3, "Motif de réacheminement requis (au moins 3 caractères)"),
    operator: z.string().trim().min(2, "Nom de l'opérateur requis"),
    shippedOverrideConfirmed: z.boolean().default(false),
    targetOrderId: z.string().trim().min(1).optional(),
    discountDzd: z.number().int().min(0).optional(),
    weightKg: z.number().min(0).max(200).nullable().optional(),
    weightConfirmed: z.boolean().optional(),
    totalQuantity: z.number().int().min(1).max(500).optional(),
    courierId: z.string().trim().optional(),
    items: z
      .array(
        z.object({
          productId: z.string().nullable().optional(),
          productName: z.string().trim().min(1).max(180),
          quantity: z.number().int().min(1).max(99),
          unitPrice: z.number().int().min(0),
        }),
      )
      .max(25)
      .optional(),
  });

export type OrderReRoutingSchemaType = z.infer<typeof orderReRoutingSchema>;

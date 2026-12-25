/**
 * ORVA COD Storefront — Checkout Interface Contracts, Enums & Validation Pipeline
 * Aligned with PROJECT.md § Interface Contracts § 1 and Algerian COD Logistics Rules
 */

import { z } from "zod";

import { ALGERIA_69_WILAYAS as GEO_ALGERIA_69_WILAYAS, getMotherWilayaCode } from "@/lib/geo/wilayas-69";
import { type BehavioralSignals, BehavioralSignalsSchema } from "@/lib/risk/contracts";

// ── 1. Storefront Checkout ↔ Orders Domain Contract ──────────────────────────

export interface CodOrderSubmission {
  customerName: string;
  customerPhone: string;
  customerPhone2?: string;
  customerEmail?: string;
  wilayaCode: number; // 1 to 69
  wilayaName: string;
  communeName: string;
  deliveryAddress?: string;
  deliveryType: "DOMICILE" | "STOP_DESK";
  /** Catalog id: product slug uppercased (PACK1..PACK3 for the original packs). */
  packId: string;
  productName: string;
  quantity?: number;
  variantId?: string;
  variantLabel?: string;
  productPrice: number;
  shippingFee: number;
  totalPayable: number;
  honeypot?: string;
  idempotencyKey?: string;
  fbCampaignId?: string;
  fbAdsetId?: string;
  fbAdId?: string;
  adName?: string;
  fbclid?: string;
  fbc?: string;
  utmCampaign?: string;
  utmSource?: string;
  utmMedium?: string;
  utmContent?: string;
  utmTerm?: string;
  attributionSource?: string;
  sessionId?: string;
  landingUrl?: string;
  fbp?: string;
  visitorId?: string;
  ttclid?: string;
  ttp?: string;
  behavioralSignals?: BehavioralSignals;
  sourceUrl?: string;
}

export interface CodOrderResult {
  success: boolean;
  orderNumber?: string;
  error?: string;
  validationErrors?: Record<string, string>;
  redirectUrl?: string;
}

// ── 2. Algerian Mobile Phone Utilities ──────────────────────────────────────

const ARABIC_INDIC_DIGIT_MAP: Record<string, string> = {
  "٠": "0",
  "١": "1",
  "٢": "2",
  "٣": "3",
  "٤": "4",
  "٥": "5",
  "٦": "6",
  "٧": "7",
  "٨": "8",
  "٩": "9",
  "۰": "0",
  "۱": "1",
  "۲": "2",
  "۳": "3",
  "۴": "4",
  "۵": "5",
  "۶": "6",
  "۷": "7",
  "۸": "8",
  "۹": "9",
};

/** Converts Arabic-Indic and Eastern Arabic digits to ASCII 0-9 (1:1 character length). */
export function toAsciiPhoneDigits(raw: string): string {
  if (!raw) return "";
  return raw.replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_DIGIT_MAP[ch] ?? ch);
}

/** Normalizes Algerian mobile formats (+213 / 00213 / spaces / Arabic numerals) to 05/06/07XXXXXXXX. */
export function normalizeAlgerianPhone(raw: string): string {
  if (!raw) return "";
  let cleaned = toAsciiPhoneDigits(raw).replace(/[\s\-()./]/g, "");
  if (cleaned.startsWith("+2130")) {
    cleaned = cleaned.slice(4);
  } else if (cleaned.startsWith("+213")) {
    cleaned = "0" + cleaned.slice(4);
  } else if (cleaned.startsWith("002130")) {
    cleaned = cleaned.slice(5);
  } else if (cleaned.startsWith("00213")) {
    cleaned = "0" + cleaned.slice(5);
  } else if (cleaned.startsWith("2130") && cleaned.length === 13) {
    cleaned = cleaned.slice(3);
  } else if (cleaned.startsWith("213") && cleaned.length === 12) {
    cleaned = "0" + cleaned.slice(3);
  }
  return cleaned;
}

/** Detects impossible 10-digit repeated phones such as 0555555555 while preserving real prefixes like 0555123456. */
export function isImpossibleRepeatedPhone(phone: string): boolean {
  const normalized = normalizeAlgerianPhone(phone);
  return /^0[567](\d)\1{7}$/.test(normalized);
}

export interface AlgerianPhoneInspection {
  normalized: string;
  digitCount: number;
  valid: boolean;
  reason: "ok" | "empty" | "incomplete" | "invalid_prefix" | "impossible_repeated_digits";
}

export function inspectAlgerianPhone(raw: string): AlgerianPhoneInspection {
  const normalized = normalizeAlgerianPhone(raw);
  const digitsOnly = normalized.replace(/[^0-9]/g, "");
  if (!normalized) {
    return { normalized, digitCount: 0, valid: false, reason: "empty" };
  }
  if (!/^(05|06|07)/.test(normalized)) {
    return { normalized, digitCount: digitsOnly.length, valid: false, reason: "invalid_prefix" };
  }
  if (!/^0[567][0-9]{8}$/.test(normalized)) {
    return { normalized, digitCount: digitsOnly.length, valid: false, reason: "incomplete" };
  }
  if (isImpossibleRepeatedPhone(normalized)) {
    return { normalized, digitCount: digitsOnly.length, valid: false, reason: "impossible_repeated_digits" };
  }
  return { normalized, digitCount: 10, valid: true, reason: "ok" };
}

export function isValidAlgerianPhone(phone: string): boolean {
  return inspectAlgerianPhone(phone).valid;
}

export function maskPhoneForPrivacy(phone: string): string {
  const norm = normalizeAlgerianPhone(phone);
  if (norm.length !== 10) return phone;
  return `${norm.slice(0, 4)} •• •• ${norm.slice(-2)}`;
}

// ── 3. Logistics & Geographic Structures ────────────────────────────────────

export interface WilayaRecord {
  code: number;
  nameFr: string;
  nameAr: string;
  zone: 1 | 2 | 3 | 4 | 5;
  motherWilayaCode?: number | null;
}

export const ALGERIA_69_WILAYAS: WilayaRecord[] = GEO_ALGERIA_69_WILAYAS.map((w) => ({
  code: w.code,
  nameFr: w.nameFr,
  nameAr: w.nameAr,
  zone: w.zone,
  motherWilayaCode: w.motherWilayaCode,
}));

export const ALGERIA_58_WILAYAS: WilayaRecord[] = ALGERIA_69_WILAYAS;

export function isStopDeskAllowed(wilayaCode: number): boolean {
  if (wilayaCode < 1 || wilayaCode > 69) return false;
  const wilaya = ALGERIA_69_WILAYAS.find((w) => w.code === wilayaCode);
  return wilayaCode <= 48 && wilaya?.zone !== 5;
}

/**
 * Storefront & Admin Checkout allow customers to freely choose EITHER Home Delivery
 * or Stop-Desk Pickup across all 69 Algerian wilayas and all communes (when a commune lacks
 * a local agency, parcels route smoothly via the wilaya's central pickup hub).
 */
export function isStorefrontStopDeskAllowed(wilayaCode: number): boolean {
  return Number.isInteger(wilayaCode) && wilayaCode >= 1 && wilayaCode <= 69;
}

export interface LiveTariff {
  domicile: number;
  stopdesk: number;
  retour?: number;
}

let liveTariffs: Record<number, LiveTariff> = {};

/** Installs live EcoTrack tariffs (wilaya code -> fees). Static matrix remains the fallback. */
export function setLiveTariffs(map: Record<number, LiveTariff>): void {
  liveTariffs = map && typeof map === "object" ? map : {};
}
export function calculateDeliveryTariff(wilayaCode: number, deliveryType: "DOMICILE" | "STOP_DESK"): number {
  if (wilayaCode < 1 || wilayaCode > 69) {
    throw new Error(`Invalid Wilaya code: ${wilayaCode}. Must be between 1 and 69.`);
  }

  const motherCode = getMotherWilayaCode(wilayaCode);
  const live = liveTariffs[wilayaCode] ?? (motherCode ? liveTariffs[motherCode] : undefined);
  if (live) {
    const liveFee = deliveryType === "STOP_DESK" ? live.stopdesk : live.domicile;
    if (Number.isFinite(liveFee) && liveFee > 0) return liveFee;
  }
  const wilaya = ALGERIA_69_WILAYAS.find((w) => w.code === wilayaCode);
  const zone = wilaya?.zone ?? 2;

  if (deliveryType === "STOP_DESK") {
    switch (zone) {
      case 1:
        return 350; // Central / Origin (Biskra, Batna, Ouled Djellal)
      case 2:
        return 400; // Northern & Coastal (Alger, Oran, Constantine)
      case 3:
        return 450; // High Plateaus
      case 4:
        return 500; // Near Sahara
      case 5:
        return 600; // Far South (nearest central/wilaya agency pickup)
    }
  }

  // DOMICILE
  switch (zone) {
    case 1:
      return 450; // Central
    case 2:
      return 500; // Northern (Alger, Oran)
    case 3:
      return 650; // High Plateaus
    case 4:
      return 800; // Near Sahara
    case 5:
      return 1000; // Far South (In Guezzam, Tamanrasset, etc.)
  }
}

// ── 4. Zod Validation Schema ────────────────────────────────────────────────

export const codOrderSubmissionSchema = z
  .object({
    customerName: z
      .string({ message: "Nom complet requis" })
      .trim()
      .min(2, "Nom complet invalide (au moins 2 caractères requis)")
      .max(100, "Le nom ne doit pas dépasser 100 caractères"),
    customerPhone: z
      .string({ message: "Numéro de téléphone requis" })
      .trim()
      .refine((val) => isValidAlgerianPhone(val), {
        message:
          "Numéro de téléphone mobile algérien invalide (doit commencer par 05, 06 ou 07 et contenir 10 chiffres)",
      }),
    customerPhone2: z
      .string()
      .optional()
      .refine((val) => !val || val.trim() === "" || isValidAlgerianPhone(val), {
        message: "Numéro de téléphone secondaire invalide",
      }),
    wilayaCode: z
      .number({ message: "Code Wilaya invalide" })
      .int()
      .min(1, "Code Wilaya invalide (doit être entre 1 et 69)")
      .max(69, "Code Wilaya invalide (doit être entre 1 et 69)"),
    wilayaName: z.string({ message: "Nom de la Wilaya requis" }).min(1, "Nom de la Wilaya requis"),
    communeName: z.string({ message: "Nom de la Commune requis" }).min(1, "Nom de la Commune requis"),
    deliveryType: z.enum(["DOMICILE", "STOP_DESK"]),
    deliveryAddress: z.string().optional(),
    packId: z
      .string()
      .trim()
      .min(1, "Produit requis")
      .max(80, "Identifiant produit invalide")
      .regex(/^[A-Za-z0-9_-]+$/, "Identifiant produit invalide"),
    productName: z.string({ message: "Nom du produit requis" }).min(1, "Nom du produit requis"),
    quantity: z.number().int().min(1).max(20).optional(),
    variantId: z.string().trim().max(64).optional(),
    variantLabel: z.string().trim().max(160).optional(),
    productPrice: z.number().positive("Prix du produit invalide"),
    shippingFee: z.number().nonnegative("Frais de livraison invalides"),
    totalPayable: z.number().positive("Montant total invalide"),
    honeypot: z.string().optional(),
    idempotencyKey: z
      .string({ message: "Clé d'idempotence requise" })
      .trim()
      .min(10, "Clé d'idempotence invalide (au moins 10 caractères)")
      .max(128, "Clé d'idempotence trop longue")
      .regex(/^[a-zA-Z0-9_-]+$/, "Caractères non autorisés dans la clé d'idempotence"),
    fbCampaignId: z.string().trim().max(255).optional(),
    fbAdsetId: z.string().trim().max(255).optional(),
    fbAdId: z.string().trim().max(255).optional(),
    adName: z.string().trim().max(255).optional(),
    fbclid: z.string().trim().max(2048).optional(),
    fbc: z
      .string()
      .trim()
      .max(2048)
      .refine((val) => !val || /^fb\.\d+\.\d+\..+$/.test(val), {
        message: "Format fbc invalide",
      })
      .optional(),
    utmCampaign: z.string().trim().max(255).optional(),
    utmSource: z.string().trim().max(255).optional(),
    utmMedium: z.string().trim().max(255).optional(),
    utmContent: z.string().trim().max(255).optional(),
    utmTerm: z.string().trim().max(255).optional(),
    attributionSource: z.string().trim().max(100).optional(),
    sessionId: z.string().trim().max(100).optional(),
    landingUrl: z.string().trim().max(512).optional(),
    fbp: z
      .string()
      .trim()
      .max(255)
      .refine((val) => !val || /^fb\.\d+\.\d+\.[A-Za-z0-9_.-]+$/.test(val), {
        message: "Format fbp invalide",
      })
      .optional(),
    customerEmail: z
      .string()
      .trim()
      .max(254)
      .refine((val) => !val || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val), {
        message: "البريد الإلكتروني غير صالح",
      })
      .optional(),
    visitorId: z
      .string()
      .trim()
      .max(64)
      .refine((val) => !val || /^[a-zA-Z0-9_-]{12,64}$/.test(val), {
        message: "Identifiant visiteur invalide",
      })
      .optional(),
    ttclid: z.string().trim().max(2048).optional(),
    ttp: z.string().trim().max(255).optional(),
    behavioralSignals: BehavioralSignalsSchema.optional(),
    sourceUrl: z
      .string()
      .trim()
      .max(512)
      .refine((val) => !val || /^https?:\/\/[^\s<>"{}|\\^`]+$/i.test(val), {
        message: "URL source invalide",
      })
      .optional(),
  })
  .superRefine((data, ctx) => {
    // 1. Honeypot Bot Detection
    if (data.honeypot && data.honeypot.trim().length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Bot submission detected via honeypot trap",
        path: ["honeypot"],
      });
    }

    // 2. Street address / neighborhood is optional (non-mandatory) for both DOMICILE and STOP_DESK.

    // 3. Product price is verified against the live catalog in submitCodOrderAction (server).

    // 4. Net total arithmetic consistency
    if (data.totalPayable !== data.productPrice + data.shippingFee) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Le montant total doit être égal au sous-total plus les frais de livraison",
        path: ["totalPayable"],
      });
    }

    // 5. Shipping tariff sanity check across 69 wilayas (0 is permitted here only if server catalog authorizes free shipping)
    try {
      const expectedShipping = calculateDeliveryTariff(data.wilayaCode, data.deliveryType);
      if (data.shippingFee !== expectedShipping && data.shippingFee !== 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Frais de livraison incorrects pour la wilaya ${data.wilayaCode}`,
          path: ["shippingFee"],
        });
      }
    } catch {
      // Invalid wilaya code already caught by field schema
    }
  });

export type CodOrderSubmissionSchemaType = z.infer<typeof codOrderSubmissionSchema>;

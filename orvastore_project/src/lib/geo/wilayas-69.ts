import wilayasMeta from "@/data/geoalgeria/wilayas-meta.json";

export type LogisticsZone = 1 | 2 | 3 | 4 | 5;

export interface Wilaya69Record {
  code: number;
  paddedCode: string;
  nameFr: string;
  nameAr: string;
  nameEn: string;
  zone: LogisticsZone;
  createdYear: number;
  motherWilayaCode: number | null;
  capitalNameFr: string;
  capitalNameAr: string;
  stopDeskDefaultAllowed: boolean;
}

const ZONE_BY_CODE: Record<number, LogisticsZone> = {
  1: 5,
  2: 2,
  3: 3,
  4: 2,
  5: 1,
  6: 2,
  7: 1,
  8: 4,
  9: 2,
  10: 2,
  11: 5,
  12: 2,
  13: 2,
  14: 3,
  15: 2,
  16: 2,
  17: 3,
  18: 2,
  19: 2,
  20: 3,
  21: 2,
  22: 2,
  23: 2,
  24: 2,
  25: 2,
  26: 2,
  27: 2,
  28: 3,
  29: 2,
  30: 4,
  31: 2,
  32: 4,
  33: 5,
  34: 2,
  35: 2,
  36: 2,
  37: 5,
  38: 3,
  39: 4,
  40: 2,
  41: 2,
  42: 2,
  43: 2,
  44: 2,
  45: 4,
  46: 2,
  47: 4,
  48: 2,
  49: 5,
  50: 5,
  51: 1,
  52: 5,
  53: 5,
  54: 5,
  55: 4,
  56: 5,
  57: 4,
  58: 5,
};

/** Law 26-06 (2026) 11 new wilayas -> mother wilaya codes */
export const MOTHER_WILAYA_MAP: Record<number, number> = {
  59: 3, // Aflou -> Laghouat
  60: 5, // Barika -> Batna
  61: 7, // El Kantara -> Biskra
  62: 12, // Bir El Ater -> Tebessa
  63: 13, // El Aricha -> Tlemcen
  64: 14, // Ksar Chellala -> Tiaret
  65: 17, // Ain Ouessara -> Djelfa
  66: 17, // Messaad -> Djelfa
  67: 26, // Ksar El Boukhari -> Medea
  68: 28, // Bou Saada -> M'Sila
  69: 32, // El Abiodh Sidi Cheikh -> El Bayadh
};

/** Preserves exact legacy first-commune capital fallback for wilayas 1..58 without bundling 401 KB communes.json. */
const CAPITAL_FALLBACK_BY_CODE: Record<number, { fr: string; ar: string }> = {
  2: { fr: "Abou El Hassane", ar: "أبو الحسن" },
  3: { fr: "Aïn Madhi", ar: "عين ماضي" },
  4: { fr: "Ain Babouche", ar: "عين ببوش" },
  5: { fr: "Ain Djasser", ar: "عين جاسر" },
  6: { fr: "Adekar", ar: "أدكار" },
  7: { fr: "Aïn Naga", ar: "عين الناقة" },
  8: { fr: "Abadla", ar: "العبادلة" },
  9: { fr: "Ain Romana", ar: "عين الرمانة" },
  10: { fr: "Aghbalou", ar: "أغبالو" },
  11: { fr: "Abelsa", ar: "ابلسة" },
  12: { fr: "Ain Zerga", ar: "عين الزرقاء" },
  13: { fr: "Aïn Fetah", ar: "عين فتاح" },
  14: { fr: "Aïn Bouchekif", ar: "عين بوشقيف" },
  15: { fr: "Abi-Youcef", ar: "أبي يوسف" },
  16: { fr: "Ain Benian", ar: "عين بنيان" },
  17: { fr: "Aïn Chouhada", ar: "عين الشهداء" },
  18: { fr: "Bordj T'har", ar: "برج الطهر" },
  19: { fr: "Ain Abessa", ar: "عين عباسة" },
  20: { fr: "Ain El Hadjar", ar: "عين الحجر" },
  21: { fr: "Ain Bouziane", ar: "عين بوزيان" },
  22: { fr: "Ain El Berd", ar: "عين البرد" },
  23: { fr: "Ain El Berda", ar: "عين الباردة" },
  24: { fr: "Ain Ben Beida", ar: "عين بن بيضاء" },
  25: { fr: "Ain Abid", ar: "عين عبيد" },
  26: { fr: "Aïssaouia", ar: "العيساوية" },
  27: { fr: "Achaacha", ar: "عشعاشة" },
  28: { fr: "Aïn El Hadjel", ar: "عين الحجل" },
  29: { fr: "Ain Fares", ar: "عين فارس" },
  30: { fr: "Ain Beida", ar: "عين البيضاء" },
  31: { fr: "Ain Biya", ar: "عين البية" },
  32: { fr: "Boualem", ar: "بوعلام" },
  33: { fr: "Bordj Omar Driss", ar: "برج عمر إدريس" },
  34: { fr: "Ain Taghrout", ar: "عين تاغروت" },
  35: { fr: "Afir", ar: "أعفير" },
  36: { fr: "Ain El Assel", ar: "عين العسل" },
  37: { fr: "Oum El Assel", ar: "أم العسل" },
  38: { fr: "Ammari", ar: "عماري" },
  39: { fr: "Bayadha", ar: "البياضة" },
  40: { fr: "Ain Touila", ar: "عين الطويلة" },
  41: { fr: "Ain Soltane", ar: "عين سلطان" },
  42: { fr: "Aghbal", ar: "أغبال" },
  43: { fr: "Ahmed Rachedi", ar: "أحمد راشدي" },
  44: { fr: "Ain-Benian", ar: "عين البنيان" },
  45: { fr: "Ain Ben Khelil", ar: "عين بن خليل" },
  46: { fr: "Aghlal", ar: "أغلال" },
  47: { fr: "Berriane", ar: "بريان" },
  48: { fr: "Ain Rahma", ar: "عين الرحمة" },
  49: { fr: "Aougrout", ar: "أوقروت" },
  51: { fr: "Besbes", ar: "بسباس" },
  52: { fr: "Tabelbala", ar: "تبلبالة" },
  53: { fr: "Ain Salah", ar: "عين صالح" },
  54: { fr: "Ain Guezzam", ar: "عين قزام" },
  55: { fr: "Benaceur", ar: "بن ناصر" },
  56: { fr: "Bordj El Haouass", ar: "برج الحواس" },
  57: { fr: "Djamaa", ar: "جامعة" },
};

const RAW_WILAYAS = (
  wilayasMeta as {
    wilayas: Array<{
      code: number;
      name_ar: string;
      name_fr: string;
      name_en?: string;
      created?: number;
      mother_wilaya_code?: number;
      communes?: Array<{ name_ar: string; name_fr: string }>;
    }>;
  }
).wilayas;

function normalizeSearchKey(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]/g, "");
}

export const ALGERIA_69_WILAYAS: Wilaya69Record[] = RAW_WILAYAS.map((w) => {
  const code = Number(w.code);
  const motherCode = w.mother_wilaya_code ? Number(w.mother_wilaya_code) : (MOTHER_WILAYA_MAP[code] ?? null);
  const zone: LogisticsZone = ZONE_BY_CODE[code] ?? (motherCode ? (ZONE_BY_CODE[motherCode] ?? 3) : 3);
  const firstMetaCommune = w.communes?.[0];
  const capitalFallback = CAPITAL_FALLBACK_BY_CODE[code];

  return {
    code,
    paddedCode: String(code).padStart(2, "0"),
    nameFr: w.name_fr,
    nameAr: w.name_ar,
    nameEn: w.name_en ?? w.name_fr,
    zone,
    createdYear: Number(w.created ?? 1984),
    motherWilayaCode: motherCode,
    capitalNameFr: firstMetaCommune?.name_fr ?? capitalFallback?.fr ?? w.name_fr,
    capitalNameAr: firstMetaCommune?.name_ar ?? capitalFallback?.ar ?? w.name_ar,
    stopDeskDefaultAllowed: code <= 48 && zone !== 5,
  };
}).sort((a, b) => a.code - b.code);

export const WILAYA_69_BY_CODE = new Map<number, Wilaya69Record>(ALGERIA_69_WILAYAS.map((w) => [w.code, w]));

const LOOKUP_NAME_TO_CODE = new Map<string, number>();
for (const w of ALGERIA_69_WILAYAS) {
  LOOKUP_NAME_TO_CODE.set(normalizeSearchKey(w.nameFr), w.code);
  LOOKUP_NAME_TO_CODE.set(normalizeSearchKey(w.nameAr), w.code);
  LOOKUP_NAME_TO_CODE.set(normalizeSearchKey(w.nameEn), w.code);
}

const EXTRA_ALIASES: Record<string, number> = {
  algiers: 16,
  msila: 28,
  eloued: 39,
  soukahras: 41,
  tamanrasset: 11,
  elmeniaa: 58,
  elmghair: 57,
  bordjbouarreridj: 34,
  sidibelabbes: 22,
  oumelbouaghi: 4,
  aindefla: 44,
  aintemouchent: 46,
  bousaada: 68,
  boussaada: 68,
  ainouessara: 65,
  ainoussara: 65,
  birelater: 62,
  aflou: 59,
  barika: 60,
  elkantara: 61,
  elaricha: 63,
  ksarchellala: 64,
  messaad: 66,
  ksarelboukhari: 67,
  elabiodhsidicheikh: 69,
};
for (const [alias, code] of Object.entries(EXTRA_ALIASES)) {
  if (!LOOKUP_NAME_TO_CODE.has(alias)) {
    LOOKUP_NAME_TO_CODE.set(alias, code);
  }
}

export function isNewWilaya69(code: number): boolean {
  return code >= 59 && code <= 69;
}

export function getMotherWilayaCode(code: number): number | null {
  return WILAYA_69_BY_CODE.get(code)?.motherWilayaCode ?? MOTHER_WILAYA_MAP[code] ?? null;
}

export function getWilaya69ByCode(code: number | null | undefined): Wilaya69Record | null {
  if (!code || !Number.isFinite(code)) return null;
  return WILAYA_69_BY_CODE.get(Number(code)) ?? null;
}

export function getWilayaCapital69(code: number): string {
  return WILAYA_69_BY_CODE.get(code)?.capitalNameFr ?? "Alger Centre";
}

export function getWilayaNameAr69(code: number): string {
  return WILAYA_69_BY_CODE.get(code)?.nameAr ?? `الولاية ${code}`;
}

/**
 * Extracts valid Wilaya code (1..69) from string or number. Returns null if unparseable.
 */
export function parseWilayaCode69(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") {
    return raw >= 1 && raw <= 69 ? Math.trunc(raw) : null;
  }

  const str = String(raw)
    .trim()
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
  if (!str) return null;

  const leadingNum =
    str.match(/^\s*0?(\d{1,2})(?=\s*(?:[-–—,()/]|$))/) ?? str.match(/(?:ولاية|wilaya)\s*0?(\d{1,2})\b/i);
  if (leadingNum) {
    const code = parseInt(leadingNum[1], 10);
    if (code >= 1 && code <= 69) return code;
  }

  const norm = normalizeSearchKey(str);
  if (norm && LOOKUP_NAME_TO_CODE.has(norm)) {
    return LOOKUP_NAME_TO_CODE.get(norm) ?? null;
  }

  const sortedEntries = Array.from(LOOKUP_NAME_TO_CODE.entries()).sort((a, b) => b[0].length - a[0].length);
  for (const [key, code] of sortedEntries) {
    if (key.length >= 3 && norm.includes(key)) {
      return code;
    }
  }

  const trailingNum = str.match(/\b0?([1-6]?[0-9])\b/);
  if (trailingNum) {
    const code = parseInt(trailingNum[1], 10);
    if (code >= 1 && code <= 69) return code;
  }

  return null;
}

export function extractWilayaCode69(raw: string | number | null | undefined, fallback = 16): number {
  return parseWilayaCode69(raw) ?? fallback;
}

/**
 * Maps a wilaya 1..69 to what the external carrier supports.
 * If the carrier only supports 1..58 (or explicit `supportedCodes` omits `code`),
 * delegates wilayas 59..69 cleanly to their Law 26-06 mother wilaya for Home Delivery.
 */
export function resolveCarrierWilayaCode(
  code: number,
  supportedCodes?: number[] | Set<number> | null,
): { carrierWilayaCode: number; routedViaMotherWilaya: boolean; motherWilayaCode: number | null } {
  const supportSet = supportedCodes ? (supportedCodes instanceof Set ? supportedCodes : new Set(supportedCodes)) : null;

  const isDirectlySupported = supportSet ? supportSet.has(code) : code >= 1 && code <= 58;
  if (isDirectlySupported) {
    return { carrierWilayaCode: code, routedViaMotherWilaya: false, motherWilayaCode: getMotherWilayaCode(code) };
  }

  const mother = getMotherWilayaCode(code);
  if (mother && (!supportSet || supportSet.has(mother))) {
    return { carrierWilayaCode: mother, routedViaMotherWilaya: true, motherWilayaCode: mother };
  }

  return { carrierWilayaCode: code, routedViaMotherWilaya: false, motherWilayaCode: mother };
}

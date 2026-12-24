/**
 * ORVA Store — Algeria Geo & Romanization Helpers for Meta EMQ Optimization
 *
 * Dual client/server safe module (zero node-only imports).
 * Maps Arabic/French Algerian wilayas & communes to official Meta `user_data`
 * formats (`ct`, `st`, `zp`) using `src/data/geoalgeria/communes.json`.
 */

import communesRaw from "@/data/geoalgeria/communes.json";
import { extractWilayaCode69, getWilaya69ByCode } from "@/lib/geo/wilayas-69";

interface RawCommuneRecord {
  commune_name_fr: string;
  commune_name_ar: string;
  wilaya_code: number;
  wilaya_name_fr: string;
  wilaya_name_ar: string;
  postal_code?: string;
}

const COMMUNES = communesRaw as RawCommuneRecord[];

const EMAIL_VALIDATION_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const ARABIC_DIACRITICS_REGEX = /[\u064B-\u065F\u0670\u0640]/g;

const ARABIC_CHAR_TO_LATIN: Record<string, string> = {
  ا: "a",
  أ: "a",
  إ: "i",
  آ: "a",
  ٱ: "a",
  ب: "b",
  ت: "t",
  ث: "th",
  ج: "j",
  ح: "h",
  خ: "kh",
  د: "d",
  ذ: "dh",
  ر: "r",
  ز: "z",
  س: "s",
  ش: "sh",
  ص: "s",
  ض: "d",
  ط: "t",
  ظ: "z",
  ع: "a",
  غ: "gh",
  ف: "f",
  ق: "k",
  ك: "k",
  ل: "l",
  م: "m",
  ن: "n",
  ه: "h",
  ة: "a",
  و: "w",
  ؤ: "o",
  ي: "y",
  ى: "a",
  ئ: "i",
  ء: "",
  ڨ: "g",
  گ: "g",
  ڤ: "v",
  پ: "p",
  چ: "ch",
};

const COMMON_ARABIC_GIVEN_NAMES: Record<string, string> = {
  محمد: "mohamed",
  أحمد: "ahmed",
  احمد: "ahmed",
  علي: "ali",
  عمر: "omar",
  يوسف: "youssef",
  أمين: "amine",
  امين: "amine",
  كريم: "karim",
  رشيد: "rachid",
  سمير: "samir",
  وليد: "walid",
  خالد: "khaled",
  بلال: "bilal",
  نسيم: "nassim",
  سفيان: "sofiane",
  رضا: "redha",
  ياسين: "yacine",
  إبراهيم: "ibrahim",
  ابراهيم: "ibrahim",
  فؤاد: "fouad",
  طارق: "tarek",
  جمال: "djamel",
  عادل: "adel",
  نبيل: "nabil",
  فريد: "farid",
  منير: "mounir",
  حسين: "hocine",
  سليم: "salim",
  فاطمة: "fatima",
  مريم: "meriem",
  سارة: "sara",
  أمينة: "amina",
  امينة: "amina",
  إيمان: "imane",
  ايمان: "imane",
  خديجة: "khadija",
  ياسمين: "yasmine",
  نور: "nour",
  ريم: "rym",
  بن: "ben",
  بوال: "bou",
};

/** Converts Arabic-Indic / Persian digits to ASCII 0-9. */
export function toAsciiDigitsMeta(value: string): string {
  return value
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
}

/**
 * Normalizes phone numbers to Meta E.164 digits without leading `+` or `00`.
 * Algerian formats (`0550123456`, `+213 550 12 34 56`, `002130550123456`, etc.)
 * become `213` + 9 digits (e.g. `213550123456`).
 */
export function normalizePhoneForMetaE164(raw?: string | null): string {
  if (!raw) return "";
  const digits = toAsciiDigitsMeta(String(raw)).replace(/\D/g, "");
  if (!digits) return "";

  let match = digits.match(/^002130([1-9]\d{8})$/);
  if (match) return `213${match[1]}`;

  match = digits.match(/^00213([1-9]\d{8})$/);
  if (match) return `213${match[1]}`;

  match = digits.match(/^2130([1-9]\d{8})$/);
  if (match) return `213${match[1]}`;

  match = digits.match(/^213([1-9]\d{8})$/);
  if (match) return `213${match[1]}`;

  match = digits.match(/^0([567]\d{8})$/);
  if (match) return `213${match[1]}`;

  match = digits.match(/^0([1-4]\d{8})$/);
  if (match) return `213${match[1]}`;

  match = digits.match(/^([567]\d{8})$/);
  if (match) return `213${match[1]}`;

  const stripped = digits.replace(/^00+/, "");
  return stripped.length >= 6 ? stripped : "";
}

function normArKey(val: string): string {
  return val
    .replace(ARABIC_DIACRITICS_REGEX, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}

function normRomanCompact(val: string): string {
  return val
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function containsArabicScript(value?: string | null): boolean {
  return Boolean(value && /[\u0600-\u06FF]/.test(value));
}

/** Deterministic Arabic -> lowercase Roman (`a-z0-9`) transliteration for Meta EMQ matching. */
export function transliterateArabicToLatin(raw?: string | null): string {
  const input = String(raw ?? "")
    .replace(ARABIC_DIACRITICS_REGEX, "")
    .trim();
  if (!input) return "";

  const words = input.split(/\s+/).filter(Boolean);
  const mapped = words.map((word) => {
    const exact = COMMON_ARABIC_GIVEN_NAMES[word] ?? COMMON_ARABIC_GIVEN_NAMES[normArKey(word)];
    if (exact) return exact;
    let out = "";
    for (const ch of word) {
      out += ARABIC_CHAR_TO_LATIN[ch] ?? ch;
    }
    return out;
  });

  return normRomanCompact(mapped.join(""));
}

/** Validates & normalizes email for Meta (`em`): trim + lowercase. Returns `""` if invalid. */
export function normalizeEmailForMeta(raw?: string | null): string {
  const clean = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (!clean || clean.length > 254) return "";
  return EMAIL_VALIDATION_REGEX.test(clean) ? clean : "";
}

/** Normalizes postal/zip code for Meta (`zp`): ASCII digits/letters, lowercase, no spaces or dash. */
export function normalizePostalCodeForMeta(raw?: string | null): string {
  const clean = toAsciiDigitsMeta(String(raw ?? ""))
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "");
  return /^[a-z0-9]{3,12}$/.test(clean) ? clean : "";
}

export interface AlgeriaMetaGeoResult {
  wilayaCode?: number;
  cityFr?: string;
  stateFr?: string;
  postalCode?: string;
}

/**
 * Resolves Algerian wilaya + commune (Arabic or French) to Meta-recommended Romanized
 * `cityFr` (`ct`), `stateFr` (`st`), and 5-digit `postalCode` (`zp`) using `communes.json`.
 */
export function resolveAlgeriaGeoForMeta(input: {
  wilayaCode?: number | null;
  wilayaName?: string | null;
  communeName?: string | null;
  postalCode?: string | null;
}): AlgeriaMetaGeoResult {
  const rawWilaya = String(input.wilayaName ?? "").trim();
  const rawCommune = String(input.communeName ?? "").trim();
  const code =
    typeof input.wilayaCode === "number" &&
    Number.isInteger(input.wilayaCode) &&
    input.wilayaCode >= 1 &&
    input.wilayaCode <= 69
      ? input.wilayaCode
      : rawWilaya
        ? extractWilayaCode69(rawWilaya, 0) || undefined
        : undefined;

  const wilayaRec = code ? getWilaya69ByCode(code) : undefined;
  let stateFr = wilayaRec?.nameFr ? normRomanCompact(wilayaRec.nameFr) : undefined;
  let cityFr: string | undefined;
  let postalCode = normalizePostalCodeForMeta(input.postalCode) || undefined;

  if (rawCommune) {
    const arTarget = normArKey(rawCommune);
    const latTarget = normRomanCompact(rawCommune);
    const pool = code ? COMMUNES.filter((c) => c.wilaya_code === code) : COMMUNES;

    const matched =
      pool.find(
        (c) =>
          (arTarget && normArKey(c.commune_name_ar) === arTarget) ||
          (latTarget && normRomanCompact(c.commune_name_fr) === latTarget),
      ) ??
      pool.find(
        (c) =>
          (arTarget && arTarget.length >= 3 && normArKey(c.commune_name_ar).includes(arTarget)) ||
          (latTarget && latTarget.length >= 4 && normRomanCompact(c.commune_name_fr).includes(latTarget)),
      );

    if (matched) {
      cityFr = normRomanCompact(matched.commune_name_fr) || undefined;
      if (!stateFr && matched.wilaya_name_fr) {
        stateFr = normRomanCompact(matched.wilaya_name_fr) || undefined;
      }
      if (!postalCode && matched.postal_code) {
        postalCode = normalizePostalCodeForMeta(matched.postal_code) || undefined;
      }
    }
  }

  if (!postalCode && code) {
    const wilayaFallback = COMMUNES.find(
      (c) => c.wilaya_code === code && c.postal_code && normalizePostalCodeForMeta(c.postal_code),
    );
    if (wilayaFallback?.postal_code) {
      postalCode = normalizePostalCodeForMeta(wilayaFallback.postal_code) || undefined;
    } else if (code >= 1 && code <= 58) {
      postalCode = `${String(code).padStart(2, "0")}000`;
    }
  }

  return {
    wilayaCode: code,
    cityFr,
    stateFr,
    postalCode,
  };
}

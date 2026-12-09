import { type NextRequest, NextResponse } from "next/server";

import communesRawData from "@/data/geoalgeria/communes.json";
import wilayasMeta from "@/data/geoalgeria/wilayas-meta.json";
import { getMotherWilayaCode, parseWilayaCode69 } from "@/lib/geo/algeria-69";

export interface DeliveryCommuneItem {
  id: number;
  commune_name_fr: string;
  commune_name_ar: string;
  daira_name_fr?: string;
  wilaya_code: number;
  wilaya_name_fr: string;
  wilaya_name_ar: string;
  postal_code?: string;
}

const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=3600, s-maxage=86400",
} as const;

let cachedCommunesByWilaya: Map<number, DeliveryCommuneItem[]> | null = null;

function getCommunesByWilayaMap(): Map<number, DeliveryCommuneItem[]> {
  if (cachedCommunesByWilaya) return cachedCommunesByWilaya;

  const map = new Map<number, DeliveryCommuneItem[]>();
  const rawList = communesRawData as DeliveryCommuneItem[];
  for (const item of rawList) {
    const code = Number(item.wilaya_code);
    if (!Number.isInteger(code) || code < 1 || code > 69) continue;
    let bucket = map.get(code);
    if (!bucket) {
      bucket = [];
      map.set(code, bucket);
    }
    bucket.push(item);
  }

  // Ensure Law 26-06 wilayas (59..69) always have communes populated even if omitted from raw JSON
  const metaWilayas = (
    wilayasMeta as {
      wilayas?: Array<{
        code: number;
        name_ar: string;
        name_fr: string;
        communes?: Array<{ name_ar: string; name_fr: string }>;
      }>;
    }
  ).wilayas;

  if (Array.isArray(metaWilayas)) {
    for (const w of metaWilayas) {
      const code = Number(w.code);
      if (!Number.isInteger(code) || code < 1 || code > 69 || map.has(code)) continue;
      if (Array.isArray(w.communes) && w.communes.length > 0) {
        map.set(
          code,
          w.communes.map((c, idx) => ({
            id: code * 1000 + idx + 1,
            commune_name_fr: c.name_fr,
            commune_name_ar: c.name_ar,
            wilaya_code: code,
            wilaya_name_fr: w.name_fr,
            wilaya_name_ar: w.name_ar,
          })),
        );
        continue;
      }
      const mother = getMotherWilayaCode(code);
      if (mother && map.has(mother)) {
        map.set(code, map.get(mother) ?? []);
      }
    }
  }

  cachedCommunesByWilaya = map;
  return map;
}

function resolveRequestedWilayaCode(raw: string | null): number | null {
  const clean = typeof raw === "string" ? raw.trim() : "";
  if (!clean || clean.length > 80) return null;

  if (/^\d{1,2}$/.test(clean)) {
    const numeric = Number(clean);
    return Number.isInteger(numeric) && numeric >= 1 && numeric <= 69 ? numeric : null;
  }

  // Reject any string containing digits or non-name punctuation/operators before name lookup.
  if (!/^[\p{L}\s'\-–]+$/u.test(clean)) {
    return null;
  }

  return parseWilayaCode69(clean);
}

export async function GET(request: NextRequest) {
  try {
    const rawWilaya = new URL(request.url).searchParams.get("wilaya");
    const wilayaCode = resolveRequestedWilayaCode(rawWilaya);

    if (wilayaCode === null) {
      return NextResponse.json({ ok: false, error: "يرجى تحديد رمز أو اسم ولاية صالح (1 إلى 69)." }, { status: 400 });
    }

    const communes = getCommunesByWilayaMap().get(wilayaCode) ?? [];
    return NextResponse.json({ ok: true, wilaya: wilayaCode, communes }, { status: 200, headers: CACHE_HEADERS });
  } catch {
    return NextResponse.json({ ok: false, error: "تعذر تحميل قائمة البلديات حالياً." }, { status: 500 });
  }
}

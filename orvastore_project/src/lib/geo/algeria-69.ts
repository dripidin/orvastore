import communesRaw from "@/data/geoalgeria/communes.json";
import wilayasMeta from "@/data/geoalgeria/wilayas-meta.json";

import { getMotherWilayaCode } from "./wilayas-69";

export {
  ALGERIA_69_WILAYAS,
  extractWilayaCode69,
  getMotherWilayaCode,
  getWilaya69ByCode,
  getWilayaCapital69,
  getWilayaNameAr69,
  isNewWilaya69,
  type LogisticsZone,
  MOTHER_WILAYA_MAP,
  parseWilayaCode69,
  resolveCarrierWilayaCode,
  WILAYA_69_BY_CODE,
  type Wilaya69Record,
} from "./wilayas-69";

export interface Commune69Item {
  id: number;
  commune_name_fr: string;
  commune_name_ar: string;
  daira_name_fr: string;
  wilaya_code: number;
  wilaya_name_fr: string;
  wilaya_name_ar: string;
  postal_code: string;
}

const RAW_WILAYAS = (
  wilayasMeta as {
    wilayas: Array<{
      code: number;
      communes?: Array<{ name_ar: string; name_fr: string }>;
    }>;
  }
).wilayas;
const ALL_COMMUNES = communesRaw as Commune69Item[];

/**
 * Returns communes list for any wilaya 1..69.
 * Uses communes.json first (already 1,541 communes across 69 wilayas) with wilayas-meta fallback.
 */
export function getCommunesForWilaya69(wilayaCode: number): Array<{ ar: string; fr: string; postalCode?: string }> {
  const fromCommunes = ALL_COMMUNES.filter((c) => Number(c.wilaya_code) === wilayaCode).map((c) => ({
    ar: c.commune_name_ar,
    fr: c.commune_name_fr,
    postalCode: c.postal_code,
  }));

  if (fromCommunes.length > 0) return fromCommunes;

  const meta = RAW_WILAYAS.find((w) => Number(w.code) === wilayaCode);
  if (meta?.communes?.length) {
    return meta.communes.map((c) => ({ ar: c.name_ar, fr: c.name_fr }));
  }

  const mother = getMotherWilayaCode(wilayaCode);
  if (mother) {
    return ALL_COMMUNES.filter((c) => Number(c.wilaya_code) === mother).map((c) => ({
      ar: c.commune_name_ar,
      fr: c.commune_name_fr,
      postalCode: c.postal_code,
    }));
  }

  return [];
}

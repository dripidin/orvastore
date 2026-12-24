/**
 * Profitability settings & persisted per-campaign manual cost overrides.
 * Stored under `site_settings.integrations.profitability` so no DB schema change
 * or `product_campaign_links` NOT NULL relaxation is required.
 */

export interface ProfitabilityCampaignOverride {
  adSpendDzd?: number;
  unitCogsDzd?: number;
  returnShippingLossDzd?: number;
  packagingCostDzd?: number;
  confirmationCommissionDzd?: number;
}

export interface ProfitabilitySettingsConfig {
  eurToDzdRate: number;
  usdToDzdRate: number;
  defaultUnitCogsDzd: number;
  defaultPackagingCostDzd: number;
  confirmationCommissionDzd: number;
  defaultReturnShippingLossDzd: number;
  campaigns: Record<string, ProfitabilityCampaignOverride>;
}

export const DEFAULT_PROFITABILITY_SETTINGS: ProfitabilitySettingsConfig = {
  eurToDzdRate: 265,
  usdToDzdRate: 280,
  defaultUnitCogsDzd: 0,
  defaultPackagingCostDzd: 0,
  confirmationCommissionDzd: 0,
  defaultReturnShippingLossDzd: 200,
  campaigns: {},
};

function toNonNegativeNumber(value: unknown, fallback: number, max = 10_000_000): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }
  return Math.min(max, Math.round(parsed * 100) / 100);
}

function toOptionalNonNegativeInt(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return undefined;
  return Math.max(0, Math.min(100_000_000, Math.round(parsed)));
}

export function sanitizeProfitabilitySettings(
  raw: unknown,
  base: ProfitabilitySettingsConfig = DEFAULT_PROFITABILITY_SETTINGS,
): ProfitabilitySettingsConfig {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

  const eurRateRaw = toNonNegativeNumber(obj.eurToDzdRate ?? obj.eur_to_dzd_rate, base.eurToDzdRate, 10000);
  const usdRateRaw = toNonNegativeNumber(obj.usdToDzdRate ?? obj.usd_to_dzd_rate, base.usdToDzdRate, 10000);

  const rawCampaigns =
    obj.campaigns && typeof obj.campaigns === "object" ? (obj.campaigns as Record<string, unknown>) : base.campaigns;

  const cleanCampaigns: Record<string, ProfitabilityCampaignOverride> = {};
  for (const [key, entry] of Object.entries(rawCampaigns)) {
    const cleanKey = key.trim().slice(0, 140);
    if (!cleanKey || !entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const normalized: ProfitabilityCampaignOverride = {};
    const adSpend = toOptionalNonNegativeInt(rec.adSpendDzd ?? rec.ad_spend_dzd);
    const unitCogs = toOptionalNonNegativeInt(rec.unitCogsDzd ?? rec.unit_cogs_dzd);
    const retLoss = toOptionalNonNegativeInt(rec.returnShippingLossDzd ?? rec.return_shipping_loss_dzd);
    const packaging = toOptionalNonNegativeInt(rec.packagingCostDzd ?? rec.packaging_cost_dzd);
    const confirmComm = toOptionalNonNegativeInt(rec.confirmationCommissionDzd ?? rec.confirmation_commission_dzd);
    if (adSpend !== undefined) normalized.adSpendDzd = adSpend;
    if (unitCogs !== undefined) normalized.unitCogsDzd = unitCogs;
    if (retLoss !== undefined) normalized.returnShippingLossDzd = retLoss;
    if (packaging !== undefined) normalized.packagingCostDzd = packaging;
    if (confirmComm !== undefined) normalized.confirmationCommissionDzd = confirmComm;
    if (Object.keys(normalized).length > 0) {
      cleanCampaigns[cleanKey] = normalized;
    }
  }

  return {
    eurToDzdRate: eurRateRaw > 0 ? eurRateRaw : DEFAULT_PROFITABILITY_SETTINGS.eurToDzdRate,
    usdToDzdRate: usdRateRaw > 0 ? usdRateRaw : DEFAULT_PROFITABILITY_SETTINGS.usdToDzdRate,
    defaultUnitCogsDzd: Math.round(
      toNonNegativeNumber(obj.defaultUnitCogsDzd ?? obj.default_unit_cogs_dzd, base.defaultUnitCogsDzd),
    ),
    defaultPackagingCostDzd: Math.round(
      toNonNegativeNumber(obj.defaultPackagingCostDzd ?? obj.default_packaging_cost_dzd, base.defaultPackagingCostDzd),
    ),
    confirmationCommissionDzd: Math.round(
      toNonNegativeNumber(
        obj.confirmationCommissionDzd ?? obj.confirmation_commission_dzd,
        base.confirmationCommissionDzd,
      ),
    ),
    defaultReturnShippingLossDzd: Math.round(
      toNonNegativeNumber(
        obj.defaultReturnShippingLossDzd ?? obj.default_return_shipping_loss_dzd,
        base.defaultReturnShippingLossDzd,
      ),
    ),
    campaigns: cleanCampaigns,
  };
}

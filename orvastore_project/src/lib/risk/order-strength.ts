/**
 * Shared 4-Bar Order Strength & Customer Reliability Assessment.
 * Maps checkout risk score, customer return/delivery history, wilaya risk,
 * and order outcome into a uniform 1..4 signal-bar rating used across
 * the Orders Table, Confirm Desk, and Admin AI Agent.
 */

export type OrderStrengthBarsLevel = 1 | 2 | 3 | 4;
export type OrderStrengthTone = "rose" | "amber" | "sky" | "emerald";
export type OrderStrengthFilterValue = "ALL" | "4" | "3" | "2" | "1" | "WEAK";

export interface OrderStrengthInput {
  riskScore?: number | null;
  riskLevel?: string | null;
  riskDecision?: string | null;
  riskReasons?: string[] | null;
  status?: string | null;
  isSpam?: boolean | null;
  wilayaWarning?: boolean | null;
  customerDeliveredCount?: number | null;
  customerReturnedCount?: number | null;
  customerCancelledCount?: number | null;
  customerTrustStatus?: string | null;
}

export interface OrderStrengthAssessment {
  bars: OrderStrengthBarsLevel;
  effectiveRiskScore: number;
  labelAr: string;
  shortLabelAr: string;
  tone: OrderStrengthTone;
  reasons: string[];
}

export function computeOrderStrength(input: OrderStrengthInput): OrderStrengthAssessment {
  const rawScore = Math.max(0, Math.min(100, Number(input.riskScore ?? 0) || 0));
  const status = String(input.status ?? "")
    .trim()
    .toLowerCase();
  const riskLevel = String(input.riskLevel ?? "LOW")
    .trim()
    .toUpperCase();
  const riskDecision = String(input.riskDecision ?? "ALLOW")
    .trim()
    .toUpperCase();
  const trustStatus = String(input.customerTrustStatus ?? "NEUTRAL")
    .trim()
    .toUpperCase();

  const deliveredCount = Math.max(0, Number(input.customerDeliveredCount ?? 0) || 0);
  const returnedCount = Math.max(0, Number(input.customerReturnedCount ?? 0) || 0);
  const cancelledCount = Math.max(0, Number(input.customerCancelledCount ?? 0) || 0);
  const wilayaWarning = Boolean(input.wilayaWarning);
  const reasons = Array.isArray(input.riskReasons) ? [...input.riskReasons] : [];

  let effectiveRiskScore = rawScore;

  // Ensure returned / cancelled orders or repeat-return phones never look like zero-risk spotless orders
  if (status === "returned") {
    const returnFloor = returnedCount >= 2 && deliveredCount === 0 ? 70 : 40;
    if (effectiveRiskScore < returnFloor) {
      effectiveRiskScore = returnFloor;
    }
    if (!reasons.some((r) => r.includes("مرتجع") || r.includes("روتور"))) {
      reasons.unshift(
        returnedCount >= 2
          ? `سجل مرتجعات متكرر (${returnedCount} طرود مرتجعة)`
          : "الطلبية في حالة مرتجع لدى شركة التوصيل",
      );
    }
  } else if (status === "cancelled" || status === "canceled") {
    if (deliveredCount === 0 && effectiveRiskScore < 25) {
      effectiveRiskScore = 25;
    }
    if (!reasons.some((r) => r.includes("إلغاء") || r.includes("ملغ"))) {
      reasons.unshift("طلبية ملغاة بدون سجل استلام سابق");
    }
  } else if (returnedCount >= 2 && deliveredCount === 0 && effectiveRiskScore < 65) {
    effectiveRiskScore = 65;
  } else if (returnedCount === 1 && deliveredCount === 0 && effectiveRiskScore < 30) {
    effectiveRiskScore = 30;
  } else if (cancelledCount >= 2 && deliveredCount === 0 && effectiveRiskScore < 25) {
    effectiveRiskScore = 25;
  }

  // 1 Bar — Critical Risk / Spam / Repeat Non-Delivery
  if (
    input.isSpam ||
    riskDecision === "BLOCK" ||
    riskDecision === "SPAM" ||
    trustStatus === "BLOCKED" ||
    effectiveRiskScore >= 55 ||
    riskLevel === "HIGH" ||
    (returnedCount >= 2 && deliveredCount === 0)
  ) {
    return {
      bars: 1,
      effectiveRiskScore,
      labelAr: "ضعيفة / خطر مرتفع",
      shortLabelAr: "ضعيفة",
      tone: "rose",
      reasons,
    };
  }

  // 2 Bars — Cautious / Prior Return / Cancelled / Low-Delivery Wilaya
  if (
    effectiveRiskScore >= 25 ||
    riskLevel === "MEDIUM" ||
    riskDecision === "REVIEW" ||
    wilayaWarning ||
    status === "returned" ||
    status === "cancelled" ||
    status === "canceled" ||
    trustStatus === "WATCHLIST" ||
    (returnedCount >= 1 && deliveredCount === 0)
  ) {
    return {
      bars: 2,
      effectiveRiskScore,
      labelAr: "حذرة / تحتاج تأكيد",
      shortLabelAr: "حذرة",
      tone: "amber",
      reasons,
    };
  }

  // 4 Bars — Verified Delivered or Trusted Repeat Customer
  if (
    status === "delivered" ||
    trustStatus === "TRUSTED_BUYER" ||
    (deliveredCount >= 1 && returnedCount === 0 && effectiveRiskScore < 20)
  ) {
    if (deliveredCount > 0 && !reasons.some((r) => r.includes("تسليم") || r.includes("موثوق"))) {
      reasons.unshift(`عميل موثوق (${deliveredCount} طلبات مستلمة بنجاح)`);
    }
    return {
      bars: 4,
      effectiveRiskScore,
      labelAr: "ممتازة / موثوق",
      shortLabelAr: "ممتازة",
      tone: "emerald",
      reasons,
    };
  }

  // 3 Bars — Clean First-Time / Standard Order
  return {
    bars: 3,
    effectiveRiskScore,
    labelAr: "جيدة (طلبية جديدة)",
    shortLabelAr: "جيدة",
    tone: "sky",
    reasons,
  };
}

export function matchesOrderStrengthFilter(
  order: { strengthBars?: number | null },
  filter: OrderStrengthFilterValue | string | undefined,
): boolean {
  if (!filter || filter === "ALL") return true;
  const bars = Number(order.strengthBars ?? 3);
  if (filter === "WEAK") return bars <= 2;
  if (filter === "4") return bars === 4;
  if (filter === "3") return bars === 3;
  if (filter === "2") return bars === 2;
  if (filter === "1") return bars === 1;
  return true;
}

/**
 * Parses natural Arabic/English queries asking the Admin AI Agent to filter by order strength.
 * Returns null if the query is not asking to filter by strength/risk level.
 */
export function parseStrengthQueryIntent(query: string): OrderStrengthBarsLevel[] | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;

  if (/(^|\s)(1\s*بار|بار\s*1|1\s*bar|خطر|مرتفع الخطورة|مشبوهة|ضعيفة جداً)/.test(q)) {
    return [1];
  }
  if (/(^|\s)(2\s*بار|بار\s*2|2\s*bar|حذرة|متوسطة الخطورة)/.test(q)) {
    return [2];
  }
  if (/(^|\s)(3\s*بار|بار\s*3|3\s*bar)/.test(q)) {
    return [3];
  }
  if (/(^|\s)(4\s*بار|بار\s*4|4\s*bar|ممتازة|موثوقة|القوية جداً)/.test(q)) {
    return [4];
  }
  if (/ضعيف|ضعيفة|سيئة|وهمية|روتور|مرتجع|خطورة|weak|low strength|risky/.test(q)) {
    return [1, 2];
  }
  if (/قوي|قوية|موثوق|مضمونة|strong|trusted|high strength/.test(q)) {
    return [3, 4];
  }
  return null;
}

/**
 * Shared visibility rules for orders lists.
 * Fake-archived spam stays on the spam archive section only.
 * Quarantined rows stay off the normal orders list.
 */

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function isFakeOrderArchived(order: unknown): boolean {
  const row = asRecord(order);
  if (row.fakeOrderArchived === true || row.fake_order_archived === true) return true;
  const meta = asRecord(row.metadata);
  if (meta.fakeOrderArchived === true || meta.fake_order_archived === true) return true;
  const risk = asRecord(meta.risk);
  return risk.fakeOrderArchived === true || risk.fake_order_archived === true;
}

export function isQuarantinedOrder(order: unknown): boolean {
  const row = asRecord(order);
  if (row.is_spam === true || row.is_spam === 1 || row.isSpam === true) return true;
  if (row.is_spam === false || row.is_spam === 0 || row.isSpam === false) return false;
  const meta = asRecord(row.metadata);
  const risk = asRecord(meta.risk);
  if (risk.isSpam === true) return true;
  const decision = String(row.risk_decision ?? row.riskDecision ?? risk.decision ?? "")
    .trim()
    .toUpperCase();
  return decision === "SPAM" || decision === "BLOCK" || decision === "QUARANTINE";
}

export function isConversionArchivedOrder(order: unknown): boolean {
  const row = asRecord(order);
  if (row.conversionArchived === true || row.conversion_archived === true) return true;
  const meta = asRecord(row.metadata);
  return meta.conversionArchived === true || meta.conversion_archived === true;
}

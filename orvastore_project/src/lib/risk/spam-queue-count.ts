/**
 * Single source of truth for whether an order belongs in the Spams queue.
 * Guarantees no order can ever disappear from BOTH Orders Management and Spams:
 * - If an admin explicitly released it (`metadata.risk.releasedByAdmin === true`), it is NOT spam.
 * - Otherwise, if `is_spam` is true, OR `metadata.risk.isSpam` is true, OR `risk_decision` is
 *   SPAM/BLOCK/QUARANTINE, it belongs in Spams (even if a legacy insert left `is_spam = false`).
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

export function isOrderInSpamQueue(row: Record<string, unknown>): boolean {
  const meta = asRecord(row.metadata);
  const metaRisk = asRecord(meta.risk);
  if (metaRisk.releasedByAdmin === true && row.is_spam !== true && row.is_spam !== 1 && row.isSpam !== true) {
    return false;
  }
  if (row.is_spam === true || row.is_spam === 1 || row.isSpam === true) return true;
  if (metaRisk.isSpam === true) return true;
  const dec = String(row.risk_decision ?? row.riskDecision ?? "")
    .trim()
    .toUpperCase();
  return dec === "SPAM" || dec === "BLOCK" || dec === "QUARANTINE";
}

export function isActiveSpamRow(row: Record<string, unknown>): boolean {
  return isOrderInSpamQueue(row);
}

export function countActiveSpamRows(rows: readonly Record<string, unknown>[]): number {
  let count = 0;
  for (const row of rows) {
    if (isOrderInSpamQueue(row)) count += 1;
  }
  return count;
}

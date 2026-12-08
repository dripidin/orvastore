/**
 * Active spam-queue count.
 * Matches `extractRowIsSpam`: an explicit `is_spam` flag wins, otherwise a
 * BLOCK/SPAM risk decision or metadata risk flag. Archived-spam is not a
 * separate queue — the archive UI was removed, so every flagged row that
 * belongs on the spam page is counted.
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

export function isActiveSpamRow(row: Record<string, unknown>): boolean {
  if (row.is_spam === true || row.is_spam === 1 || row.isSpam === true) return true;
  if (row.is_spam === false || row.is_spam === 0 || row.isSpam === false) return false;
  const meta = asRecord(row.metadata);
  const metaRisk = asRecord(meta.risk);
  if (metaRisk.isSpam === true) return true;
  const dec = String(row.risk_decision ?? row.riskDecision ?? "")
    .trim()
    .toUpperCase();
  return dec === "SPAM" || dec === "BLOCK";
}

export function countActiveSpamRows(rows: readonly Record<string, unknown>[]): number {
  let count = 0;
  for (const row of rows) {
    if (isActiveSpamRow(row)) count += 1;
  }
  return count;
}

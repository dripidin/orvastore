export interface ChatOrderMentionSummary {
  id: string;
  orderNumber: string;
  customerName: string;
  phone: string;
  phoneRevealed: boolean;
  wilaya: string;
  commune: string;
  deliveryType: string;
  productName: string;
  quantity: number;
  totalPayable: number;
  status: string;
  trackingCode: string | null;
  courierName: string | null;
  carrierStatusAr: string | null;
  createdAt: string;
}

/**
 * Matches order-number mentions such as `@ORVA-10951` or `@PACK1-172335`.
 * Requires at least one hyphen after a 2-12 letter prefix and whitespace/start/punctuation before `@`
 * so email addresses (`user@mail-host.com`) and staff handles (`@sara_conf`) are never matched.
 */
export const ORDER_MENTION_PATTERN = /(^|[\s([{'",،؛:])@([A-Za-z][A-Za-z0-9]{1,11}-[A-Za-z0-9-]{2,24})\b/g;

export type OrderMentionSegment = { type: "text"; value: string } | { type: "mention"; raw: string; code: string };

export function extractOrderMentionCodes(text: string): string[] {
  if (!text || typeof text !== "string") return [];
  const seen = new Set<string>();
  const re = new RegExp(ORDER_MENTION_PATTERN.source, "g");
  for (const match of text.matchAll(re)) {
    const code = (match[2] ?? "").toUpperCase();
    if (code) seen.add(code);
  }
  return Array.from(seen);
}

export function parseMessageWithOrderMentions(text: string): OrderMentionSegment[] {
  if (!text) return [{ type: "text", value: "" }];
  const segments: OrderMentionSegment[] = [];
  const re = new RegExp(ORDER_MENTION_PATTERN.source, "g");
  let cursor = 0;

  for (const match of text.matchAll(re)) {
    const matchIndex = match.index ?? 0;
    const prefix = match[1] ?? "";
    const code = (match[2] ?? "").toUpperCase();
    const tokenStart = matchIndex + prefix.length;
    const rawToken = `@${match[2] ?? ""}`;

    if (tokenStart > cursor) {
      segments.push({ type: "text", value: text.slice(cursor, tokenStart) });
    }
    segments.push({ type: "mention", raw: rawToken, code });
    cursor = tokenStart + rawToken.length;
  }

  if (cursor < text.length) {
    segments.push({ type: "text", value: text.slice(cursor) });
  }
  if (segments.length === 0) {
    segments.push({ type: "text", value: text });
  }
  return segments;
}

export function findActiveMentionQuery(
  text: string,
  caretIndex: number,
): { query: string; startIndex: number; endIndex: number } | null {
  if (typeof text !== "string") return null;
  const clampedCaret = Math.max(0, Math.min(caretIndex, text.length));
  const beforeCaret = text.slice(0, clampedCaret);

  for (let i = beforeCaret.length - 1; i >= 0; i -= 1) {
    const ch = beforeCaret[i];
    if (ch === "@") {
      const prev = i === 0 ? "" : beforeCaret[i - 1];
      if (i > 0 && !/[\s([{'",،؛:]/.test(prev)) {
        return null;
      }
      const query = beforeCaret.slice(i + 1);
      if (/[\s@]/.test(query)) return null;
      return { query, startIndex: i, endIndex: clampedCaret };
    }
    if (/\s/.test(ch)) {
      return null;
    }
  }
  return null;
}

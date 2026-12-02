import { describe, it, expect } from '../framework/test-suite';
import {
  buildMetaCapiPurchaseEvent,
  convertDzdToUsd,
  hashSha256,
  normalizePhoneForMetaE164
} from '../framework/domain-engine';

describe('Feature 16: Meta Pixel & CAPI Deduplication', { tier: 'tier1', featureId: 'F16' }, () => {
  it('F16-T01: SHA-256 phone hashing normalizes to E.164 213 format and produces 64-char hex', () => {
    const e164 = normalizePhoneForMetaE164('0550123456');
    expect(e164).toBe('213550123456');
    const hash = hashSha256(e164);
    expect(hash).toHaveLength(64);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('F16-T02: Deterministic purchase:<orderNumber> eventId links server CAPI Purchase events', () => {
    const eventId = 'purchase:ORV-261107-555';
    const event = buildMetaCapiPurchaseEvent({
      eventId,
      orderNumber: 'ORV-261107-555',
      customerName: 'Nabil Saidi',
      customerPhone: '0550123456',
      productName: 'باك كومبريسار و المفاتيح 4 في 1',
      subtotal: 4950,
      totalPayable: 5450,
      url: 'https://orva-store.com/pack1/'
    });
    expect(event.eventId).toBe(eventId);
    expect(event.eventName).toBe('Purchase');
  });

  it('F16-T03: Server CAPI event includes E.164 213 phone and split fn/ln hashed with SHA-256', () => {
    const event = buildMetaCapiPurchaseEvent({
      eventId: 'purchase:ORV-100',
      orderNumber: 'ORV-100',
      customerName: 'Samir Benali',
      customerPhone: '0661234567',
      productName: 'Pack 1',
      subtotal: 4950,
      totalPayable: 5450,
      url: 'https://orva-store.com'
    });
    expect(event.userData.phone).toBe(hashSha256('213661234567'));
    expect(event.userData.fn).toBe(hashSha256('samir'));
    expect(event.userData.ln).toBe(hashSha256('benali'));
  });

  it('F16-T04: Currency in customData is strictly formatted as USD using net subtotal', () => {
    const event = buildMetaCapiPurchaseEvent({
      eventId: 'purchase:ORV-200',
      orderNumber: 'ORV-200',
      customerName: 'Ali',
      customerPhone: '0770123456',
      productName: 'Pack 2',
      subtotal: 13390,
      totalPayable: 13890,
      exchangeRateDzd: 245,
      url: 'https://orva-store.com'
    });
    expect(event.customData?.currency).toBe('USD');
    expect(event.customData?.value).toBe(convertDzdToUsd(13390, 245));
  });

  it('F16-T05: Case and whitespace normalization guarantees consistent hash values', () => {
    const hash1 = hashSha256('  Ahmed Ben  ');
    const hash2 = hashSha256('ahmed ben');
    expect(hash1).toBe(hash2);
  });
});

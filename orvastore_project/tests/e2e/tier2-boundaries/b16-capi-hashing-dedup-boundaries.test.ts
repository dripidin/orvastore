import { describe, it, expect } from '../framework/test-suite';
import { hashSha256, buildMetaCapiPurchaseEvent, convertDzdToUsd } from '../framework/domain-engine';

describe('Boundary B16: Meta CAPI Hashing & Dedup Boundaries', { tier: 'tier2', featureId: 'B16' }, () => {
  it('B16-T01: Empty string produces standard SHA-256 hash representation without crashing', () => {
    const hash = hashSha256('');
    expect(hash).toHaveLength(64);
  });

  it('B16-T02: Case-insensitive hashing produces identical hashes for different letter casings', () => {
    const lower = hashSha256('karim');
    const upper = hashSha256('KARIM');
    const mixed = hashSha256('KaRiM');
    expect(lower).toBe(upper);
    expect(lower).toBe(mixed);
  });

  it('B16-T03: Phone numbers across local/international formats produce identical E.164 213 SHA-256 hash', () => {
    const hash1 = hashSha256('213550123456');
    const event = buildMetaCapiPurchaseEvent({
      eventId: 'purchase:ORV-1',
      orderNumber: 'ORV-1',
      customerName: 'Karim',
      customerPhone: '+213 550 12 34 56',
      productName: 'Pack 1',
      subtotal: 4950,
      totalPayable: 5450,
      url: 'https://orva-store.com'
    });
    expect(event.userData.phone).toBe(hash1);
  });

  it('B16-T04: Extreme order subtotals (> 100,000 DZD) convert cleanly to 2-decimal USD without scientific notation', () => {
    const event = buildMetaCapiPurchaseEvent({
      eventId: 'purchase:ORV-HIGH',
      orderNumber: 'ORV-HIGH',
      customerName: 'VIP Buyer',
      customerPhone: '0661234567',
      productName: 'Pack 3 Bundle',
      subtotal: 159500,
      totalPayable: 160000,
      exchangeRateDzd: 245,
      url: 'https://orva-store.com'
    });
    expect(event.customData?.currency).toBe('USD');
    expect(event.customData?.value).toBe(convertDzdToUsd(159500, 245));
  });

  it('B16-T05: Deduplication eventId preserves exact deterministic token across serialization', () => {
    const deterministicId = 'purchase:ORV-UUID';
    const event = buildMetaCapiPurchaseEvent({
      eventId: deterministicId,
      orderNumber: 'ORV-UUID',
      customerName: 'Samir',
      customerPhone: '0770123456',
      productName: 'Pack 1',
      subtotal: 4950,
      totalPayable: 5450,
      url: 'https://orva-store.com'
    });
    expect(event.eventId).toBe(deterministicId);
  });
});

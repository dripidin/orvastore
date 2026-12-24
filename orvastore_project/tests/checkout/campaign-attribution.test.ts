import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  ATTRIBUTION_STORAGE_KEY,
  buildFbcFromFbclid,
  captureAttributionFromUrl,
  parseAttributionFromUrl,
  readFbcFromCookie,
  readFbpFromCookie,
  refreshAttributionFromCookies,
  resolveAttributionSource,
  resolveCheckoutMetaIdentifiers,
  writeFirstPartyFbcCookieIfNeeded,
} from '../../src/lib/analytics/attribution-tracker';
import { computeCampaignProfitability } from '../../src/lib/analytics/campaign-profitability';
import { normalizeOrvaOrder } from '../../src/lib/orva-api';
import { submitCodOrderAction } from '../../src/app/actions/checkout';
import {
  __testResetDatabaseInstance,
  __testSetDatabaseClient,
} from '../../src/lib/db';

async function runTests() {
  let passed = 0;
  function verify(cond: boolean, label: string) {
    assert.ok(cond, label);
    passed += 1;
    console.log(`  [PASS] ${passed.toString().padStart(2, '0')}: ${label}`);
  }

  console.log('── 1. URL & Cookie Attribution Parsing ──');
  const metaParsed = parseAttributionFromUrl(
    '?utm_source=facebook&utm_medium=paid&utm_campaign=ramadan_pack1&fb_campaign_id=12029988&fb_adset_id=12027766&fb_ad_id=12025544&fbclid=IwAR_test_click_123'
  );
  verify(Boolean(metaParsed), 'Parses Meta Ads attribution URL');
  verify(metaParsed?.fbCampaignId === '12029988', 'Captures fb_campaign_id');
  verify(metaParsed?.fbAdsetId === '12027766', 'Captures fb_adset_id');
  verify(metaParsed?.fbAdId === '12025544', 'Captures fb_ad_id');
  verify(metaParsed?.fbclid === 'IwAR_test_click_123', 'Captures fbclid');
  verify(metaParsed?.utmCampaign === 'ramadan_pack1', 'Captures utm_campaign');
  verify(metaParsed?.attributionSource === 'facebook_ads', 'Infers attribution_source=facebook_ads');

  const unreplacedTemplate = parseAttributionFromUrl(
    '?utm_source=facebook&fb_campaign_id={{campaign.id}}&fbclid=click_from_cookie'
  );
  verify(unreplacedTemplate?.fbCampaignId === undefined, 'Ignores unreplaced Meta {{campaign.id}} macro');

  const fbcCookieParsed = parseAttributionFromUrl('?utm_source=tiktok&utm_campaign=tt_launch', {
    cookieString: '_fbp=fb.1.1700000000000.200; _fbc=fb.1.1700000000000.IwAR_cookie_val',
  });
  verify(fbcCookieParsed?.fbclid === 'IwAR_cookie_val', 'Extracts fbclid from valid 13-digit ms _fbc cookie');
  verify(fbcCookieParsed?.fbc === 'fb.1.1700000000000.IwAR_cookie_val', 'Preserves valid _fbc cookie verbatim');
  verify(fbcCookieParsed?.attributionSource === 'tiktok_ads', 'Infers attribution_source=tiktok_ads');

  // Strict Meta fbc format validation rejects 10-digit seconds, bad subdomain index, spaces, and placeholders
  verify(readFbcFromCookie('_fbc=fb.1.1700000000.IwAR_seconds') === undefined, 'Rejects 10-digit seconds _fbc cookie');
  verify(readFbcFromCookie('_fbc=fb.9.1700000000000.IwAR_sub9') === undefined, 'Rejects out-of-range subdomain index _fbc');
  verify(readFbcFromCookie('_fbc=fb.1.1700000000000.IwAR bad space') === undefined, 'Rejects _fbc with whitespace');
  verify(readFbcFromCookie('_fbc=fb.1.1700000000000.{{ad.id}}') === undefined, 'Rejects _fbc containing template macro');
  verify(buildFbcFromFbclid('fb.1.1700000000.IwAR_seconds', 1733170000000) === undefined, 'Never fabricates new timestamp for invalid fb.* value');

  verify(
    resolveAttributionSource({ referrer: 'https://l.instagram.com/' }) === 'instagram_organic',
    'Infers instagram_organic from referrer'
  );
  verify(
    buildFbcFromFbclid('IwAR123', 1700000000000) === 'fb.1.1700000000000.IwAR123',
    'Formats Meta CAPI fbc from raw fbclid'
  );

  // Browser cookie precedence, pixel init delay sync, and mismatch guard with mocked window/document
  const origWin = (globalThis as Record<string, unknown>).window;
  const origDoc = (globalThis as Record<string, unknown>).document;
  try {
    const lsMap = new Map<string, string>();
    const cookieJar = new Map<string, string>();
    const docProxy = {
      referrer: '',
      get cookie() {
        return Array.from(cookieJar.entries())
          .map(([k, v]) => `${k}=${v}`)
          .join('; ');
      },
      set cookie(rawHeader: string) {
        const pair = rawHeader.split(';')[0] ?? '';
        const eqIdx = pair.indexOf('=');
        if (eqIdx > 0) {
          cookieJar.set(pair.slice(0, eqIdx).trim(), pair.slice(eqIdx + 1).trim());
        }
      },
    };
    (globalThis as Record<string, unknown>).document = docProxy;
    (globalThis as Record<string, unknown>).window = {
      location: { pathname: '/pack1/', origin: 'https://orva-store.com', protocol: 'https:', search: '' },
      localStorage: {
        getItem: (k: string) => lsMap.get(k) ?? null,
        setItem: (k: string, v: string) => lsMap.set(k, v),
        removeItem: (k: string) => lsMap.delete(k),
      },
    };

    // Synthesized pre-pixel localStorage value must be overridden when real _fbc cookie arrives after Pixel init
    lsMap.set(
      ATTRIBUTION_STORAGE_KEY,
      JSON.stringify({
        fbclid: 'IwAR_Click_Real_01',
        fbc: 'fb.1.1733170000111.IwAR_Click_Real_01',
        attributionSource: 'facebook_ads',
        capturedAt: new Date().toISOString(),
        expiresAt: Date.now() + 60_000,
      }),
    );
    cookieJar.set('_fbc', encodeURIComponent('fb.1.1733170005999.IwAR_Click_Real_01'));
    cookieJar.set('_fbp', encodeURIComponent('fb.1.1733170005000.9988776655'));

    const syncedAfterPixel = refreshAttributionFromCookies();
    verify(
      syncedAfterPixel?.fbc === 'fb.1.1733170005999.IwAR_Click_Real_01',
      'Real _fbc cookie overrides pre-pixel synthesized localStorage timestamp after Pixel init'
    );
    verify(
      syncedAfterPixel?.fbp === 'fb.1.1733170005000.9988776655',
      'Delayed _fbp cookie syncs cleanly into localStorage after Pixel init'
    );

    // Mismatching localStorage click ID must not contradict real _fbc cookie at checkout submit
    lsMap.set(
      ATTRIBUTION_STORAGE_KEY,
      JSON.stringify({
        fbclid: 'IwAR_Stale_Different_Click',
        fbc: 'fb.1.1733170000111.IwAR_Stale_Different_Click',
        attributionSource: 'facebook_ads',
        capturedAt: new Date().toISOString(),
        expiresAt: Date.now() + 60_000,
      }),
    );
    const resolvedCheckout = resolveCheckoutMetaIdentifiers();
    verify(
      resolvedCheckout.fbc === 'fb.1.1733170005999.IwAR_Click_Real_01' &&
        resolvedCheckout.fbclid === 'IwAR_Click_Real_01',
      'Checkout resolution aligns fbclid with real _fbc cookie so they never contradict'
    );

    // Must never overwrite an already valid _fbc cookie belonging to the same fbclid
    const didOverwrite = writeFirstPartyFbcCookieIfNeeded('fb.1.1733170099999.IwAR_Click_Real_01');
    verify(didOverwrite === false, 'Never overwrites existing valid _fbc cookie for the same fbclid');

    // No fbclid + no _fbc cookie -> fbc remains omitted (never invented)
    cookieJar.delete('_fbc');
    lsMap.clear();
    const directAttr = captureAttributionFromUrl('?utm_source=facebook&utm_medium=paid', '/pack1/');
    verify(directAttr?.fbc === undefined && directAttr?.fbclid === undefined, 'Omits fbc when no fbclid or _fbc exists');
  } finally {
    if (origWin === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWin;
    if (origDoc === undefined) delete (globalThis as Record<string, unknown>).document;
    else (globalThis as Record<string, unknown>).document = origDoc;
  }

  // Regression: >320-char mixed-case & dotted fbclid values are preserved verbatim (never truncated/lowercased)
  const longFbclid = `IwZXh0bgNhZW0CMTAAAR.${'AbCdEfGhIjKlMnOpQrStUvWxYz_0123456789-'.repeat(8)}End`;
  const longParsed = parseAttributionFromUrl(`?fbclid=${encodeURIComponent(longFbclid)}&utm_source=facebook`, {
    nowMs: 1733170000123,
  });
  verify(longParsed?.fbclid === longFbclid, 'Preserves full >320-char mixed-case fbclid from URL without truncation');
  verify(longParsed?.fbc === `fb.1.1733170000123.${longFbclid}`, 'Formats full fbc with landing timestamp & exact fbclid');

  const dottedCookieParsed = parseAttributionFromUrl('?utm_source=facebook', {
    cookieString: `_fbc=fb.1.1733170000000.${longFbclid}`,
  });
  verify(dottedCookieParsed?.fbclid === longFbclid, 'Extracts full dotted >320-char fbclid from _fbc cookie verbatim');
  verify(dottedCookieParsed?.fbc === `fb.1.1733170000000.${longFbclid}`, 'Preserves full _fbc cookie verbatim');

  console.log('\n── 2. Checkout Persistence & Pre-Migration Metadata Fallback ──');
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE orders (
      id TEXT PRIMARY KEY,
      order_id TEXT UNIQUE,
      idempotency_key TEXT UNIQUE,
      payload_hash TEXT,
      fb_campaign_id TEXT,
      fb_adset_id TEXT,
      fb_ad_id TEXT,
      fbclid TEXT,
      fbp TEXT,
      utm_campaign TEXT,
      attribution_source TEXT,
      redex_tracking_id TEXT,
      metadata TEXT,
      created_at TEXT
    );
  `);

  let sawAttributionColumnsOnFirstAttempt = false;
  let simulateMissingColumns = true;
  let simulateMissingFbcOnly = false;
  let simulateLegacyMissingIdempotency = false;

  __testSetDatabaseClient({
    from(table: string) {
      if (table === 'products') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { base_price: 4950, status: 'PUBLISHED', metadata: null },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table !== 'orders') {
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
        };
      }
      return {
        select() {
          return {
            eq(_col: string, val: string) {
              return {
                async maybeSingle() {
                  const row = db
                    .prepare('SELECT id, order_id, payload_hash, created_at FROM orders WHERE idempotency_key = ?')
                    .get(val) as any;
                  return { data: row || null, error: null };
                },
              };
            },
          };
        },
        insert(payload: Record<string, any>) {
          return {
            select() {
              return {
                async single() {
                  if (simulateLegacyMissingIdempotency && 'idempotency_key' in payload) {
                    return {
                      data: null,
                      error: {
                        code: 'PGRST204',
                        message: "Could not find the 'idempotency_key' column of 'orders' in the schema cache",
                      },
                    };
                  }
                  if (simulateMissingFbcOnly && 'fbc' in payload) {
                    return {
                      data: null,
                      error: {
                        code: 'ER_BAD_FIELD_ERROR',
                        message: "Unknown column 'fbc' in 'field list'",
                      },
                    };
                  }
                  if (simulateMissingColumns && 'fb_campaign_id' in payload) {
                    sawAttributionColumnsOnFirstAttempt = true;
                    return {
                      data: null,
                      error: {
                        code: 'PGRST204',
                        message: "Could not find the 'fb_campaign_id' column of 'orders' in the schema cache",
                      },
                    };
                  }
                  const id = crypto.randomUUID();
                  db.prepare(
                    `INSERT INTO orders (
                      id, order_id, idempotency_key, payload_hash,
                      fb_campaign_id, fb_adset_id, fb_ad_id, fbclid, fbp,
                      utm_campaign, attribution_source, redex_tracking_id,
                      metadata, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
                  ).run(
                    id,
                    payload.order_id,
                    payload.idempotency_key ?? null,
                    payload.payload_hash ?? null,
                    payload.fb_campaign_id ?? null,
                    payload.fb_adset_id ?? null,
                    payload.fb_ad_id ?? null,
                    payload.fbclid ?? null,
                    payload.fbp ?? null,
                    payload.utm_campaign ?? null,
                    payload.attribution_source ?? null,
                    payload.redex_tracking_id ?? null,
                    JSON.stringify(payload.metadata ?? {}),
                    new Date().toISOString()
                  );
                  return { data: { id, order_id: payload.order_id }, error: null };
                },
              };
            },
          };
        },
      };
    },
  });

  const origNodeEnv = process.env.NODE_ENV;
  (process.env as any).NODE_ENV = 'production';

  try {
    const res = await submitCodOrderAction({
      customerName: 'Amine Benali',
      customerPhone: '0551122334',
      wilayaCode: 16,
      wilayaName: 'Alger',
      communeName: 'Hydra',
      deliveryType: 'DOMICILE',
      deliveryAddress: 'Rue Didouche Mourad 12',
      packId: 'PACK1',
      productName: 'Pack 1 Pro',
      productPrice: 4950,
      shippingFee: 500,
      totalPayable: 5450,
      idempotencyKey: 'attr-test-key-1234567890',
      fbCampaignId: '12029988',
      fbAdsetId: '12027766',
      fbAdId: '12025544',
      fbclid: 'IwAR_test_click_123',
      utmCampaign: 'ramadan_pack1',
      attributionSource: 'facebook_ads',
    });

    verify(res.success === true, 'Checkout succeeds gracefully even before SQL migration is run');
    verify(sawAttributionColumnsOnFirstAttempt, 'Attempts dedicated attribution columns insert first');

    const storedRow = db.prepare('SELECT order_id, metadata FROM orders LIMIT 1').get() as any;
    const storedMeta = JSON.parse(storedRow.metadata);
    verify(
      storedMeta?.attribution?.fb_campaign_id === '12029988' &&
        storedMeta?.attribution?.fb_adset_id === '12027766' &&
        storedMeta?.attribution?.fb_ad_id === '12025544' &&
        storedMeta?.attribution?.fbclid === 'IwAR_test_click_123' &&
        storedMeta?.attribution?.utm_campaign === 'ramadan_pack1' &&
        storedMeta?.attribution?.attribution_source === 'facebook_ads',
      'Preserves all attribution fields in metadata.attribution when columns are missing'
    );

    // Post-migration path: dedicated SQL columns present
    simulateMissingColumns = false;
    const postMigRes = await submitCodOrderAction({
      customerName: 'Samira Khelifi',
      customerPhone: '0661122335',
      wilayaCode: 31,
      wilayaName: 'Oran',
      communeName: 'Oran',
      deliveryType: 'DOMICILE',
      deliveryAddress: 'Hai Es Salam',
      packId: 'PACK1',
      productName: 'Pack 1 Pro',
      productPrice: 4950,
      shippingFee: 500,
      totalPayable: 5450,
      idempotencyKey: 'attr-test-postmig-123456789',
      fbCampaignId: '998877',
      fbAdsetId: '665544',
      fbAdId: '332211',
      fbclid: 'IwAR_post_mig',
      utmCampaign: 'oran_promo',
      attributionSource: 'facebook_ads',
    });
    verify(postMigRes.success === true, 'Post-migration checkout with dedicated SQL columns succeeds');
    const postMigRow = db
      .prepare('SELECT fb_campaign_id, fb_adset_id, fb_ad_id, fbclid, utm_campaign, attribution_source FROM orders WHERE idempotency_key = ?')
      .get('attr-test-postmig-123456789') as any;
    verify(
      postMigRow?.fb_campaign_id === '998877' &&
        postMigRow?.fb_adset_id === '665544' &&
        postMigRow?.fb_ad_id === '332211' &&
        postMigRow?.fbclid === 'IwAR_post_mig' &&
        postMigRow?.utm_campaign === 'oran_promo' &&
        postMigRow?.attribution_source === 'facebook_ads',
      'Writes all 6 attribution fields directly into dedicated SQL columns'
    );

    // Pre-migration orders.fbc missing ONLY: keeps fbp column while preserving fbc in metadata.metaTelemetry
    simulateMissingFbcOnly = true;
    const fbcFallbackRes = await submitCodOrderAction({
      customerName: 'Nadia Fallback',
      customerPhone: '0552112233',
      wilayaCode: 16,
      wilayaName: 'Alger',
      communeName: 'Hydra',
      deliveryType: 'DOMICILE',
      deliveryAddress: 'Rue 5',
      packId: 'PACK1',
      productName: 'Pack 1 Pro',
      productPrice: 4950,
      shippingFee: 500,
      totalPayable: 5450,
      idempotencyKey: 'attr-test-missing-fbc-123456',
      fbclid: 'IwAR_missing_fbc_col',
      fbc: 'fb.1.1733170001111.IwAR_missing_fbc_col',
      fbp: 'fb.1.1733170001000.55667788',
      attributionSource: 'facebook_ads',
    });
    verify(fbcFallbackRes.success === true, 'Checkout succeeds cleanly when only orders.fbc column is missing');
    const missingFbcRow = db
      .prepare('SELECT fbp, fbclid, metadata FROM orders WHERE order_id = ?')
      .get(fbcFallbackRes.orderNumber!) as any;
    const missingFbcMeta = JSON.parse(missingFbcRow.metadata);
    verify(
      missingFbcRow?.fbp === 'fb.1.1733170001000.55667788' &&
        missingFbcRow?.fbclid === 'IwAR_missing_fbc_col' &&
        missingFbcMeta?.metaTelemetry?.fbc === 'fb.1.1733170001111.IwAR_missing_fbc_col',
      'Keeps fbp & fbclid in columns and mirrors fbc into metadata.metaTelemetry when orders.fbc column is absent'
    );
    simulateMissingFbcOnly = false;

    // Legacy idempotency_key missing fallback still preserves metadata.metaTelemetry
    simulateLegacyMissingIdempotency = true;
    const legacyIdempRes = await submitCodOrderAction({
      customerName: 'Kamel Legacy',
      customerPhone: '0772112233',
      wilayaCode: 16,
      wilayaName: 'Alger',
      communeName: 'Hydra',
      deliveryType: 'DOMICILE',
      deliveryAddress: 'Rue 7',
      packId: 'PACK1',
      productName: 'Pack 1 Pro',
      productPrice: 4950,
      shippingFee: 500,
      totalPayable: 5450,
      idempotencyKey: 'attr-test-legacy-idemp-123456',
      fbclid: 'IwAR_legacy_fallback',
      fbc: 'fb.1.1733170002222.IwAR_legacy_fallback',
      fbp: 'fb.1.1733170002000.99001122',
      attributionSource: 'facebook_ads',
    });
    verify(legacyIdempRes.success === true, 'Legacy fallback insert without idempotency_key succeeds');
    const legacyRow = db.prepare('SELECT metadata FROM orders WHERE order_id = ?').get(legacyIdempRes.orderNumber!) as any;
    const legacyMeta = JSON.parse(legacyRow.metadata);
    verify(
      legacyMeta?.metaTelemetry?.fbc === 'fb.1.1733170002222.IwAR_legacy_fallback' &&
        legacyMeta?.metaTelemetry?.fbp === 'fb.1.1733170002000.99001122',
      'Legacy pre-migration fallback insert preserves fbc and fbp inside metadata.metaTelemetry'
    );
    simulateLegacyMissingIdempotency = false;
  } finally {
    __testResetDatabaseInstance();
    (process.env as any).NODE_ENV = origNodeEnv;
  }

  console.log('\n── 3. Order Normalization & Campaign Profitability Calculation ──');
  const normFromMeta = normalizeOrvaOrder({
    order_id: 'PACK1-100001',
    status: 'delivered',
    priceNum: 4950,
    shippingFee: '500 د.ج',
    grandTotal: '5450 د.ج',
    redex_tracking_code: 'EC123456',
    metadata: {
      attribution: {
        fb_campaign_id: 'CMP-1',
        fb_adset_id: 'SET-1',
        fb_ad_id: 'AD-1',
        fbclid: 'FB-CLK-1',
        utm_campaign: 'promo_dz',
        attribution_source: 'facebook_ads',
      },
    },
  });
  verify(normFromMeta !== null, 'Normalizes order from metadata fallback');
  verify(normFromMeta?.fbCampaignId === 'CMP-1', 'Reads fbCampaignId from metadata fallback');
  verify(normFromMeta?.redexTrackingId === 'EC123456', 'Syncs redexTrackingId from redex_tracking_code');

  const orders = [
    normFromMeta!,
    normalizeOrvaOrder({
      order_id: 'PACK1-100002',
      status: 'delivered',
      priceNum: 4950,
      shippingFee: '500 د.ج',
      grandTotal: '5450 د.ج',
      redex_tracking_id: 'EC123457',
      fb_campaign_id: 'CMP-1',
      fb_adset_id: 'SET-2',
      fb_ad_id: 'AD-2',
      utm_campaign: 'promo_dz',
      attribution_source: 'facebook_ads',
    })!,
    normalizeOrvaOrder({
      order_id: 'PACK1-100003',
      status: 'returned',
      priceNum: 4950,
      shippingFee: '500 د.ج',
      grandTotal: '5450 د.ج',
      redex_tracking_id: 'EC123458',
      fb_campaign_id: 'CMP-1',
      utm_campaign: 'promo_dz',
      attribution_source: 'facebook_ads',
    })!,
  ];

  const profitRows = computeCampaignProfitability(
    orders,
    { 'fb:CMP-1': { adSpendDzd: 2500 } },
    { unitCogsDzd: 2000, returnShippingLossDzd: 450 }
  );

  verify(profitRows.length === 1, 'Groups orders accurately under fb:CMP-1');
  const row = profitRows[0];
  verify(row.totalOrders === 3 && row.redexMatchedOrders === 3, 'Counts 3 total and 3 Redex-matched orders');
  verify(row.deliveredOrders === 2 && row.returnedOrders === 1, 'Counts 2 delivered & 1 returned');
  verify(row.deliveryRatePct === 67, 'Computes 67% delivery rate');
  verify(row.deliveredProductRevenueDzd === 9900, 'Computes 9900 DZD delivered product revenue');
  // Net profit = 9900 - (2 * 2000) - (1 * 450) - 2500 = 9900 - 4000 - 450 - 2500 = 2950
  verify(row.netProfitDzd === 2950, 'Computes 2950 DZD net profit accurately');
  verify(row.roas === 3.96, 'Computes 3.96x ROAS accurately');

  console.log(`\n✅ All ${passed} attribution & profitability assertions passed!`);
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});

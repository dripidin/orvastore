import { trackMetaPurchase } from "../../src/lib/analytics/meta-pixel";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import {
  encryptMetaToken,
  META_CAPI_CUTOVER_ISO,
  onOrderCreatedMetaCapi,
  onOrderDeliveredMetaCapi,
} from "../../src/lib/integrations/meta/capi-service";
import {
  buildMetaDeliveredEventId,
  buildMetaOrderCustomData,
  buildMetaPurchaseEventId,
} from "../../src/lib/integrations/meta/custom-data";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

interface MockState {
  siteSettingsRow: Record<string, unknown>;
  orders: Record<string, Record<string, unknown>>;
  outboxRows: Array<Record<string, unknown>>;
  graphCalls: Array<{ url: string; body: Record<string, unknown> }>;
}

function createMockDb(state: MockState) {
  function builder(table: string) {
    let op: "select" | "insert" | "update" = "select";
    let payload: Record<string, unknown> | null = null;
    const eqFilters: Array<[string, unknown]> = [];
    const orPairs: Array<[string, string | number | null | undefined]> = [];

    const execute = async () => {
      if (table === "site_settings") {
        return { data: state.siteSettingsRow, error: null };
      }

      if (table === "orders") {
        for (const row of Object.values(state.orders)) {
          const matchedOr =
            orPairs.length > 0 && orPairs.some(([col, val]) => val != null && String(row[col] ?? "") === String(val));
          const matchedEq =
            eqFilters.length > 0 && eqFilters.every(([col, val]) => String(row[col] ?? "") === String(val));
          if (matchedOr || matchedEq) {
            return { data: row, error: null };
          }
        }
        return { data: null, error: null };
      }

      if (table === "meta_conversion_events") {
        if (op === "insert" && payload) {
          const dup = state.outboxRows.some(
            (r) => r.event_name === payload?.event_name && r.event_id === payload?.event_id,
          );
          if (dup) {
            return { data: null, error: { code: "23505", message: "duplicate key uq_meta_conversion_events_dedup" } };
          }
          const created = { id: crypto.randomUUID(), ...payload };
          state.outboxRows.push(created);
          return { data: created, error: null };
        }
        if (op === "update" && payload) {
          const idEq = eqFilters.find(([c]) => c === "id")?.[1];
          const found = state.outboxRows.find((r) => r.id === idEq);
          if (!found) return { data: null, error: null };
          Object.assign(found, payload);
          return { data: found, error: null };
        }
        return { data: state.outboxRows, error: null };
      }

      return { data: null, error: null };
    };

    const b: any = {
      select: () => b,
      insert: (data: Record<string, unknown>) => {
        op = "insert";
        payload = data;
        return b;
      },
      update: (data: Record<string, unknown>) => {
        op = "update";
        payload = data;
        return b;
      },
      eq: (col: string, val: unknown) => {
        eqFilters.push([col, val]);
        return b;
      },
      in: () => b,
      lt: () => b,
      lte: () => b,
      gte: () => b,
      orEquals: (pairs: Array<[string, string | number | null | undefined]>) => {
        orPairs.push(...pairs);
        return b;
      },
      or: (expr: string) => {
        for (const part of expr.split(",")) {
          const m = part.trim().match(/^([a-zA-Z0-9_]+)\.eq\.(.+)$/);
          if (m) orPairs.push([m[1], m[2]]);
        }
        return b;
      },
      limit: () => b,
      order: () => b,
      single: () => execute(),
      maybeSingle: () => execute(),
      // biome-ignore lint/suspicious/noThenProperty: test mock Supabase query builder
      then: (resolve: (v: unknown) => unknown, reject?: (r: unknown) => unknown) => execute().then(resolve, reject),
    };
    return b;
  }

  return { from: (table: string) => builder(table) } as any;
}

function makeMockFetch(state: MockState): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    state.graphCalls.push({ url: String(input), body });
    return new Response(JSON.stringify({ events_received: 1, fbtrace_id: "trace_custom_data_ok" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
}

async function runTests() {
  const prevWindow = (globalThis as any).window;
  const prevWarn = console.warn;
  const prevEnv = {
    META_TOKEN_ENCRYPTION_KEY: process.env.META_TOKEN_ENCRYPTION_KEY,
    META_PIXEL_ID: process.env.META_PIXEL_ID,
    NEXT_PUBLIC_META_PIXEL_ID: process.env.NEXT_PUBLIC_META_PIXEL_ID,
    META_CAPI_TOKEN: process.env.META_CAPI_TOKEN,
    META_USD_TO_DZD_RATE: process.env.META_USD_TO_DZD_RATE,
  };

  let passed = 0;
  function verify(cond: boolean, label: string) {
    assert.ok(cond, label);
    passed += 1;
    console.log(`  [PASS] ${String(passed).padStart(2, "0")}: ${label}`);
  }

  const warnings: string[] = [];
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(" "));
  };

  try {
    const testPixelId = "1865890014396791";
    const testKey = crypto.randomBytes(32).toString("hex");
    const testToken = "EAA_TEST_CUSTOM_DATA_TOKEN_1234567890";
    process.env.META_TOKEN_ENCRYPTION_KEY = testKey;
    process.env.META_PIXEL_ID = testPixelId;
    process.env.NEXT_PUBLIC_META_PIXEL_ID = testPixelId;
    process.env.META_CAPI_TOKEN = testToken;
    process.env.META_USD_TO_DZD_RATE = "999";

    const encryptedToken = encryptMetaToken(testToken);
    const state: MockState = {
      siteSettingsRow: {
        id: 1,
        meta_pixel_id: testPixelId,
        meta_capi_token_encrypted: encryptedToken,
        meta_usd_to_dzd_rate: 280,
        integrations: {
          meta: {
            pixel_id: testPixelId,
            enabled: true,
            capi_enabled: true,
            order_delivered_enabled: true,
            usd_to_dzd_rate: 280,
          },
        },
      },
      orders: {},
      outboxRows: [],
      graphCalls: [],
    };

    __testSetDatabaseClient(createMockDb(state));
    const mockFetch = makeMockFetch(state);

    const fbqCalls: unknown[][] = [];
    const sessionMap = new Map<string, string>();
    (globalThis as any).window = {
      location: { pathname: "/checkout/confirmation", hostname: "orva-store.com" },
      _metaPixelId: testPixelId,
      __orvaMetaUsdToDzdRate: 280,
      fbq: (...args: unknown[]) => fbqCalls.push(args),
      sessionStorage: {
        getItem: (k: string) => sessionMap.get(k) ?? null,
        setItem: (k: string, v: string) => sessionMap.set(k, v),
      },
    };

    const postCutoverIso = new Date(
      Math.max(Date.parse(META_CAPI_CUTOVER_ISO) + 120_000, Date.now() - 20 * 60 * 1000),
    ).toISOString();

    const validRes = buildMetaOrderCustomData({
      orderId: "ORD-SHARED-1",
      subtotalDzd: 20400,
      totalDzd: 20900,
      usdToDzdRate: 280,
      contentId: "PACK1",
      contentName: "Pack 1",
    });
    verify(
      validRes.ok === true &&
        validRes.basis === "subtotal" &&
        typeof validRes.customData.value === "number" &&
        validRes.customData.value === 72.86 &&
        validRes.customData.currency === "USD" &&
        validRes.customData.order_id === "ORD-SHARED-1" &&
        validRes.customData.payment_method === "COD",
      "Shared builder returns numeric 2-decimal USD value (20400/280=72.86), order_id, payment_method=COD",
    );

    const fallbackNull = buildMetaOrderCustomData({
      orderId: "ORD-FB-1",
      subtotalDzd: null,
      totalDzd: 20900,
      usdToDzdRate: 280,
    });
    const fallbackZero = buildMetaOrderCustomData({
      orderId: "ORD-FB-2",
      subtotalDzd: 0,
      totalDzd: 20900,
      usdToDzdRate: 280,
    });
    verify(
      fallbackNull.ok === true &&
        fallbackNull.basis === "total" &&
        fallbackNull.customData.value === 74.64 &&
        fallbackZero.ok === true &&
        fallbackZero.basis === "total" &&
        fallbackZero.customData.value === 74.64,
      "Missing/null or 0 subtotal falls back to total (20900/280=74.64 USD)",
    );

    const invalidCases: Array<[string, unknown, unknown, string]> = [
      ["both null", null, null, "no_usable_amount"],
      ["both 0", 0, 0, "no_usable_amount"],
      ["subtotal string", "20400", 20900, "amount_is_string"],
      ["total string fallback", null, "20900", "amount_is_string"],
      ["subtotal NaN", Number.NaN, 20900, "amount_not_finite"],
      ["total NaN fallback", 0, Number.NaN, "amount_not_finite"],
      ["subtotal Infinity", Number.POSITIVE_INFINITY, 20900, "amount_not_finite"],
      ["subtotal negative", -500, 20900, "amount_negative"],
      ["total negative fallback", null, -500, "amount_negative"],
      ["rounds to 0 USD", 0.5, 0.5, "usd_value_not_positive"],
    ];
    for (const [label, sub, tot, expectedReason] of invalidCases) {
      const r = buildMetaOrderCustomData({ orderId: "ORD-BAD", subtotalDzd: sub, totalDzd: tot, usdToDzdRate: 280 });
      assert.equal(r.ok, false, `Expected failure for ${label}`);
      assert.equal(r.reason, expectedReason, `Expected ${expectedReason} for ${label}`);
    }
    verify(true, "Shared builder rejects null/0, string, NaN, Infinity, negative, and <=0 USD rounded amounts");

    const serverValid = await onOrderCreatedMetaCapi(
      {
        orderNumber: "ORD-PARITY-1",
        subtotal: 20400,
        totalPayable: 20900,
        packId: "PACK1",
        productName: "Pack 1",
        createdAt: postCutoverIso,
        clientUserAgent: "Mozilla/5.0 TestAgent",
      },
      { fetchImpl: mockFetch },
    );
    trackMetaPurchase({
      orderNumber: "ORD-PARITY-1",
      contentId: "PACK1",
      contentName: "Pack 1",
      subtotalDzd: 20400,
      totalDzd: 20900,
    });
    const serverEv1 = ((state.graphCalls.at(-1)?.body?.data ?? []) as Array<Record<string, unknown>>)[0];
    const serverCd1 = (serverEv1?.custom_data ?? {}) as Record<string, unknown>;
    const browserCall1 = fbqCalls.at(-1) as unknown[];
    const browserCd1 = (browserCall1?.[3] ?? {}) as Record<string, unknown>;
    verify(
      serverValid.status === "SENT" &&
        serverEv1?.event_id === buildMetaPurchaseEventId("ORD-PARITY-1") &&
        (browserCall1?.[4] as Record<string, unknown>)?.eventID === buildMetaPurchaseEventId("ORD-PARITY-1") &&
        typeof serverCd1.value === "number" &&
        typeof browserCd1.value === "number" &&
        serverCd1.value === 72.86 &&
        browserCd1.value === serverCd1.value &&
        serverCd1.currency === "USD" &&
        browserCd1.currency === "USD" &&
        serverCd1.payment_method === "COD" &&
        browserCd1.payment_method === "COD" &&
        serverCd1.order_id === "ORD-PARITY-1" &&
        browserCd1.order_id === "ORD-PARITY-1",
      "Valid order produces identical numeric value (72.86), USD, COD, order_id, and event_id on browser and server",
    );

    const serverFallback = await onOrderCreatedMetaCapi(
      {
        orderNumber: "ORD-PARITY-FB",
        subtotal: null,
        totalPayable: 20900,
        packId: "PACK1",
        productName: "Pack 1",
        createdAt: postCutoverIso,
        clientUserAgent: "Mozilla/5.0 TestAgent",
      },
      { fetchImpl: mockFetch },
    );
    trackMetaPurchase({
      orderNumber: "ORD-PARITY-FB",
      contentId: "PACK1",
      contentName: "Pack 1",
      subtotalDzd: null,
      totalDzd: 20900,
    });
    const serverEv2 = ((state.graphCalls.at(-1)?.body?.data ?? []) as Array<Record<string, unknown>>)[0];
    const serverCd2 = (serverEv2?.custom_data ?? {}) as Record<string, unknown>;
    const browserCd2 = ((fbqCalls.at(-1) as unknown[])?.[3] ?? {}) as Record<string, unknown>;
    verify(
      serverFallback.status === "SENT" &&
        serverCd2.value === 74.64 &&
        browserCd2.value === 74.64 &&
        serverCd2.currency === "USD" &&
        browserCd2.currency === "USD" &&
        serverCd2.payment_method === "COD" &&
        browserCd2.payment_method === "COD",
      "Missing subtotal falls back to total (74.64 USD) identically on both browser and server",
    );

    state.orders["ORD-DELIV-FB"] = {
      id: crypto.randomUUID(),
      order_id: "ORD-DELIV-FB",
      status: "DELIVERED",
      payment_status: "UNPAID",
      created_at: postCutoverIso,
      subtotal: 0,
      total: 20900,
      pack_id: "PACK1",
      product_name: "Pack 1",
      client_user_agent: "Mozilla/5.0 TestAgent",
    };
    const delivFb = await onOrderDeliveredMetaCapi(
      { orderId: "ORD-DELIV-FB", statusSource: "courier_api", occurredAt: postCutoverIso },
      { fetchImpl: mockFetch },
    );
    const delivEv = ((state.graphCalls.at(-1)?.body?.data ?? []) as Array<Record<string, unknown>>)[0];
    const delivCd = (delivEv?.custom_data ?? {}) as Record<string, unknown>;
    verify(
      delivFb.status === "SENT" &&
        delivEv?.event_id === buildMetaDeliveredEventId("ORD-DELIV-FB") &&
        typeof delivCd.value === "number" &&
        delivCd.value === 74.64 &&
        delivCd.currency === "USD" &&
        delivCd.payment_method === "COD" &&
        delivCd.payment_status === "UNPAID" &&
        delivCd.order_id === "ORD-DELIV-FB",
      "OrderDelivered with subtotal=0 falls back to total (74.64 USD) via shared builder",
    );

    const graphBeforeBad = state.graphCalls.length;
    const fbqBeforeBad = fbqCalls.length;
    const outboxBeforeBad = state.outboxRows.length;
    const warningsBeforeBad = warnings.length;

    const badPayloads: Array<{ label: string; sub: unknown; tot: unknown }> = [
      { label: "missing", sub: null, tot: null },
      { label: "zero", sub: 0, tot: 0 },
      { label: "string", sub: "20400", tot: 20900 },
      { label: "nan", sub: Number.NaN, tot: 20900 },
      { label: "negative", sub: -1000, tot: 20900 },
    ];

    for (let i = 0; i < badPayloads.length; i += 1) {
      const { label, sub, tot } = badPayloads[i];
      const orderNum = `ORD-SKIP-${i}-${label}`;
      const res = await onOrderCreatedMetaCapi(
        {
          orderNumber: orderNum,
          subtotal: sub as number | null,
          totalPayable: tot as number | null,
          packId: "PACK1",
          createdAt: postCutoverIso,
        },
        { fetchImpl: mockFetch },
      );
      assert.equal(res.enqueued, false, `Server should not enqueue ${label}`);
      assert.equal(res.skipped, true, `Server should skip ${label}`);
      trackMetaPurchase({
        orderNumber: orderNum,
        contentId: "PACK1",
        contentName: "Pack 1",
        subtotalDzd: sub,
        totalDzd: tot,
      });

      state.orders[orderNum] = {
        id: crypto.randomUUID(),
        order_id: orderNum,
        status: "DELIVERED",
        created_at: postCutoverIso,
        subtotal: sub,
        total: tot,
        client_user_agent: "Mozilla/5.0 TestAgent",
      };
      const delivBad = await onOrderDeliveredMetaCapi(
        { orderId: orderNum, statusSource: "courier_api", occurredAt: postCutoverIso },
        { fetchImpl: mockFetch },
      );
      assert.equal(delivBad.enqueued, false, `OrderDelivered should not enqueue ${label}`);
      assert.equal(delivBad.skipped, true, `OrderDelivered should skip ${label}`);
    }

    verify(
      state.graphCalls.length === graphBeforeBad &&
        fbqCalls.length === fbqBeforeBad &&
        state.outboxRows.length === outboxBeforeBad &&
        warnings.length >= warningsBeforeBad + badPayloads.length * 3,
      "Missing/zero/string/NaN/negative amounts send ZERO events on browser, Purchase CAPI, and OrderDelivered CAPI with non-PII warnings",
    );

    const confirmSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/(storefront)/checkout/confirmation/page.tsx"),
      "utf8",
    );
    verify(
      confirmSrc.includes("parseStrictQueryAmount") &&
        confirmSrc.includes("subtotalDzd: strictMetaSubtotal") &&
        confirmSrc.includes("totalDzd: strictMetaTotal"),
      "confirmation/page.tsx passes strictly parsed query params (not hardcoded fallback) to trackMetaPurchase",
    );

    console.log(`\nPASS: ${passed}/${passed} Meta custom_data checks succeeded.`);
  } finally {
    console.warn = prevWarn;
    __testResetDatabaseInstance();
    (globalThis as any).window = prevWindow;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

runTests().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});

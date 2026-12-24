/**
 * Meta Conversions API `fbc` / `fbclid` Integrity Suite
 *
 * Covers:
 * 1. Exact mixed-case preservation (never lowercased or rewritten).
 * 2. Zero splicing/rewriting when fbclid conflicts with or extends _fbc cookie.
 * 3. Zero silent truncation when fbclid > 2000 chars.
 * 4. Literal placeholder rejection ("fbclid", "null", "undefined", "test", "{{fbclid}}", <7 chars, short lowercase).
 * 5. Official `capi-param-builder-nodejs` integration via `resolveServerMetaParams()`.
 * 6. Pre-send guard in `capi-service.ts` omitting bad `fbc` from outbound Graph API payloads while still sending Purchase.
 *
 * Run: npx tsx tests/integrations/meta-fbc-integrity.test.ts
 */

import {
  buildFbcFromFbclid,
  isValidFbclid,
  parseAttributionFromUrl,
  readFbcFromCookie,
} from "../../src/lib/analytics/attribution-tracker";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import { retryMetaOutboxEvent } from "../../src/lib/integrations/meta/capi-service";
import {
  buildMetaFbc,
  buildMetaUserData,
  isValidMetaFbc,
  isValidMetaFbclid,
  validateMetaFbcPayload,
} from "../../src/lib/integrations/meta/hashing";
import { resolveServerMetaParams } from "../../src/lib/integrations/meta/param-builder";
import assert from "node:assert/strict";
import crypto from "node:crypto";

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`  [PASS] ${String(passed).padStart(2, "0")}. ${name}`);
}

type Row = Record<string, any>;

function createOutboxMockDb(initialRows: Row[]) {
  const rows = initialRows.map((r) => ({ ...r }));

  function makeBuilder(tableName: string) {
    const filters: Array<(row: Row) => boolean> = [];
    let pendingUpdate: Row | null = null;

    const execute = () => {
      if (tableName !== "meta_conversion_events") {
        return { data: [], error: null };
      }
      const matched = rows.filter((r) => filters.every((fn) => fn(r)));
      if (pendingUpdate) {
        for (const r of matched) Object.assign(r, pendingUpdate);
        return { data: matched, error: null };
      }
      return { data: matched, error: null };
    };

    const builder: any = {
      select: () => builder,
      eq: (col: string, val: unknown) => {
        filters.push((r) => r[col] === val);
        return builder;
      },
      in: (col: string, vals: unknown[]) => {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      or: () => builder,
      update: (patch: Row) => {
        pendingUpdate = patch;
        return builder;
      },
      maybeSingle: async () => {
        const res = execute();
        return { data: res.data[0] ?? null, error: null };
      },
      single: async () => {
        const res = execute();
        return { data: res.data[0] ?? null, error: null };
      },
      then: (onfulfilled?: any, onrejected?: any) => Promise.resolve(execute()).then(onfulfilled, onrejected),
    };
    return builder;
  }

  return {
    rows,
    client: {
      from: (tableName: string) => makeBuilder(tableName),
    } as any,
  };
}

async function run() {
  console.log("── Meta fbc / fbclid Integrity & ParamBuilder Suite ──\n");

  const validMixedFbclid = "IwZXh0bgNhZW0CMTAAAR0CaseSensitive_AbCdEfGhIjKlMnOpQrStUvWxYz_0123456789=";
  const validFbc = `fb.1.1797963704000.${validMixedFbclid}`;

  await test("Preserves exact mixed-case fbclid and fbc verbatim without mutation", () => {
    const parsed = parseAttributionFromUrl(`?utm_source=facebook&fbclid=${encodeURIComponent(validMixedFbclid)}`, {
      nowMs: 1797963704000,
    });
    assert.equal(parsed?.fbclid, validMixedFbclid);
    assert.equal(parsed?.fbc, validFbc);

    const userData = buildMetaUserData({
      phone: "0552847193",
      fbc: validFbc,
      fbclid: validMixedFbclid,
    });
    assert.equal(userData.fbc, validFbc);
    assert.equal(validateMetaFbcPayload(validFbc).ok, true);
  });

  await test("Omits mismatched or longer fbclid instead of splicing or rewriting _fbc cookie", () => {
    const shortFbclid = "IwZXh0bgNhZW0CMTAAAR0ShortPrefix";
    const longerFbclid = `${shortFbclid}_ExtraSuffixFromElsewhere`;
    const shortCookieFbc = `fb.1.1797963704000.${shortFbclid}`;

    const userData = buildMetaUserData({
      phone: "0552847193",
      fbc: shortCookieFbc,
      fbclid: longerFbclid,
    });
    assert.equal(userData.fbc, undefined, "Must NOT splice longer fbclid onto existing _fbc cookie");
  });

  await test("Rejects over-length fbclid (>2000 chars) instead of silently truncating to 2000", () => {
    const tooLong = `IwAR_${"A".repeat(2005)}`;
    assert.equal(isValidMetaFbclid(tooLong), false);
    assert.equal(isValidFbclid(tooLong), false);
    assert.equal(buildMetaFbc(tooLong, 1797963704000), undefined);
    assert.equal(buildFbcFromFbclid(tooLong, 1797963704000), undefined);
    const parsed = parseAttributionFromUrl(`?utm_source=facebook&fbclid=${encodeURIComponent(tooLong)}`, {
      nowMs: 1797963704000,
    });
    assert.equal(parsed?.fbclid, undefined);
    assert.equal(parsed?.fbc, undefined);
    const resolved = resolveServerMetaParams({
      host: "orva-store.com",
      queryFbclid: tooLong,
    });
    assert.equal(resolved.fbc, undefined);
    assert.equal(resolved.fbclid, undefined);
  });

  await test("Rejects literal placeholders, short words, and macro templates everywhere", () => {
    const badValues = [
      "fbclid",
      "FBCLID",
      "null",
      "undefined",
      "none",
      "nan",
      "true",
      "false",
      "test",
      "example",
      "clickid",
      "abcde",
      "placeholder",
      "{{fbclid}}",
    ];
    for (const bad of badValues) {
      assert.equal(isValidMetaFbclid(bad), false, `hashing.isValidMetaFbclid should reject "${bad}"`);
      assert.equal(isValidFbclid(bad), false, `attribution.isValidFbclid should reject "${bad}"`);
      const badFbc = `fb.1.1797963704000.${bad}`;
      assert.equal(isValidMetaFbc(badFbc), false, `isValidMetaFbc should reject "${badFbc}"`);
      assert.equal(readFbcFromCookie(`_fbc=${badFbc}`), undefined, `readFbcFromCookie should reject "${badFbc}"`);
      const resolved = resolveServerMetaParams({
        host: "orva-store.com",
        cookies: { _fbc: badFbc },
        queryFbclid: bad,
      });
      assert.equal(resolved.fbc, undefined, `ParamBuilder wrapper should reject "${bad}"`);
    }

    const literalCheck = validateMetaFbcPayload("fb.1.1797963704000.fbclid");
    assert.equal(literalCheck.ok, false);
    if (!literalCheck.ok) {
      assert.equal(literalCheck.reason, "literal_placeholder");
    }

    const onlyBadFbclid = parseAttributionFromUrl("?fbclid=fbclid");
    assert.equal(onlyBadFbclid, null, "Invalid ?fbclid=fbclid alone must not create attribution");
  });

  await test("resolveServerMetaParams preserves real cookies verbatim and uses ParamBuilder when cookie is absent", () => {
    const validFbp = "fb.1.1797963704000.9988776655";
    const fromCookie = resolveServerMetaParams({
      host: "orva-store.com",
      cookies: { _fbc: validFbc, _fbp: validFbp },
      queryFbclid: validMixedFbclid,
    });
    assert.equal(fromCookie.fbc, validFbc);
    assert.equal(fromCookie.fbp, validFbp);
    assert.equal(fromCookie.fbclid, validMixedFbclid);

    const fromQuery = resolveServerMetaParams({
      host: "orva-store.com",
      queryFbclid: validMixedFbclid,
      clientIp: "105.100.20.11",
    });
    assert.equal(fromQuery.source, "param_builder");
    assert.ok(
      fromQuery.fbc && fromQuery.fbc.includes(validMixedFbclid),
      "Built fbc must preserve exact mixed-case fbclid",
    );
    assert.equal(validateMetaFbcPayload(fromQuery.fbc).ok, true);

    const badReferer = resolveServerMetaParams({
      host: "orva-store.com",
      refererUrl: "https://orva-store.com/p/pack1/?fbclid=fbclid",
    });
    assert.equal(badReferer.fbc, undefined);
  });

  await test("capi-service pre-send guard omits literal placeholder fbc while still dispatching Purchase", async () => {
    process.env.ORVA_DEMO_MODE = "false";
    process.env.NEXT_PUBLIC_ALLOW_DEMO_MODE = "false";
    process.env.META_PIXEL_ID = "1865890014396791";
    process.env.META_CAPI_TOKEN = "EAA_TEST_TOKEN_FOR_FBC_INTEGRITY_UNIT_TEST";

    const rowId = crypto.randomUUID();
    const recentSec = Math.floor(Date.now() / 1000) - 60;
    const mockDb = createOutboxMockDb([
      {
        id: rowId,
        event_name: "Purchase",
        event_id: "purchase:TEST-BAD-FBC-01",
        order_id: "TEST-BAD-FBC-01",
        pixel_id: "1865890014396791",
        action_source: "website",
        event_time: recentSec,
        event_source_url: "https://orva-store.com/p/pack1/",
        user_data: {
          country: ["e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
          fbc: "fb.1.1797963704000.fbclid",
          fbp: "fb.1.1797963704000.1234567890",
        },
        custom_data: { currency: "USD", value: 20 },
        status: "RETRY_SCHEDULED",
        attempt_count: 0,
        max_attempts: 5,
        next_attempt_at: new Date(Date.now() - 1000).toISOString(),
        lease_token: null,
        lease_expires_at: null,
      },
    ]);
    __testSetDatabaseClient(mockDb.client);

    const warnLogs: string[] = [];
    const origWarn = console.warn;
    let sentPayload: any = null;
    console.warn = (...args: unknown[]) => warnLogs.push(args.map((a) => String(a)).join(" "));

    try {
      const result = await retryMetaOutboxEvent(rowId, {
        immediateDispatch: true,
        fetchImpl: async (_url, init) => {
          sentPayload = JSON.parse(String(init?.body ?? "{}"));
          return new Response(JSON.stringify({ events_received: 1, fbtrace_id: "trace_ok" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        },
      });

      assert.equal(result.success, true);
      assert.equal(result.event?.status, "SENT");
      assert.equal(sentPayload?.data?.[0]?.event_name, "Purchase");
      assert.equal(
        sentPayload?.data?.[0]?.user_data?.fbc,
        undefined,
        "Invalid fbc must be omitted from outbound payload",
      );
      assert.equal(
        sentPayload?.data?.[0]?.user_data?.fbp,
        "fb.1.1797963704000.1234567890",
        "Valid fbp must remain intact",
      );
      assert.ok(
        warnLogs.some((l) => l.includes("[Meta CAPI fbc Omitted]") && l.includes("literal_placeholder")),
        "Expected [Meta CAPI fbc Omitted] warning with literal_placeholder reason",
      );
    } finally {
      console.warn = origWarn;
      __testResetDatabaseInstance();
    }
  });

  console.log(`\nALL ${passed} META FBC INTEGRITY TESTS PASSED.`);
}

run().catch((err) => {
  console.error("\n[FAILED]", err);
  process.exit(1);
});

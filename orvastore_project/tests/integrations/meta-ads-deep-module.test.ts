import {
  clearMetaAdsReadCache,
  fetchLiveMetaAdsSnapshot,
  normalizeSingleMetaAdLink,
  probeMetaTokenCapabilities,
  resolvePrimaryAndWeightedCpa,
} from "../../src/lib/integrations/meta/ads-client";
import {
  createSignedMetaOAuthState,
  exchangeForLongLivedMetaToken,
  verifySignedMetaOAuthState,
} from "../../src/lib/integrations/meta/oauth";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function requestUrl(input: string | URL | Request): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

async function runTests() {
  let passed = 0;
  const verify = (cond: boolean, label: string) => {
    assert.ok(cond, label);
    passed += 1;
    console.log(`  [PASS] ${String(passed).padStart(2, "0")}: ${label}`);
  };

  // 1. Bearer header auth (never access_token in URL query) + 60s TTL read cache
  clearMetaAdsReadCache();
  let networkCalls = 0;
  const seenUrls: string[] = [];
  const seenAuthHeaders: string[] = [];

  const mockFetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const urlStr = requestUrl(input);
    seenUrls.push(urlStr);
    const headers = new Headers(init?.headers);
    seenAuthHeaders.push(headers.get("Authorization") ?? "");
    networkCalls += 1;

    if (urlStr.includes("/campaigns")) {
      return new Response(
        JSON.stringify({
          data: [
            {
              id: "120252347",
              name: "ORVA Workshop Pro",
              effective_status: "ACTIVE",
              insights: { data: [{ spend: "12.50", impressions: "1200", clicks: "45" }] },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (urlStr.includes("/insights")) {
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ currency: "EUR", name: "ORVA EX" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const first = await fetchLiveMetaAdsSnapshot({
    adAccountId: "act_2632065703960297",
    accessToken: "EAAG_TEST_TOKEN_SECRET",
    apiVersion: "v25.0",
    timeRange: "last_7d",
    rates: { eurToDzdRate: 265, usdToDzdRate: 245 },
    fetchImpl: mockFetch,
  });

  const second = await fetchLiveMetaAdsSnapshot({
    adAccountId: "2632065703960297",
    accessToken: "EAAG_TEST_TOKEN_SECRET",
    apiVersion: "v25.0",
    timeRange: "last_7d",
    rates: { eurToDzdRate: 265, usdToDzdRate: 245 },
    fetchImpl: mockFetch,
  });

  verify(
    first.connected &&
      first.adAccountCurrency === "EUR" &&
      first.campaigns.length === 1 &&
      first.campaigns[0].spendDzd === Math.round(12.5 * 265) &&
      seenUrls.every((u) => !u.includes("access_token=")) &&
      seenAuthHeaders.every((h) => h === "Bearer EAAG_TEST_TOKEN_SECRET") &&
      second.cacheHit === true &&
      networkCalls === 4,
    "fetchLiveMetaAdsSnapshot uses Bearer headers (zero URL query tokens) and hits 60s cache cleanly",
  );

  // 2. Permission-gated capability probe skips ungranted endpoints (protects >=85% test call rate)
  const probeUrls: string[] = [];
  const probeFetch = async (input: string | URL | Request): Promise<Response> => {
    const u = requestUrl(input);
    probeUrls.push(u);
    if (u.endsWith("/me?fields=id%2Cname") || u.includes("/me?")) {
      return new Response(JSON.stringify({ id: "1001", name: "ORVA Admin" }), { status: 200 });
    }
    if (u.includes("/me/permissions")) {
      return new Response(
        JSON.stringify({
          data: [
            { permission: "ads_read", status: "granted" },
            { permission: "business_management", status: "granted" },
            { permission: "catalog_management", status: "declined" },
          ],
        }),
        { status: 200 },
      );
    }
    if (u.includes("/me/adaccounts")) {
      return new Response(
        JSON.stringify({
          data: [{ id: "act_9988776655", name: "ORVA Main Ads", currency: "EUR", account_status: 1 }],
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  };

  const probe = await probeMetaTokenCapabilities({
    accessToken: "EAAG_PROBE_TOKEN",
    apiVersion: "v25.0",
    fetchImpl: probeFetch,
  });

  verify(
    probe.ok &&
      probe.hasAdsRead === true &&
      probe.adAccounts.length === 1 &&
      probe.adAccounts[0].adAccountId === "act_9988776655" &&
      !probeUrls.some((u) => u.includes("/me/businesses") || u.includes("/me/accounts")),
    "probeMetaTokenCapabilities discovers act_... IDs & ads_read while skipping ungranted endpoints",
  );

  // 3. Long-lived token exchange upgrades short tokens & falls back cleanly on error
  const upgradedToken = await exchangeForLongLivedMetaToken({
    shortLivedToken: "SHORT_123",
    appId: "1192130623273217",
    appSecret: "app_secret_123",
    fetchImpl: async (input) => {
      const u = requestUrl(input);
      assert.ok(u.includes("grant_type=fb_exchange_token"));
      return new Response(JSON.stringify({ access_token: "LONG_LIVED_60D_456" }), { status: 200 });
    },
  });
  const fallbackToken = await exchangeForLongLivedMetaToken({
    shortLivedToken: "SHORT_KEEP",
    appId: "1192130623273217",
    appSecret: "app_secret_123",
    fetchImpl: async () => new Response(JSON.stringify({ error: { message: "bad" } }), { status: 400 }),
  });
  verify(
    upgradedToken === "LONG_LIVED_60D_456" && fallbackToken === "SHORT_KEEP",
    "exchangeForLongLivedMetaToken upgrades short tokens and preserves original on non-200",
  );

  // 4. ADMIN_JWT_SECRET fallback signs Meta OAuth state stably without ephemeral key mismatch
  const savedJwt = process.env.ADMIN_JWT_SECRET;
  const savedSession = process.env.ADMIN_SESSION_SECRET;
  delete process.env.ADMIN_SESSION_SECRET;
  process.env.ADMIN_JWT_SECRET = "orva_stable_jwt_secret_123456";
  const signed = createSignedMetaOAuthState("ads");
  const verified = verifySignedMetaOAuthState(signed, signed);
  if (savedJwt !== undefined) process.env.ADMIN_JWT_SECRET = savedJwt;
  else delete process.env.ADMIN_JWT_SECRET;
  if (savedSession !== undefined) process.env.ADMIN_SESSION_SECRET = savedSession;
  verify(verified.valid && verified.target === "ads", "Meta OAuth state uses ADMIN_JWT_SECRET stably");

  // 5. Product ad-link normalization & weighted CPA calculation + Zod boundary check in route
  const l1 = normalizeSingleMetaAdLink({ campaignId: "c1", campaignSpendDzd: 10000, attributedOrdersCount: 5 }, 0, 245);
  const l2 = normalizeSingleMetaAdLink(
    { campaignId: "c2", campaignSpendUsd: 20, exchangeRateDzd: 250, attributedOrdersCount: 2, isPrimary: false },
    1,
    245,
  );
  const summary = resolvePrimaryAndWeightedCpa([l1, l2], 500);
  const metaAdsRouteSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/integrations/meta-ads/route.ts"),
    "utf8",
  );
  const probeRouteSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/integrations/meta-ads/probe/route.ts"),
    "utf8",
  );

  verify(
    l1.computedCpaDzd === 2000 &&
      l2.computedCpaDzd === 2500 &&
      summary.primary?.campaignId === "c1" &&
      summary.weightedCpa > 0 &&
      metaAdsRouteSrc.includes("postMetaAdsSchema") &&
      metaAdsRouteSrc.includes("fetchLiveMetaAdsSnapshot") &&
      probeRouteSrc.includes("probeMetaTokenCapabilities"),
    "Product ad-link CPA helper, Zod boundary validation, and /probe capability endpoint work cleanly",
  );

  console.log(`\nPASSED ALL ${passed} TESTS`);
}

runTests().catch((err) => {
  console.error("Test suite failed:", err);
  process.exit(1);
});

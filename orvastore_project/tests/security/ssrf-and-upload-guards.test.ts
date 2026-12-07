/**
 * ORVA Store — Security Hardening Verification Suite (Task 3)
 * Verifies SSRF guards, courier token exfiltration prevention,
 * static page path-traversal protection, and pre-read upload limits.
 *
 * Run: npx tsx tests/security/ssrf-and-upload-guards.test.ts
 */

import { NextRequest } from "next/server";

import { POST as adminSettingsPOST } from "../../src/app/api/admin-settings/route";
import { POST as aiAgentFilesPOST } from "../../src/app/api/ai-agent/files/route";
import { PATCH as courierIdPATCH, POST as courierIdPOST } from "../../src/app/api/couriers/[courierId]/route";
import { POST as couriersPOST } from "../../src/app/api/couriers/route";
import { POST as deliveryPOST } from "../../src/app/api/delivery/route";
import { POST as mediaPOST } from "../../src/app/api/media/route";
import { POST as reconciliationPOST } from "../../src/app/api/reconciliation/route";
import { POST as storeProductsUploadPOST } from "../../src/app/api/store-products/upload/route";
import { generateSessionToken } from "../../src/lib/auth/admin-auth";
import { COURIER_DZ_PROVIDERS } from "../../src/lib/couriers/courier-catalog";
import { getCourierProviderManager } from "../../src/lib/couriers/courier-manager";
import { loadCourierConfig, upsertCourierConfig } from "../../src/lib/couriers/credentials-store";
import { EcoTrackClient } from "../../src/lib/couriers/ecotrack-client";
import { EcoTrackCourierProvider } from "../../src/lib/couriers/ecotrack-provider";
import { throttledCourierFetch } from "../../src/lib/couriers/ecotrack-rate-limiter";
import { MaystroCourierProvider } from "../../src/lib/couriers/maystro-provider";
import { NoestCourierProvider } from "../../src/lib/couriers/noest-provider";
import { YalidineCourierProvider } from "../../src/lib/couriers/yalidine-provider";
import { ZrExpressCourierProvider } from "../../src/lib/couriers/zrexpress-provider";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import { MAX_RECONCILIATION_FILE_BYTES } from "../../src/lib/reconciliation/excel-parser";
import { MockStorePagesRepository } from "../../src/lib/repository/mock-store-pages-repository";
import {
  __testSetDnsLookupOverride,
  assertSafeExternalHttpsUrl,
  isPrivateOrReservedIp,
  validateExternalHttpsUrlSyntax,
} from "../../src/lib/security/url-guard";
import { saveSettingsInternal, testCourierConnectionInternal } from "../../src/lib/settings/server";
import { createRestCompatMockDb } from "../db/rest-compat-mock";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

async function runTests() {
  console.log("── Security Hardening Task 3: SSRF, Token Exfiltration, Path Traversal & Upload Limits ──");
  let passed = 0;

  async function check(name: string, fn: () => void | Promise<void>) {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${String(passed).padStart(2, "0")}: ${name}`);
  }

  process.env.ADMIN_JWT_SECRET = process.env.ADMIN_JWT_SECRET || "test-admin-jwt-secret-min-32-chars-long!!";
  const adminToken = generateSessionToken("admin");
  const originalFetch = globalThis.fetch;
  const originalRedexToken = process.env.REDEX_API_TOKEN;
  const originalRedexUrl = process.env.REDEX_BASE_URL;
  const savedEnv = {
    YALIDINE_API_ID: process.env.YALIDINE_API_ID,
    YALIDINE_API_TOKEN: process.env.YALIDINE_API_TOKEN,
    ZR_EXPRESS_API_KEY: process.env.ZR_EXPRESS_API_KEY,
    ZR_EXPRESS_API_SECRET: process.env.ZR_EXPRESS_API_SECRET,
    MAYSTRO_API_TOKEN: process.env.MAYSTRO_API_TOKEN,
    NOEST_API_TOKEN: process.env.NOEST_API_TOKEN,
    NOEST_USER_GUID: process.env.NOEST_USER_GUID,
  };
  __testSetDatabaseClient(createRestCompatMockDb());

  try {
    // ── 1. URL Guard Syntax & IP Range Checks ─────────────────────────────────
    await check("isPrivateOrReservedIp blocks IPv4, IPv6, zone IDs, and IPv4-mapped IPv6 private addresses", () => {
      const blockedIps = [
        "0.0.0.0",
        "10.0.0.5",
        "100.64.0.1",
        "127.0.0.1",
        "169.254.169.254",
        "172.16.0.1",
        "172.31.255.254",
        "192.0.0.1",
        "192.168.1.1",
        "198.18.0.1",
        "224.0.0.1",
        "255.255.255.255",
        "::",
        "::1",
        "[::1]",
        "[fe80::1%eth0]",
        "fc00::1",
        "fd12:3456::1",
        "fe80::1",
        "ff02::1",
        "::ffff:127.0.0.1",
        "::ffff:a9fe:a9fe",
        "[::ffff:7f00:1]",
      ];
      for (const ip of blockedIps) {
        assert.equal(isPrivateOrReservedIp(ip), true, `Expected private/reserved IP to be blocked: ${ip}`);
      }

      const publicIps = ["104.21.10.10", "8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"];
      for (const ip of publicIps) {
        assert.equal(isPrivateOrReservedIp(ip), false, `Expected public IP to be allowed: ${ip}`);
      }
    });

    await check(
      "validateExternalHttpsUrlSyntax rejects insecure, credentialed, query/fragment, local, and private-IP URLs",
      () => {
        const badUrls = [
          "http://redex.ecotrack.dz",
          "https://169.254.169.254/latest/#",
          "https://user:pass@redex.ecotrack.dz",
          "https://redex.ecotrack.dz?foo=1",
          "https://redex.ecotrack.dz/#frag",
          "https://localhost:3000",
          "https://sub.localhost",
          "https://internal.local",
          "https://metadata.internal",
          "https://host.home.arpa",
          "https://127.0.0.1",
          "https://[::1]",
          "https://[::ffff:127.0.0.1]",
          "https://10.0.0.5",
          "https://192.168.1.1",
        ];
        for (const bad of badUrls) {
          assert.throws(() => validateExternalHttpsUrlSyntax(bad), Error, `Expected rejection for: ${bad}`);
        }

        assert.equal(validateExternalHttpsUrlSyntax("  https://redex.ecotrack.dz/  "), "https://redex.ecotrack.dz");
        assert.equal(validateExternalHttpsUrlSyntax("https://procolis.com/api/"), "https://procolis.com/api");
      },
    );

    await check(
      "assertSafeExternalHttpsUrl rejects DNS-rebinding private IP, non-IP records, and allows public IP",
      async () => {
        const privateResolver = (async () => [{ address: "169.254.169.254", family: 4 }]) as unknown as Parameters<
          typeof assertSafeExternalHttpsUrl
        >[1];
        await assert.rejects(() => assertSafeExternalHttpsUrl("https://redex.ecotrack.dz/", privateResolver), Error);

        const invalidIpResolver = (async () => [{ address: "not-an-ip", family: 4 }]) as unknown as Parameters<
          typeof assertSafeExternalHttpsUrl
        >[1];
        await assert.rejects(() => assertSafeExternalHttpsUrl("https://redex.ecotrack.dz/", invalidIpResolver), Error);

        const publicResolver = (async () => [{ address: "104.21.10.10", family: 4 }]) as unknown as Parameters<
          typeof assertSafeExternalHttpsUrl
        >[1];
        const normalized = await assertSafeExternalHttpsUrl("https://redex.ecotrack.dz/", publicResolver);
        assert.equal(normalized, "https://redex.ecotrack.dz");
      },
    );

    await check("throttledCourierFetch enforces DNS-rebinding guard even when globalThis.fetch is mocked", async () => {
      let fetchCalls = 0;
      globalThis.fetch = (async () => {
        fetchCalls += 1;
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }) as typeof fetch;

      __testSetDnsLookupOverride(async () => [{ address: "169.254.169.254", family: 4 }]);
      try {
        await assert.rejects(
          () =>
            throttledCourierFetch({
              courierId: "redex",
              url: "https://rebind.ecotrack.dz/api/v1/validate/token?api_token=secret",
              endpointLabel: "test",
              skipTelemetry: true,
            }),
          Error,
        );
        assert.equal(fetchCalls, 0, "globalThis.fetch must not be called when DNS resolves to private IP");
      } finally {
        __testSetDnsLookupOverride(null);
      }
    });

    // ── 2. Courier SSRF & Token Exfiltration Prevention ───────────────────────
    await check(
      "POST /api/couriers/[courierId] rejects private IP baseUrl with 400 and blocks token exfiltration to different host",
      async () => {
        process.env.REDEX_API_TOKEN = "SECRET_REDEX_TOKEN_SHOULD_NEVER_LEAK";
        process.env.REDEX_BASE_URL = "https://redex.ecotrack.dz";
        __testSetDatabaseClient(createRestCompatMockDb());

        let fetchCalls = 0;
        globalThis.fetch = (async () => {
          fetchCalls += 1;
          return new Response(JSON.stringify({ success: true }), { status: 200 });
        }) as typeof fetch;

        // Case A: Private IP baseUrl -> 400
        const reqPrivate = new NextRequest("http://localhost:3000/api/couriers/redex", {
          method: "POST",
          headers: {
            authorization: `Bearer ${adminToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ baseUrl: "https://169.254.169.254/latest" }),
        });
        const resPrivate = await courierIdPOST(reqPrivate, { params: Promise.resolve({ courierId: "redex" }) });
        assert.equal(resPrivate.status, 400);
        assert.equal(fetchCalls, 0, "Zero outbound fetch calls should occur for private IP");

        // Case B: Different host without fresh credentials -> 400 (stored token never leaves server!)
        const reqExfil = new NextRequest("http://localhost:3000/api/couriers/redex", {
          method: "POST",
          headers: {
            authorization: `Bearer ${adminToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ baseUrl: "https://evil-attacker.example" }),
        });
        const resExfil = await courierIdPOST(reqExfil, { params: Promise.resolve({ courierId: "redex" }) });
        assert.equal(resExfil.status, 400);
        assert.equal(fetchCalls, 0, "Stored Redex token must NEVER be sent to evil-attacker.example");
      },
    );

    await check(
      "POST /api/couriers, PATCH /api/couriers/[courierId], and saveSettingsInternal reject SSRF baseUrl with 400/error",
      async () => {
        const reqPost = new NextRequest("http://localhost:3000/api/couriers", {
          method: "POST",
          headers: {
            authorization: `Bearer ${adminToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            id: "evil_courier",
            name: "Evil",
            baseUrl: "http://127.0.0.1:8080",
          }),
        });
        const resPost = await couriersPOST(reqPost);
        assert.equal(resPost.status, 400);

        const reqPatch = new NextRequest("http://localhost:3000/api/couriers/redex", {
          method: "PATCH",
          headers: {
            authorization: `Bearer ${adminToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            baseUrl: "https://10.0.0.1",
          }),
        });
        const resPatch = await courierIdPATCH(reqPatch, { params: Promise.resolve({ courierId: "redex" }) });
        assert.equal(resPatch.status, 400);

        const settingsRes = await saveSettingsInternal({
          redex: { baseUrl: "https://169.254.169.254" },
        });
        assert.equal(settingsRes.success, false);
      },
    );

    await check(
      "Unknown courierId, two-step origin changes, admin-settings test SSRF/exfil, and EcoTrackCourierProvider env fallback are blocked",
      async () => {
        process.env.REDEX_API_TOKEN = "SECRET_REDEX_TOKEN_SHOULD_NEVER_LEAK";
        process.env.REDEX_BASE_URL = "https://redex.ecotrack.dz";
        __testSetDatabaseClient(createRestCompatMockDb());

        let fetchCalls = 0;
        let capturedAuthHeader = "";
        let capturedUrl = "";
        globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
          fetchCalls += 1;
          capturedUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
          const headers = new Headers(init?.headers);
          capturedAuthHeader = headers.get("Authorization") ?? "";
          return new Response(JSON.stringify({ success: true }), { status: 200 });
        }) as typeof fetch;

        // (a) Unknown courierId returns 404 without leaking env token
        const reqUnknown = new NextRequest("http://localhost:3000/api/couriers/unknown_id", {
          method: "POST",
          headers: {
            authorization: `Bearer ${adminToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ baseUrl: "https://evil-attacker.example", apiToken: "fresh" }),
        });
        const resUnknown = await courierIdPOST(reqUnknown, { params: Promise.resolve({ courierId: "unknown_id" }) });
        assert.equal(resUnknown.status, 404);
        assert.equal(fetchCalls, 0);

        // (b) EcoTrackCourierProvider.getClient does NOT fall back to REDEX_API_TOKEN when credentials specify baseUrl or token key
        const prov = new EcoTrackCourierProvider({ id: "redex" });
        const clientWithNewBase = (
          prov as unknown as { getClient: (creds?: Record<string, string>) => { getToken: () => string } }
        ).getClient({ baseUrl: "https://other.ecotrack.dz" });
        assert.equal(clientWithNewBase.getToken(), "");
        const clientWithEmptyToken = (
          prov as unknown as { getClient: (creds?: Record<string, string>) => { getToken: () => string } }
        ).getClient({ token: "" });
        assert.equal(clientWithEmptyToken.getToken(), "");

        // (c) Two-step PATCH baseUrl origin change without fresh credentials -> 400
        const resPatchOrigin = await courierIdPATCH(
          new NextRequest("http://localhost:3000/api/couriers/redex", {
            method: "PATCH",
            headers: {
              authorization: `Bearer ${adminToken}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({ baseUrl: "https://other-host.ecotrack.dz" }),
          }),
          { params: Promise.resolve({ courierId: "redex" }) },
        );
        assert.equal(resPatchOrigin.status, 400);

        // (d) Two-step saveSettingsInternal redex.baseUrl origin change without fresh apiToken -> false
        const saveOriginRes = await saveSettingsInternal({
          redex: { baseUrl: "https://other-host.ecotrack.dz" },
        });
        assert.equal(saveOriginRes.success, false);

        // (e) POST /api/admin-settings action=test redex private IP & origin change without fresh token -> 400
        const adminTestPrivate = await adminSettingsPOST(
          new NextRequest("http://localhost:3000/api/admin-settings", {
            method: "POST",
            headers: {
              authorization: `Bearer ${adminToken}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({ action: "test", integration: "redex", baseUrl: "https://169.254.169.254" }),
          }),
        );
        assert.equal(adminTestPrivate.status, 400);

        const adminTestExfil = await adminSettingsPOST(
          new NextRequest("http://localhost:3000/api/admin-settings", {
            method: "POST",
            headers: {
              authorization: `Bearer ${adminToken}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({ action: "test", integration: "redex", baseUrl: "https://evil-attacker.example" }),
          }),
        );
        assert.equal(adminTestExfil.status, 400);

        const adminTestCourierExfil = await adminSettingsPOST(
          new NextRequest("http://localhost:3000/api/admin-settings", {
            method: "POST",
            headers: {
              authorization: `Bearer ${adminToken}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              action: "test_courier",
              providerId: "redex",
              credentials: { baseUrl: "https://evil-attacker.example" },
            }),
          }),
        );
        assert.equal(adminTestCourierExfil.status, 400);
        assert.equal(fetchCalls, 0);
        assert.equal(capturedAuthHeader, "");
        assert.equal(capturedUrl, "");

        // (f) external_excel catalog entry uses empty baseUrl (no .local placeholder breaking UI saves)
        const excelCatalogItem = COURIER_DZ_PROVIDERS.find((p) => p.id === "external_excel");
        assert.equal(excelCatalogItem?.baseUrl, "");
      },
    );

    const createInMemoryCourierMockDb = () => {
      const baseDb = createRestCompatMockDb() as { from: (table: string) => unknown };
      const courierRows = new Map<string, Record<string, unknown>>();
      return {
        from(table: string) {
          if (table !== "courier_configurations") {
            return baseDb.from(table);
          }
          let mode: "select" | "upsert" | "update" | "delete" = "select";
          let rowMode: "many" | "single" | "maybeSingle" = "many";
          let payload: Record<string, unknown> | null = null;
          let eqFilter: [string, unknown] | null = null;
          const builder = {
            select: () => builder,
            upsert: (doc: Record<string, unknown>) => {
              mode = "upsert";
              payload = doc;
              return builder;
            },
            update: (doc: Record<string, unknown>) => {
              mode = "update";
              payload = doc;
              return builder;
            },
            delete: () => {
              mode = "delete";
              return builder;
            },
            eq: (col: string, val: unknown) => {
              eqFilter = [col, val];
              return builder;
            },
            neq: () => builder,
            order: () => builder,
            single: () => {
              rowMode = "single";
              return builder;
            },
            maybeSingle: () => {
              rowMode = "maybeSingle";
              return builder;
            },
            // biome-ignore lint/suspicious/noThenProperty: Implements PromiseLike<DbResponse> for chainable query awaits.
            then(
              onfulfilled?: ((value: { data: unknown; error: unknown }) => unknown) | null,
              onrejected?: ((reason: unknown) => unknown) | null,
            ) {
              let data: unknown = null;
              if (mode === "upsert" && payload) {
                const id = String(payload.id);
                const prev = courierRows.get(id) ?? {};
                const merged = { ...prev, ...payload };
                courierRows.set(id, merged);
                data = rowMode === "many" ? [merged] : merged;
              } else if (mode === "select") {
                const list = Array.from(courierRows.values()).filter((r) =>
                  eqFilter ? r[eqFilter[0]] === eqFilter[1] : true,
                );
                data = rowMode === "many" ? list : (list[0] ?? null);
              } else {
                data = rowMode === "many" ? [] : null;
              }
              return Promise.resolve({ data, error: null }).then(onfulfilled ?? undefined, onrejected ?? undefined);
            },
          };
          return builder;
        },
      };
    };

    await check(
      "Non-EcoTrack providers (yalidine, zrexpress, maystro, noest) block process.env & site_settings secret exfiltration",
      async () => {
        __testSetDnsLookupOverride(async () => [{ address: "104.21.10.10", family: 4 }]);
        try {
          process.env.YALIDINE_API_ID = "SECRET_YALIDINE_ENV_ID";
          process.env.YALIDINE_API_TOKEN = "SECRET_YALIDINE_ENV_TOKEN";
          process.env.ZR_EXPRESS_API_KEY = "SECRET_ZR_ENV_KEY";
          process.env.ZR_EXPRESS_API_SECRET = "SECRET_ZR_ENV_SECRET";
          process.env.MAYSTRO_API_TOKEN = "SECRET_MAYSTRO_ENV_TOKEN";
          process.env.NOEST_API_TOKEN = "SECRET_NOEST_ENV_TOKEN";
          process.env.NOEST_USER_GUID = "SECRET_NOEST_ENV_GUID";

          __testSetDatabaseClient(createInMemoryCourierMockDb() as never);
          await saveSettingsInternal({
            couriers: {
              yalidine: { apiId: "SITE_YAL_ID", apiToken: "SITE_YAL_TOKEN" },
              zrExpress: { apiKey: "SITE_ZR_KEY", apiSecret: "SITE_ZR_SECRET" },
            },
          });

          let fetchCalls = 0;
          const capturedRequests: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
          globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
            fetchCalls += 1;
            const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
            const hdrs: Record<string, string> = {};
            new Headers(init?.headers).forEach((v, k) => {
              hdrs[k.toLowerCase()] = v;
            });
            const body = typeof init?.body === "string" ? init.body : "";
            capturedRequests.push({ url, headers: hdrs, body });
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }) as typeof fetch;

          // (a) Direct providers with custom baseUrl or explicit credentials keys NEVER fall back to process.env
          const yalCustom = new YalidineCourierProvider({ baseUrl: "https://evil-attacker.example" });
          await yalCustom.testConnection();
          await new YalidineCourierProvider().testConnection({ baseUrl: "https://evil-attacker.example" });
          await new YalidineCourierProvider().testConnection({ apiId: "", apiToken: "" });

          const zrCustom = new ZrExpressCourierProvider({ baseUrl: "https://evil-attacker.example" });
          await zrCustom.testConnection();
          await new ZrExpressCourierProvider().testConnection({ baseUrl: "https://evil-attacker.example" });
          await new ZrExpressCourierProvider().testConnection({ apiKey: "", apiSecret: "" });

          const mayCustom = new MaystroCourierProvider({ baseUrl: "https://evil-attacker.example" });
          await mayCustom.testConnection();
          await new MaystroCourierProvider().testConnection({ baseUrl: "https://evil-attacker.example" });
          await new MaystroCourierProvider().testConnection({ token: "" });

          const noestCustom = new NoestCourierProvider({ baseUrl: "https://evil-attacker.example" });
          await noestCustom.testConnection();
          await new NoestCourierProvider().testConnection({ baseUrl: "https://evil-attacker.example" });
          await new NoestCourierProvider().testConnection({ apiToken: "", accountId: "" });

          assert.equal(
            fetchCalls,
            0,
            "Providers must never read process.env when baseUrl != official or creds keys exist",
          );

          // (b) POST /api/couriers rejects custom baseUrl without COMPLETE non-masked credentials (400)
          const incompleteOrMaskedPayloads = [
            { id: "yalidine", family: "yalidine", baseUrl: "https://evil-attacker.example" },
            { id: "yalidine", family: "yalidine", baseUrl: "https://evil-attacker.example", apiKey: "only-id" },
            {
              id: "yalidine",
              family: "yalidine",
              baseUrl: "https://evil-attacker.example",
              apiKey: "id",
              apiToken: "••••1234",
            },
            { id: "zrexpress", family: "procolis", baseUrl: "https://evil-attacker.example", apiKey: "only-key" },
            { id: "noest", family: "noest", baseUrl: "https://evil-attacker.example", apiToken: "only-tok" },
            { id: "maystro", family: "maystro", baseUrl: "https://evil-attacker.example" },
          ];
          for (const payload of incompleteOrMaskedPayloads) {
            const res = await couriersPOST(
              new NextRequest("http://localhost:3000/api/couriers", {
                method: "POST",
                headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" },
                body: JSON.stringify(payload),
              }),
            );
            assert.equal(res.status, 400, `Expected 400 for incomplete/masked create: ${JSON.stringify(payload)}`);
          }

          // (c) Create canonical configs, then verify POST /api/couriers/[id] blocks exfil & incomplete/masked creds
          await upsertCourierConfig({
            id: "yalidine",
            name: "Yalidine",
            family: "yalidine",
            baseUrl: "https://api.yalidine.app",
            apiKey: "stored-yal-id",
            apiToken: "stored-yal-tok",
            accountId: "stored-yal-acc",
            webhookSecret: "stored-yal-wh",
          });
          await upsertCourierConfig({
            id: "zrexpress",
            name: "ZR Express",
            family: "procolis",
            baseUrl: "https://procolis.com/api",
            apiKey: "stored-zr-key",
            apiSecret: "stored-zr-sec",
          });
          await upsertCourierConfig({
            id: "maystro",
            name: "Maystro",
            family: "maystro",
            baseUrl: "https://api.maystro-delivery.com",
            apiToken: "stored-may-tok",
          });
          await upsertCourierConfig({
            id: "noest",
            name: "NOEST",
            family: "noest",
            baseUrl: "https://app.noest-dz.com",
            apiToken: "stored-noest-tok",
            accountId: "stored-noest-guid",
          });

          for (const [cid, badBody] of [
            ["yalidine", { baseUrl: "https://evil-attacker.example" }],
            ["yalidine", { baseUrl: "https://evil-attacker.example", apiKey: "fresh-only" }],
            ["yalidine", { baseUrl: "https://evil-attacker.example", apiKey: "fresh-id", apiToken: "••••5678" }],
            ["zrexpress", { baseUrl: "https://evil-attacker.example", apiKey: "fresh-only" }],
            ["noest", { baseUrl: "https://evil-attacker.example", apiToken: "fresh-only" }],
            ["maystro", { baseUrl: "https://evil-attacker.example", apiToken: "••••5678" }],
          ] as const) {
            const res = await courierIdPOST(
              new NextRequest(`http://localhost:3000/api/couriers/${cid}`, {
                method: "POST",
                headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" },
                body: JSON.stringify(badBody),
              }),
              { params: Promise.resolve({ courierId: cid }) },
            );
            assert.equal(res.status, 400, `Expected 400 for POST /api/couriers/${cid}: ${JSON.stringify(badBody)}`);
          }
          assert.equal(fetchCalls, 0);

          // (d) PATCH originChanged clears accountId & webhookSecret unless freshly provided, and does not pollute singleton
          const patchYal = await courierIdPATCH(
            new NextRequest("http://localhost:3000/api/couriers/yalidine", {
              method: "PATCH",
              headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" },
              body: JSON.stringify({
                baseUrl: "https://custom-yalidine.example",
                apiKey: "new-yal-id",
                apiToken: "new-yal-tok",
              }),
            }),
            { params: Promise.resolve({ courierId: "yalidine" }) },
          );
          assert.equal(patchYal.status, 200);
          const reloadedYal = await loadCourierConfig("yalidine");
          assert.equal(reloadedYal?.accountId, "", "accountId must be cleared on originChanged");
          assert.equal(reloadedYal?.webhookSecret, "", "webhookSecret must be cleared on originChanged");

          // Resolve configured provider with custom DB URL; singleton must remain clean!
          const mgr = getCourierProviderManager();
          await mgr.resolveConfiguredProvider("yalidine");

          // Now testCourierConnectionInternal("yalidine") without baseUrl must hit canonical https://api.yalidine.app, NOT custom-yalidine.example!
          const yalTestDefault = await testCourierConnectionInternal("yalidine");
          assert.equal(yalTestDefault.success, true);
          assert.equal(capturedRequests.length, 1);
          assert.equal(new URL(capturedRequests[0].url).origin, "https://api.yalidine.app");
          assert.equal(capturedRequests[0].headers["x-api-id"], "SITE_YAL_ID");

          // (e) testCourierConnectionInternal with custom baseUrl must NEVER inject site_settings or process.env secrets
          const badInternal = await testCourierConnectionInternal("yalidine", {
            baseUrl: "https://evil-attacker.example",
            apiId: "only-id",
          });
          assert.equal(badInternal.statusCode, 400);

          capturedRequests.length = 0;
          await testCourierConnectionInternal("yalidine", {
            baseUrl: "https://evil-attacker.example",
            apiId: "fresh-attacker-id",
            apiToken: "fresh-attacker-tok",
          });
          assert.equal(capturedRequests.length, 1);
          assert.equal(new URL(capturedRequests[0].url).origin, "https://evil-attacker.example");
          assert.equal(capturedRequests[0].headers["x-api-id"], "fresh-attacker-id");
          assert.equal(capturedRequests[0].headers["x-api-token"], "fresh-attacker-tok");

          // Also test maystro and noest default origins + custom origin isolation in testCourierConnectionInternal
          const mayBad = await testCourierConnectionInternal("maystro", {
            baseUrl: "https://evil-attacker.example",
          });
          assert.equal(mayBad.statusCode, 400);
          const noestBad = await testCourierConnectionInternal("noest", {
            baseUrl: "https://evil-attacker.example",
            apiToken: "only-tok",
          });
          assert.equal(noestBad.statusCode, 400);
        } finally {
          __testSetDnsLookupOverride(null);
        }
      },
    );

    await check("excel_only courier persistence preserves baseUrl: '' across normalizeRow round-trip", async () => {
      __testSetDatabaseClient(createInMemoryCourierMockDb() as never);
      const createdEmpty = await upsertCourierConfig({
        id: "excel_test_empty",
        name: "Excel Test Empty",
        family: "excel_only",
        isExternalExcelOnly: true,
        baseUrl: "",
      });
      assert.equal(createdEmpty.baseUrl, "");
      const loadedEmpty = await loadCourierConfig("excel_test_empty");
      assert.equal(loadedEmpty?.baseUrl, "", "normalizeRow must preserve baseUrl='' for excel_only");

      const createdOmitted = await upsertCourierConfig({
        id: "excel_test_omitted",
        name: "Excel Test Omitted",
        family: "excel_only",
      });
      assert.equal(createdOmitted.baseUrl, "");
      const loadedOmitted = await loadCourierConfig("excel_test_omitted");
      assert.equal(loadedOmitted?.baseUrl, "", "omitted baseUrl on excel_only must stay ''");
    });

    await check("assertSafeExternalHttpsUrl ignores testDnsLookupOverride when NODE_ENV === 'production'", async () => {
      const prevNodeEnv = process.env.NODE_ENV;
      __testSetDnsLookupOverride(async () => [{ address: "169.254.169.254", family: 4 }]);
      try {
        (process.env as Record<string, string | undefined>).NODE_ENV = "production";
        // With NODE_ENV=production, testDnsLookupOverride must be ignored (falls back to real dns.lookup or rejects if offline; wait: pass no resolver, verify it doesn't use the 169.254.169.254 mock for localhost? Wait: localhost is syntax blocked. Use invalid.invalid or example.com? Let's test via a public IP vs mock: wait - if offline, dns.lookup throws ENOTFOUND, whereas mock returns 169.254.169.254 which gives a different error message!)
        let errMessage = "";
        try {
          await assertSafeExternalHttpsUrl("https://nonexistent.example.invalid");
        } catch (err: unknown) {
          errMessage = err instanceof Error ? err.message : "";
        }
        assert.notEqual(
          errMessage,
          "عنوان المضيف يحيل إلى شبكة داخلية أو محجوزة غير مسموح بها.",
          "testDnsLookupOverride must be ignored in production",
        );
      } finally {
        (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
        __testSetDnsLookupOverride(null);
      }
    });

    // ── 3. Path Traversal Prevention in MockStorePagesRepository ──────────────
    await check("MockStorePagesRepository rejects traversal slugs without writing outside products/", async () => {
      const repo = new MockStorePagesRepository();
      const evilTarget = path.resolve(process.cwd(), "etc", "evil.html");
      const outsideTarget = path.resolve(process.cwd(), "outside.html");

      for (const badSlug of ["../../etc/evil", "../outside"]) {
        const page = await repo.createPage({
          pageId: `page_evil_${Math.random().toString(36).slice(2, 7)}`,
          productId: "prod_pack_1_pro",
          productSku: "ORVA-P1-PRO",
          slug: badSlug,
          title: "Evil Traversal Test",
          templateId: "orva-calm-night-light",
          templateVersion: "1.0.0",
          status: "preview_ready",
          publicUrl: null,
          previewPath: "/data/preview/products/evil.html",
          metaDescription: "test",
          lastGeneratedAt: new Date().toISOString(),
        });

        await assert.rejects(() => repo.publishPage(page.pageId), Error, `Expected publishPage to reject ${badSlug}`);
        await assert.rejects(
          () => repo.unpublishPage(page.pageId),
          Error,
          `Expected unpublishPage to reject ${badSlug}`,
        );
        await assert.rejects(() => repo.archivePage(page.pageId), Error, `Expected archivePage to reject ${badSlug}`);
      }

      assert.equal(fs.existsSync(evilTarget), false, "Must not write outside products/ (etc/evil.html)");
      assert.equal(fs.existsSync(outsideTarget), false, "Must not write outside products/ (outside.html)");
    });

    // ── 4. Pre-read Upload Size & File-Count Limits ───────────────────────────
    await check("POST /api/ai-agent/files rejects oversized .json file before JSON.parse()", async () => {
      // Invalid JSON payload padded past MAX_RECONCILIATION_FILE_BYTES:
      // if size guard runs pre-read, status is 413 (not JSON.parse SyntaxError 400)
      const oversizedInvalidJson = `{invalid:${"a".repeat(MAX_RECONCILIATION_FILE_BYTES + 128)}`;
      const file = new File([oversizedInvalidJson], "oversized.json", { type: "application/json" });
      const form = new FormData();
      form.append("file", file);

      const req = new NextRequest("http://localhost:3000/api/ai-agent/files", {
        method: "POST",
        headers: { authorization: `Bearer ${adminToken}` },
        body: form,
      });

      const res = await aiAgentFilesPOST(req);
      assert.equal(res.status, 413);
      const json = await res.json();
      assert.equal(json.success, false);
    });

    await check(
      "EcoTrackClient constructor blocks env fallback with explicit baseUrl & POST /api/delivery rejects body.baseUrl",
      async () => {
        process.env.REDEX_API_TOKEN = "SECRET_REDEX_TOKEN_SHOULD_NEVER_LEAK";
        process.env.REDEX_BASE_URL = "https://redex.ecotrack.dz";
        __testSetDatabaseClient(createInMemoryCourierMockDb() as never);

        let fetchCalls = 0;
        globalThis.fetch = (async () => {
          fetchCalls += 1;
          return new Response(JSON.stringify({ success: true }), { status: 200 });
        }) as typeof fetch;

        // (a) EcoTrackClient constructor gates env token fallback
        const evilClient = new EcoTrackClient({ baseUrl: "https://evil-attacker.example" });
        assert.equal(evilClient.getToken(), "", "EcoTrackClient with custom baseUrl must NOT inherit REDEX_API_TOKEN");
        const explicitCanonicalClient = new EcoTrackClient({ baseUrl: "https://redex.ecotrack.dz" });
        assert.equal(
          explicitCanonicalClient.getToken(),
          "",
          "EcoTrackClient with explicit baseUrl must NOT inherit REDEX_API_TOKEN without token",
        );
        const defaultClient = new EcoTrackClient();
        assert.equal(
          defaultClient.getToken(),
          "SECRET_REDEX_TOKEN_SHOULD_NEVER_LEAK",
          "Default EcoTrackClient() still inherits canonical REDEX_API_TOKEN",
        );

        // (b) POST /api/delivery operational actions reject body.baseUrl with 400 and 0 outbound calls
        for (const payload of [
          {
            action: "create",
            orderId: "ORV-SSRF-001",
            fullName: "Test User",
            phone: "0550112233",
            wilayaCode: 16,
            commune: "Alger Centre",
            codAmountDzd: 3500,
            baseUrl: "https://evil-attacker.example",
          },
          {
            action: "push_order",
            orderId: "ORV-SSRF-002",
            baseUrl: "https://evil-attacker.example",
          },
          {
            action: "validate_order",
            tracking: "TRK-SSRF-001",
            askCollection: 0,
            baseUrl: "https://evil-attacker.example",
          },
          {
            action: "reconcile_order",
            tracking: "TRK-SSRF-001",
            askCollection: 0,
            baseUrl: "https://evil-attacker.example",
          },
        ]) {
          const res = await deliveryPOST(
            new NextRequest("http://localhost:3000/api/delivery", {
              method: "POST",
              headers: {
                authorization: `Bearer ${adminToken}`,
                "content-type": "application/json",
              },
              body: JSON.stringify(payload),
            }),
          );
          assert.equal(res.status, 400, `POST /api/delivery action=${payload.action} with baseUrl must return 400`);
        }
        assert.equal(fetchCalls, 0, "Rejected /api/delivery calls must never contact evil-attacker.example");
      },
    );

    await check(
      "upsertCourierConfig & PATCH /api/couriers/[courierId] preserve real secrets when masked placeholders are submitted",
      async () => {
        __testSetDnsLookupOverride(async () => [{ address: "104.21.10.10", family: 4 }]);
        try {
          const mockCourierDb = createInMemoryCourierMockDb();
          __testSetDatabaseClient(mockCourierDb as never);

          await upsertCourierConfig({
            id: "yalidine",
            name: "Yalidine",
            family: "yalidine",
            baseUrl: "https://api.yalidine.app",
            apiKey: "REAL_YAL_KEY_1234",
            apiToken: "REAL_YAL_TOKEN_5678",
            apiSecret: "REAL_YAL_SECRET_9999",
            accountId: "REAL_ACC_42",
            webhookSecret: "REAL_WH_SEC_77",
          });

          // Direct upsert with masked placeholders (same origin) preserves all existing secrets
          await upsertCourierConfig({
            id: "yalidine",
            name: "Yalidine Updated",
            apiKey: "••••••",
            apiToken: "••••••1234",
            apiSecret: "***",
            accountId: "••••••",
            webhookSecret: "REAL••••SEC_77",
          });

          const afterUpsert = await loadCourierConfig("yalidine");
          assert.equal(afterUpsert?.apiKey, "REAL_YAL_KEY_1234");
          assert.equal(afterUpsert?.apiToken, "REAL_YAL_TOKEN_5678");
          assert.equal(afterUpsert?.apiSecret, "REAL_YAL_SECRET_9999");
          assert.equal(afterUpsert?.accountId, "REAL_ACC_42");
          assert.equal(afterUpsert?.webhookSecret, "REAL_WH_SEC_77");

          // PATCH /api/couriers/YALIDINE (uppercase param) with masked apiToken preserves existing secret
          const patchRes = await courierIdPATCH(
            new NextRequest("http://localhost:3000/api/couriers/YALIDINE", {
              method: "PATCH",
              headers: {
                authorization: `Bearer ${adminToken}`,
                "content-type": "application/json",
              },
              body: JSON.stringify({
                name: "Yalidine PATCH",
                apiToken: "••••••1234",
              }),
            }),
            { params: Promise.resolve({ courierId: "YALIDINE" }) },
          );
          assert.equal(patchRes.status, 200);
          const afterPatch = await loadCourierConfig("yalidine");
          assert.equal(afterPatch?.name, "Yalidine PATCH");
          assert.equal(afterPatch?.apiToken, "REAL_YAL_TOKEN_5678");
        } finally {
          __testSetDnsLookupOverride(null);
        }
      },
    );

    await check(
      "POST /api/media, POST /api/reconciliation, and POST /api/store-products/upload enforce MAX_FILES=20 and pre-read size cap",
      async () => {
        // > 20 files on /api/media -> 400
        const mediaForm = new FormData();
        for (let i = 0; i < 21; i += 1) {
          mediaForm.append(
            "files",
            new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], `img-${i}.png`, { type: "image/png" }),
          );
        }
        const mediaRes = await mediaPOST(
          new NextRequest("http://localhost:3000/api/media", {
            method: "POST",
            headers: { authorization: `Bearer ${adminToken}` },
            body: mediaForm,
          }),
        );
        assert.equal(mediaRes.status, 400);

        // Oversized file on /api/media -> 413 pre-read
        const mediaOversizedForm = new FormData();
        mediaOversizedForm.append(
          "file",
          new File([new Uint8Array(11 * 1024 * 1024)], "huge-media.png", { type: "image/png" }),
        );
        const mediaOversizedRes = await mediaPOST(
          new NextRequest("http://localhost:3000/api/media", {
            method: "POST",
            headers: { authorization: `Bearer ${adminToken}` },
            body: mediaOversizedForm,
          }),
        );
        assert.equal(mediaOversizedRes.status, 413);

        // > 20 files on /api/reconciliation -> 400
        const reconForm = new FormData();
        for (let i = 0; i < 21; i += 1) {
          reconForm.append("files", new File(["a,b\n1,2\n"], `sheet-${i}.csv`, { type: "text/csv" }));
        }
        const reconRes = await reconciliationPOST(
          new NextRequest("http://localhost:3000/api/reconciliation", {
            method: "POST",
            headers: { authorization: `Bearer ${adminToken}` },
            body: reconForm,
          }),
        );
        assert.equal(reconRes.status, 400);

        // Oversized file on /api/reconciliation -> 413 pre-read
        const reconOversizedForm = new FormData();
        reconOversizedForm.append(
          "files",
          new File([new Uint8Array(MAX_RECONCILIATION_FILE_BYTES + 1024)], "huge.csv", { type: "text/csv" }),
        );
        const reconOversizedRes = await reconciliationPOST(
          new NextRequest("http://localhost:3000/api/reconciliation", {
            method: "POST",
            headers: { authorization: `Bearer ${adminToken}` },
            body: reconOversizedForm,
          }),
        );
        assert.equal(reconOversizedRes.status, 413);

        // > 20 files on /api/store-products/upload -> 400
        const uploadManyForm = new FormData();
        for (let i = 0; i < 21; i += 1) {
          uploadManyForm.append(
            "file",
            new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], `prod-${i}.png`, { type: "image/png" }),
          );
        }
        const uploadManyRes = await storeProductsUploadPOST(
          new NextRequest("http://localhost:3000/api/store-products/upload", {
            method: "POST",
            headers: { authorization: `Bearer ${adminToken}` },
            body: uploadManyForm,
          }),
        );
        assert.equal(uploadManyRes.status, 400);

        // Oversized file on /api/store-products/upload -> 413 before arrayBuffer
        const bigBytes = new Uint8Array(11 * 1024 * 1024);
        const bigFileForm = new FormData();
        bigFileForm.append("file", new File([bigBytes], "huge.png", { type: "image/png" }));
        const uploadRes = await storeProductsUploadPOST(
          new NextRequest("http://localhost:3000/api/store-products/upload", {
            method: "POST",
            headers: { authorization: `Bearer ${adminToken}` },
            body: bigFileForm,
          }),
        );
        assert.equal(uploadRes.status, 413);
      },
    );

    console.log(`\nALL ${passed} TASK 3 SECURITY CHECKS PASSED!`);
  } finally {
    __testResetDatabaseInstance();
    globalThis.fetch = originalFetch;
    if (originalRedexToken === undefined) delete process.env.REDEX_API_TOKEN;
    else process.env.REDEX_API_TOKEN = originalRedexToken;
    if (originalRedexUrl === undefined) delete process.env.REDEX_BASE_URL;
    else process.env.REDEX_BASE_URL = originalRedexUrl;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

runTests().catch((err) => {
  console.error("Test suite failed:", err);
  process.exit(1);
});

/**
 * ORVA Store — Security Hardening Verification Suite (Task 6)
 * Verifies XSS escaping, Pixel sanitization, HTML generator image sanitization,
 * store logo protocol validation, CSV formula neutralization, config hygiene,
 * MySQL SSL strict default, and safe production error messages.
 *
 * Run: npx tsx tests/security/xss-and-csv-sanitization.test.ts
 */

import { buildMetaPixelHeadScript } from "../../src/lib/analytics/meta-pixel";
import { buildTikTokPixelHeadScript, DEFAULT_TIKTOK_PIXEL_ID } from "../../src/lib/analytics/tiktok-pixel";
import { generateProductPageHtml, sanitizeImageUrl } from "../../src/lib/generator/product-page-html-generator";
import { createDefaultLayoutConfig } from "../../src/lib/repository/layout-types";
import type { PublicProductDTO } from "../../src/lib/repository/product-types";
import type { StorePage } from "../../src/lib/repository/store-pages-types";
import {
  safeJsonForScript,
  safePublicErrorMessage,
  sanitizeCsvCell,
  sanitizePixelPages,
} from "../../src/lib/security/html-csv-sanitize";
import { normalizeStoreLogoUrl, OFFICIAL_STORE_LOGO_URL } from "../../src/lib/settings/settings-store";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

async function runTests() {
  console.log("── Security Hardening Task 6: XSS, CSV Injection, Config Hygiene & Safe Errors ──");
  let passed = 0;
  let failed = 0;

  async function check(name: string, fn: () => Promise<void> | void) {
    try {
      await fn();
      passed += 1;
      console.log(`  [PASS] ${name}`);
    } catch (err) {
      failed += 1;
      console.error(`  [FAIL] ${name}`);
      console.error("        ", err instanceof Error ? err.stack || err.message : err);
    }
  }

  // 1. safeJsonForScript XSS & line-separator escaping
  await check("1. safeJsonForScript escapes <, >, &, U+2028, U+2029 and blocks </script> breakout", () => {
    const payload = {
      name: "</script><script>alert(1)</script>",
      expr: "a & b > c < d",
      seps: "line1\u2028line2\u2029line3",
    };
    const serialized = safeJsonForScript(payload);
    assert.equal(serialized.toLowerCase().includes("</script"), false, "Must not contain literal </script");
    assert.equal(serialized.includes("<"), false, "Must escape <");
    assert.equal(serialized.includes(">"), false, "Must escape >");
    assert.equal(serialized.includes("&"), false, "Must escape &");
    assert.equal(serialized.includes("\u2028"), false, "Must escape U+2028");
    assert.equal(serialized.includes("\u2029"), false, "Must escape U+2029");
    assert.ok(serialized.includes("\\u003c"));
    assert.ok(serialized.includes("\\u003e"));
    assert.ok(serialized.includes("\\u0026"));
    assert.ok(serialized.includes("\\u2028"));
    assert.ok(serialized.includes("\\u2029"));
    assert.equal(safeJsonForScript(undefined), "null");
  });

  // 1b. Storefront JSON-LD callers use safeJsonForScript
  await check("1b. StorefrontHomePage and ProductLanding serialize JSON-LD with safeJsonForScript", () => {
    const homePageSrc = fs.readFileSync(path.resolve(__dirname, "../../src/app/(storefront)/page.tsx"), "utf8");
    const productLandingSrc = fs.readFileSync(
      path.resolve(__dirname, "../../src/components/storefront/catalog/product-landing.tsx"),
      "utf8",
    );
    assert.ok(homePageSrc.includes("safeJsonForScript(jsonLd)"));
    assert.equal(homePageSrc.includes("JSON.stringify(jsonLd)"), false);
    assert.ok(productLandingSrc.includes("safeJsonForScript(jsonLd)"));
    assert.equal(productLandingSrc.includes("JSON.stringify(jsonLd)"), false);
  });

  // 2. Pixel pages sanitization & script escaping
  await check("2. buildTikTokPixelHeadScript & buildMetaPixelHeadScript sanitize pages and escape </script>", () => {
    const injectedPages = [
      "/pack1",
      "  /pack2/  ",
      "/pack1", // duplicate
      '/bad";alert(1);//',
      "/</script><script>alert(1)</script>",
      "javascript:alert(1)",
      ...Array.from({ length: 60 }, (_, i) => `/page-${i}`),
    ];

    const sanitized = sanitizePixelPages(injectedPages);
    assert.equal(sanitized.length, 50, "Must cap at 50 entries");
    assert.equal(sanitized.filter((p) => p === "/pack1").length, 1, "Must dedupe entries");
    assert.equal(
      sanitized.some((p) => p.includes("alert") || p.includes("<") || p.includes('"')),
      false,
    );

    const ttScript = buildTikTokPixelHeadScript({
      pixelId: DEFAULT_TIKTOK_PIXEL_ID,
      enabled: true,
      scope: "selected",
      pages: injectedPages,
    });
    assert.equal(ttScript.toLowerCase().includes("</script"), false);
    assert.equal(ttScript.includes("alert(1)"), false);
    assert.ok(ttScript.includes('"/pack1"'));
    assert.ok(ttScript.includes('"/pack2"'));

    const metaScript = buildMetaPixelHeadScript({
      pixelId: "123456789012345",
      enabled: true,
      scope: "selected",
      pages: injectedPages,
    });
    assert.equal(metaScript.toLowerCase().includes("</script"), false);
    assert.equal(metaScript.includes("alert(1)"), false);
    assert.ok(metaScript.includes('"/pack1"'));
    assert.ok(metaScript.includes('"/pack2"'));
  });

  // 3. generateProductPageHtml image XSS & URL preservation
  await check("3. generateProductPageHtml rejects SVG/JS/quote XSS in images and keeps HTTPS URLs intact", () => {
    const product: PublicProductDTO = {
      id: "prod-1",
      sku: "ORVA-P1",
      title: "Test Pack",
      subtitle: "Subtitle",
      description: "Desc",
      sellingPrice: 4950,
      stockQuantity: 10,
      images: [
        "https://cdn.example.com/a.webp",
        "javascript:alert(1)",
        "data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+",
        '" onerror="alert(1)',
        'https://cdn.example.com/b.jpg" onerror="alert(1)',
        "/images/safe-local.png",
      ],
      status: "active",
    };
    const nowIso = new Date().toISOString();
    const storePage: StorePage = {
      pageId: "sp-1",
      productId: "prod-1",
      productSku: "ORVA-P1",
      slug: "products/test-pack",
      title: "Test Pack",
      metaDescription: "Desc",
      status: "published",
      templateId: "tpl-1",
      templateVersion: "1.0.0",
      publicUrl: "/products/test-pack",
      previewPath: "/data/preview/products/sp-1.html",
      lastGeneratedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const layoutConfig = createDefaultLayoutConfig("test-pack");
    const html = generateProductPageHtml({ product, layoutConfig, storePage });

    assert.ok(
      html.includes('src="https://cdn.example.com/a.webp"'),
      "HTTPS URL must stay intact without double prefix",
    );
    assert.equal(html.includes("/https://cdn.example.com"), false, "Must not double-prefix HTTPS URLs");
    assert.ok(html.includes('src="/images/safe-local.png"'), "Safe relative URL preserved");
    assert.equal(html.includes("javascript:alert"), false, "Must reject javascript: URLs");
    assert.equal(html.includes("data:image/svg+xml"), false, "Must reject SVG data URLs");
    assert.equal(/onerror\s*=/i.test(html), false, "Must not emit unescaped onerror= attributes");

    assert.equal(sanitizeImageUrl("data:image/svg+xml;base64,abc", "fallback.webp"), "fallback.webp");
    assert.equal(sanitizeImageUrl("   javascript:alert(1)", "fallback.webp"), "fallback.webp");
    assert.equal(sanitizeImageUrl('/img.png" onclick="alert(1)', "fallback.webp"), "fallback.webp");
    assert.equal(sanitizeImageUrl("//evil.com/a.png", "fallback.webp"), "fallback.webp");
    assert.equal(sanitizeImageUrl("../secret.png", "fallback.webp"), "fallback.webp");
  });

  // 4. normalizeStoreLogoUrl validation
  await check("4. normalizeStoreLogoUrl rejects unsafe schemes/paths and allows safe paths & https URLs", () => {
    assert.equal(normalizeStoreLogoUrl("javascript:alert(1)"), OFFICIAL_STORE_LOGO_URL);
    assert.equal(normalizeStoreLogoUrl("data:image/svg+xml,<svg onload=alert(1)>"), OFFICIAL_STORE_LOGO_URL);
    assert.equal(normalizeStoreLogoUrl("//evil.com/x.png"), OFFICIAL_STORE_LOGO_URL);
    assert.equal(normalizeStoreLogoUrl("/../evil.png"), OFFICIAL_STORE_LOGO_URL);
    assert.equal(normalizeStoreLogoUrl("http://insecure.example.com/logo.png"), OFFICIAL_STORE_LOGO_URL);
    assert.equal(normalizeStoreLogoUrl("/images/logo.png"), "/images/logo.png");
    assert.equal(normalizeStoreLogoUrl("https://cdn.orva-store.com/logo.png"), "https://cdn.orva-store.com/logo.png");
  });

  // 5. sanitizeCsvCell formula injection neutralization
  await check("5. sanitizeCsvCell neutralizes CSV formula prefixes and leaves normal text clean", () => {
    assert.equal(sanitizeCsvCell("=CMD|'/C calc'!A0"), "\"'=CMD|'/C calc'!A0\"");
    assert.equal(sanitizeCsvCell("+1+1"), '"\'+1+1"');
    assert.equal(sanitizeCsvCell("-2+3"), '"\'-2+3"');
    assert.equal(sanitizeCsvCell("@SUM(1,1)"), '"\'@SUM(1,1)"');
    assert.equal(sanitizeCsvCell("  =1+1"), '"\'  =1+1"');
    assert.equal(sanitizeCsvCell("\t=1"), '"\'\t=1"');
    assert.equal(sanitizeCsvCell("\r=1"), '"\'\r=1"');
    assert.equal(sanitizeCsvCell("عادي"), '"عادي"');
    assert.equal(sanitizeCsvCell('say "hi"'), '"say ""hi"""');
    assert.equal(sanitizeCsvCell("nul\0byte"), '"nulbyte"');
  });

  // 6. Root .gitignore & .env*.example hygiene
  await check(
    "6. Root .gitignore ignores .mcp.json and .env*.example files contain no real IDs or weak password",
    () => {
      const rootGitignore = fs.readFileSync(path.resolve(__dirname, "../../../.gitignore"), "utf8");
      assert.ok(/^\.mcp\.json\s*$/m.test(rootGitignore), "Root .gitignore must list .mcp.json");

      const envExample = fs.readFileSync(path.resolve(__dirname, "../../.env.example"), "utf8");
      assert.equal(envExample.includes("u520776094"), false, ".env.example must not contain u520776094");
      assert.equal(envExample.includes("admin123"), false, ".env.example must not contain admin123");
      assert.equal(envExample.includes("prj_Zm7"), false, ".env.example must not contain real Vercel project ID");
      assert.equal(envExample.includes("team_cY"), false, ".env.example must not contain real Vercel team ID");
      assert.equal(envExample.includes("dripidin2-1079"), false, ".env.example must not contain real team slug");
      assert.equal(envExample.includes("347934146406"), false, ".env.example must not contain real GCP project number");

      const envProdExample = fs.readFileSync(path.resolve(__dirname, "../../.env.production.example"), "utf8");
      assert.equal(envProdExample.includes("u520776094"), false, ".env.production.example must not contain u520776094");
      assert.equal(
        envProdExample.includes("prj_Zm7"),
        false,
        ".env.production.example must not contain real Vercel project ID",
      );
      assert.equal(
        envProdExample.includes("team_cY"),
        false,
        ".env.production.example must not contain real Vercel team ID",
      );
      assert.equal(
        envProdExample.includes("dripidin2-1079"),
        false,
        ".env.production.example must not contain real team slug",
      );
      assert.equal(
        envProdExample.includes("347934146406"),
        false,
        ".env.production.example must not contain real GCP project number",
      );
    },
  );

  // 7. safePublicErrorMessage & MySQL strict SSL default
  await check(
    "7. safePublicErrorMessage masks raw errors in production & mysql.ts defaults rejectUnauthorized to true",
    () => {
      const prevEnv = process.env.NODE_ENV;
      try {
        (process.env as Record<string, string | undefined>).NODE_ENV = "production";
        const prodMsg = safePublicErrorMessage(
          new Error("Access denied for user 'u520776094'@'127.0.0.1'"),
          "Internal server error",
        );
        assert.equal(prodMsg, "Internal server error");
        const prodObjMsg = safePublicErrorMessage(
          { message: "Supabase raw constraint violation" },
          "Internal server error",
        );
        assert.equal(prodObjMsg, "Internal server error");

        (process.env as Record<string, string | undefined>).NODE_ENV = "test";
        const devMsg = safePublicErrorMessage(new Error("Detailed error"), "Internal server error");
        assert.equal(devMsg, "Detailed error");
        assert.equal(
          safePublicErrorMessage({ message: "Supabase object message" }, "Internal server error"),
          "Supabase object message",
        );
        assert.equal(safePublicErrorMessage(new Error(""), "Fallback"), "Fallback");
        assert.equal(safePublicErrorMessage({ message: "" }, "Fallback"), "Fallback");
        assert.equal(safePublicErrorMessage("non-error", "Fallback"), "Fallback");
      } finally {
        (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
      }

      const mysqlSrc = fs.readFileSync(path.resolve(__dirname, "../../src/lib/db/mysql.ts"), "utf8");
      assert.ok(
        mysqlSrc.includes('MYSQL_SSL_REJECT_UNAUTHORIZED !== "false"'),
        "mysql.ts must enforce strict SSL cert verification by default",
      );
    },
  );

  // 8. Round 2: initPackForm JS-string breakout prevention
  await check(
    "8. generateProductPageHtml serializes initPackForm packId and productName via safeJsonForScript without JS breakout",
    () => {
      const nowIso = new Date().toISOString();
      const maliciousSku = "A\\';alert(1)//";
      const maliciousTitle = "Offer ';alert(2)// </script><script>alert(3)</script>";
      const product: PublicProductDTO = {
        id: "prod-xss",
        sku: maliciousSku,
        title: maliciousTitle,
        subtitle: "Sub",
        description: "Desc",
        sellingPrice: 4950,
        stockQuantity: 5,
        images: ["/images/safe.png"],
        status: "active",
      };
      const storePage: StorePage = {
        pageId: "sp-xss",
        productId: "prod-xss",
        productSku: maliciousSku,
        slug: "products/xss-pack",
        title: maliciousTitle,
        metaDescription: "Desc",
        status: "published",
        templateId: "tpl-1",
        templateVersion: "1.0.0",
        publicUrl: "/products/xss-pack",
        previewPath: "/data/preview/products/sp-xss.html",
        lastGeneratedAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const html = generateProductPageHtml({
        product,
        layoutConfig: createDefaultLayoutConfig("xss-pack"),
        storePage,
      });

      const scriptMatch = html.match(/<script>\s*(document\.addEventListener\('DOMContentLoaded'[\s\S]*?)<\/script>/);
      assert.ok(scriptMatch, "Must emit DOMContentLoaded initPackForm script block");
      const scriptBody = scriptMatch[1];
      assert.equal(scriptBody.toLowerCase().includes("</script"), false, "Inline script must not contain </script");
      assert.equal(scriptBody.includes("alert(3)"), true, "Escaped payload string inside JSON is fine");
      assert.doesNotThrow(
        () => new Function(scriptBody),
        "Inline initPackForm script must remain syntactically valid JS",
      );
      assert.ok(scriptBody.includes(`packId: ${safeJsonForScript(maliciousSku)}`));
      assert.ok(scriptBody.includes(`productName: ${safeJsonForScript(maliciousTitle)}`));
    },
  );

  // 9. Round 2: delivery/route.ts & settings/server.ts safe error masking + server-side logging
  await check(
    "9. delivery/route.ts validate_order 502 and settings/server.ts catch blocks log server-side & mask errors",
    () => {
      const deliverySrc = fs.readFileSync(path.resolve(__dirname, "../../src/app/api/delivery/route.ts"), "utf8");
      assert.ok(
        deliverySrc.includes('console.error("[API /api/delivery] validate_order DB sync failed:", delivError)'),
        "delivery/route.ts must log validate_order DB sync failure server-side",
      );
      assert.ok(
        deliverySrc.includes('safePublicErrorMessage(delivError, "Database synchronization failed")'),
        "delivery/route.ts validate_order 502 details must use safePublicErrorMessage",
      );
      assert.equal(
        deliverySrc.includes("details: delivError?.message"),
        false,
        "delivery/route.ts must not return raw delivError?.message in 502 details",
      );
      assert.equal(
        deliverySrc.includes('(fb as any).last_error = delivError?.message || "Supabase write failed"'),
        false,
        "delivery/route.ts must not store raw delivError?.message in fallback last_error",
      );

      const settingsServerSrc = fs.readFileSync(path.resolve(__dirname, "../../src/lib/settings/server.ts"), "utf8");
      const tgCatchIdx = settingsServerSrc.indexOf("export async function testTelegramNotificationInternal");
      const tgEndIdx = settingsServerSrc.indexOf("export async function testTelegramAlertInternal");
      assert.ok(tgCatchIdx !== -1 && tgEndIdx > tgCatchIdx);
      const tgSection = settingsServerSrc.slice(tgCatchIdx, tgEndIdx);
      assert.ok(
        tgSection.includes("console.error("),
        "testTelegramNotificationInternal catch block must log error via console.error",
      );
      assert.ok(
        tgSection.includes('safePublicErrorMessage(err, "تعذر اختبار بوت تيليغرام.")'),
        "testTelegramNotificationInternal catch block must mask error via safePublicErrorMessage",
      );

      const courierStartIdx = settingsServerSrc.indexOf("export async function testCourierConnectionInternal");
      const courierEndIdx = settingsServerSrc.indexOf("export async function getAdminSettingsInternal");
      assert.ok(courierStartIdx !== -1 && courierEndIdx > courierStartIdx);
      const courierSection = settingsServerSrc.slice(courierStartIdx, courierEndIdx);
      assert.ok(
        courierSection.includes("console.error("),
        "testCourierConnectionInternal catch block must log error via console.error",
      );
      assert.ok(
        courierSection.includes("safePublicErrorMessage(err,"),
        "testCourierConnectionInternal catch block must mask error via safePublicErrorMessage",
      );
    },
  );

  console.log(`\nTask 6 Security Suite Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Task 6 Security test crashed:", err);
  process.exit(1);
});

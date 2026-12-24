import { resolvePublicMetaPixelRuntimeConfig } from "../../src/lib/analytics/meta-pixel";
import { shouldUseUnoptimizedImage } from "../../src/lib/media/image-utils";
import { resolvePreferredPublicIp } from "../../src/lib/security/client-ip";
import { DEFAULT_COD_FORM_CONFIG } from "../../src/lib/settings/storefront-theme";
import { inspectAlgerianPhone, normalizeAlgerianPhone } from "../../src/lib/types/checkout";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

async function runTests() {
  let passed = 0;
  const test = async (name: string, fn: () => void | Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`PASS ${String(passed).padStart(2, "0")}: ${name}`);
  };

  await test("Configured ORVA & local URLs go through Next.js Image CDN (AVIF/WebP)", () => {
    assert.equal(shouldUseUnoptimizedImage("https://media.orva-store.com/products/pack1.jpg"), false);
    assert.equal(shouldUseUnoptimizedImage("/images/hero.jpg"), false);
    assert.equal(shouldUseUnoptimizedImage("data:image/png;base64,abc"), true);
    assert.equal(shouldUseUnoptimizedImage("blob:https://orva-store.com/123"), true);
    assert.equal(shouldUseUnoptimizedImage("https://media.orva-store.com/logo.svg"), true);
    assert.equal(shouldUseUnoptimizedImage("https://unconfigured-host.example/photo.jpg"), true);
    assert.equal(shouldUseUnoptimizedImage(""), true);
  });

  await test("next.config.mjs preserves Hostinger standalone + long image cache TTL and mobile deviceSizes", () => {
    const nextConfig = readRepoFile("next.config.mjs");
    assert.match(nextConfig, /output:\s*"standalone"/);
    assert.match(nextConfig, /unoptimized:\s*false/);
    assert.match(nextConfig, /"image\/avif"/);
    assert.match(nextConfig, /"image\/webp"/);
    assert.match(nextConfig, /minimumCacheTTL:\s*2592000/);
    assert.match(nextConfig, /deviceSizes:\s*\[390,\s*640,/);
    assert.match(nextConfig, /orva-store\.com/);
  });

  await test("RootLayout uses cached public settings snapshot and preconnects connect.facebook.net", () => {
    const rootLayout = readRepoFile("src/app/layout.tsx");
    assert.match(rootLayout, /getCachedPublicSettingsSnapshot/);
    assert.doesNotMatch(rootLayout, /getAdminSettingsInternal/);
    assert.match(rootLayout, /rel="dns-prefetch"\s+href="https:\/\/connect\.facebook\.net"/);
    assert.match(rootLayout, /<MetaPixelHeadScript/);
  });

  await test("Storefront routes use ISR revalidate = 60 instead of force-dynamic", () => {
    const files = [
      "src/app/(storefront)/layout.tsx",
      "src/app/(storefront)/page.tsx",
      "src/app/(storefront)/p/[slug]/page.tsx",
      "src/app/(storefront)/shop/page.tsx",
    ];
    for (const file of files) {
      const src = readRepoFile(file);
      assert.match(src, /export const revalidate = 60;/, `${file} must export revalidate = 60`);
      assert.doesNotMatch(src, /export const dynamic = "force-dynamic";/, `${file} must not force-dynamic`);
    }
  });

  await test("Hero galleries prioritize LCP fetchPriority='high' and quality={82}", () => {
    const gallery = readRepoFile("src/components/storefront/pack/pack-gallery.tsx");
    assert.match(gallery, /fetchPriority="high"/);
    assert.match(gallery, /quality=\{82\}/);

    const lightbox = readRepoFile("src/components/storefront/pack/media-gallery-lightbox.tsx");
    assert.match(lightbox, /fetchPriority=\{index === 0 \? "high" : undefined\}/);
    assert.match(lightbox, /quality=\{82\}/);
  });

  await test("COD order form has synchronous double-submit lock and keeps email OFF by default", () => {
    assert.equal(DEFAULT_COD_FORM_CONFIG.showCustomerEmail, false);
    const form = readRepoFile("src/components/storefront/checkout/embedded-cod-order-form.tsx");
    assert.match(form, /const submittingLockRef = useRef\(false\);/);
    assert.match(form, /const \[isRedirecting, setIsRedirecting\] = useState\(false\);/);
    assert.match(
      form,
      /if \(submittingLockRef\.current \|\| orderSubmittedRef\.current \|\| isPending \|\| isRedirecting\) return;/,
    );
    assert.match(form, /submittingLockRef\.current = true;/);
    assert.match(form, /disabled=\{isPending \|\| isRedirecting\}/);
    assert.match(form, /aria-busy=\{isPending \|\| isRedirecting\}/);
  });

  await test("CONSTRAINTS.md exists and AGENTS.md links to it", () => {
    const constraints = readRepoFile("CONSTRAINTS.md");
    assert.match(constraints, /showCustomerEmail === false/);
    assert.match(constraints, /Hostinger/);
    const agents = readRepoFile("AGENTS.md");
    assert.match(agents, /CONSTRAINTS\.md/);
  });

  await test("Storefront API fetches include trailing slashes", () => {
    const form = readRepoFile("src/components/storefront/checkout/embedded-cod-order-form.tsx");
    assert.match(form, /\/api\/delivery-communes\/\?wilaya=/);
    assert.match(form, /"\/api\/delivery-coverage\/"/);
    assert.match(form, /"\/api\/abandoned-orders\/"/);

    const officesHook = readRepoFile("src/lib/use-delivery-offices.ts");
    assert.match(officesHook, /\/api\/delivery-offices\/\?wilaya=/);
  });

  await test("/p/[slug]/ exports generateStaticParams + dynamicParams and MetaPixel boots synchronously in <head>", () => {
    const slugPage = readRepoFile("src/app/(storefront)/p/[slug]/page.tsx");
    assert.match(slugPage, /export const dynamicParams = true;/);
    assert.match(slugPage, /export async function generateStaticParams/);

    const sfLayout = readRepoFile("src/app/(storefront)/layout.tsx");
    assert.match(sfLayout, /resolvePublicMetaPixelRuntimeConfig/);

    const resolved = resolvePublicMetaPixelRuntimeConfig({
      pixelId: "1865890014396791",
      enabled: true,
      scope: "selected",
      pages: ["/p/pack1"],
      usdToDzdRate: 280,
    });
    assert.equal(resolved.pixelId, "1865890014396791");
    assert.equal(resolved.usdToDzdRate, 280);
    assert.equal(resolved.scope, "selected");
  });

  await test("resolvePreferredPublicIp ignores internal IPs, prioritizes cf-connecting-ip, and prefers public IPv6", () => {
    const h1 = new Headers({
      "x-vercel-forwarded-for": "127.0.0.1, 105.101.20.30, 2001:4860:4860::8888",
      "x-forwarded-for": "192.168.1.10, 41.96.1.2",
    });
    assert.equal(resolvePreferredPublicIp(h1), "2001:4860:4860::8888");

    const h2 = new Headers({
      "cf-connecting-ip": "10.0.0.1",
      "x-real-ip": "41.104.55.66",
    });
    assert.equal(resolvePreferredPublicIp(h2), "41.104.55.66");
  });

  await test("Phone normalization handles Arabic-Indic digits and rejects ONLY impossible repeated digits (not 0555123456)", () => {
    assert.equal(normalizeAlgerianPhone("٠٥٥٥١٢٣٤٥٦"), "0555123456");
    assert.equal(normalizeAlgerianPhone("۰۶۶۱۱۱۲۲۳۳"), "0661112233");

    const repeated = inspectAlgerianPhone("0555555555");
    assert.equal(repeated.valid, false);
    assert.equal(repeated.reason, "impossible_repeated_digits");

    const repeatedMobile2 = inspectAlgerianPhone("0777777777");
    assert.equal(repeatedMobile2.valid, false);
    assert.equal(repeatedMobile2.reason, "impossible_repeated_digits");

    const legitimate = inspectAlgerianPhone("0555123456");
    assert.equal(legitimate.valid, true);
    assert.equal(legitimate.digitCount, 10);
    assert.equal(legitimate.reason, "ok");
  });

  await test("COD form shows permanent pre-CTA total/delivery strip, tel keyboard mode, and Enter-key guard", () => {
    const form = readRepoFile("src/components/storefront/checkout/embedded-cod-order-form.tsx");
    assert.match(form, /inputMode="tel"/);
    assert.match(form, /data-testid="cod-pre-submit-summary"/);
    assert.match(form, /e\.key === "Enter"/);
    assert.match(form, /inspectAlgerianPhone/);
  });

  await test("Meta OrderDelivered Custom & Lookalike Audience runbook exists", () => {
    const runbook = readRepoFile("docs/META_ORDER_DELIVERED_AUDIENCES.md");
    assert.match(runbook, /OrderDelivered/);
    assert.match(runbook, /Lookalike/);
    assert.match(runbook, /Purchase/);
  });

  console.log(`\nALL ${passed} PERFORMANCE & LOCK TESTS PASSED`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});

import {
  ORVA_LEGAL_PHONE,
  ORVA_LEGAL_PHONE_DISPLAY,
  ORVA_LEGAL_WHATSAPP_URL,
} from "../../src/components/storefront/legal/legal-constants";
import { DEFAULT_UPSELL_SETTINGS, sanitizeUpsellSettings } from "../../src/lib/conversion/upsell-config";
import {
  buildSupportWhatsAppMeUrl,
  DEFAULT_WHATSAPP_SETTINGS,
  DEFAULT_WHATSAPP_TEMPLATES,
  renderWhatsAppTemplate,
  sanitizeWhatsAppSettings,
} from "../../src/lib/conversion/whatsapp-config";
import { buildMetaOutboxLogBuckets, type MetaOutboxRowLike } from "../../src/lib/integrations/meta/outbox-log-view";
import { ORVA_CONTACT_PHONE, ORVA_CONTACT_PHONE_DISPLAY, ORVA_WHATSAPP_URL } from "../../src/lib/seo/storefront-schema";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function makeOutboxRow(idx: number, eventName: string): MetaOutboxRowLike {
  return {
    id: `ev-${eventName}-${idx}`,
    eventName,
    eventId: `${eventName.toLowerCase()}:ORD-${idx}`,
    orderId: `ORD-${idx}`,
    status: "SENT",
    attemptCount: 1,
    maxAttempts: 5,
    httpStatus: 200,
    metaFbtraceId: null,
    errorMessage: null,
    createdAt: new Date(Date.UTC(2026, 11, 23, 12, idx % 60)).toISOString(),
  };
}

function runTests() {
  let passed = 0;
  const verify = (cond: boolean, label: string) => {
    assert.ok(cond, label);
    passed += 1;
    console.log(`  [PASS] ${String(passed).padStart(2, "0")}: ${label}`);
  };

  // 1. Canonical support constants & legal re-exports
  verify(
    ORVA_CONTACT_PHONE === "+213798282495" &&
      ORVA_CONTACT_PHONE_DISPLAY === "0798 28 24 95" &&
      ORVA_WHATSAPP_URL === "https://wa.me/213798282495" &&
      ORVA_LEGAL_PHONE === ORVA_CONTACT_PHONE &&
      ORVA_LEGAL_PHONE_DISPLAY === ORVA_CONTACT_PHONE_DISPLAY &&
      ORVA_LEGAL_WHATSAPP_URL === ORVA_WHATSAPP_URL,
    "Canonical ORVA Store support constants and legal constants resolve to 0798 28 24 95 / +213798282495",
  );

  // 2. WhatsApp defaults & templates
  verify(
    DEFAULT_WHATSAPP_SETTINGS.businessPhoneNumber === "213798282495" &&
      DEFAULT_WHATSAPP_TEMPLATES.confirm.includes("ORVA") &&
      DEFAULT_WHATSAPP_TEMPLATES.abandoned.includes("ORVA") &&
      !DEFAULT_WHATSAPP_TEMPLATES.confirm.includes("SPEAR") &&
      !DEFAULT_WHATSAPP_TEMPLATES.abandoned.includes("SPEAR"),
    "WhatsApp settings and templates use 213798282495 and ORVA branding",
  );

  // 3. No stale/dummy support phone numbers remain in storefront, builder, or llms.txt
  const supportFiles = [
    "src/components/storefront/layout/storefront-header.tsx",
    "src/components/storefront/layout/phone-badge.tsx",
    "src/components/storefront/layout/storefront-footer.tsx",
    "src/app/(storefront)/page.tsx",
    "src/app/(storefront)/contact/page.tsx",
    "src/components/storefront/pack/pack-faq.tsx",
    "src/components/storefront/pack/storefront-cms-section.tsx",
    "src/components/storefront/legal/legal-constants.ts",
    "src/lib/seo/storefront-schema.ts",
    "src/lib/page-builder/definitions/cms-sections.ts",
    "src/app/(main)/dashboard/products/designer/_components/canvas/canvas-container.tsx",
    "src/app/(main)/dashboard/products/designer/_components/canvas/canvas-v2.tsx",
    "src/lib/generator/product-page-html-generator.ts",
    "src/app/(main)/dashboard/settings/_components/whatsapp-gateway-panel.tsx",
    "public/llms.txt",
  ];
  const forbiddenPatterns = ["0784443486", "213784443486", "SPEAR DZ", "0555000000", "213555000000", "0555 00 00 00"];
  for (const rel of supportFiles) {
    const content = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
    for (const pat of forbiddenPatterns) {
      assert.ok(!content.includes(pat), `Unexpected legacy phone '${pat}' found in ${rel}`);
    }
  }
  verify(true, "All 15 storefront/builder/support files are free of legacy dummy phone numbers");

  // 4. Meta delivery log 3-column partitioning & >10 events capacity
  const sampleEvents: MetaOutboxRowLike[] = [
    ...Array.from({ length: 24 }, (_, i) => makeOutboxRow(i + 1, "Purchase")),
    ...Array.from({ length: 14 }, (_, i) => makeOutboxRow(i + 1, "OrderDelivered")),
    ...Array.from({ length: 5 }, (_, i) => makeOutboxRow(i + 1, "Lead")),
  ];

  const allBuckets = buildMetaOutboxLogBuckets(sampleEvents, { filter: "all" });
  verify(
    allBuckets.length === 3 &&
      allBuckets[0].key === "Purchase" &&
      allBuckets[0].events.length === 20 &&
      allBuckets[0].totalCount === 24 &&
      allBuckets[1].key === "OrderDelivered" &&
      allBuckets[1].events.length === 14 &&
      allBuckets[2].key === "other" &&
      allBuckets[2].events.length === 5,
    "buildMetaOutboxLogBuckets returns 3 event columns and displays >10 events per column",
  );

  const filteredDelivered = buildMetaOutboxLogBuckets(sampleEvents, {
    filter: "OrderDelivered",
    limitPerColumn: 35,
  });
  verify(
    filteredDelivered.length === 1 &&
      filteredDelivered[0].key === "OrderDelivered" &&
      filteredDelivered[0].events.length === 14,
    "buildMetaOutboxLogBuckets filters cleanly to a single requested event bucket",
  );

  // 5. Delivery Log UI & API wiring checks (>10 limit and 3-column grid)
  const routeSrc = fs.readFileSync(path.join(process.cwd(), "src/app/api/integrations/meta-capi/route.ts"), "utf8");
  const metaUiSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/(main)/dashboard/settings/_components/meta-settings-section.tsx"),
    "utf8",
  );
  verify(
    routeSrc.includes("Math.min(100") &&
      routeSrc.includes("listMetaOutboxEventsBalanced") &&
      !metaUiSrc.includes("outboxEvents.slice(0, 10)") &&
      metaUiSrc.includes("lg:grid-cols-3"),
    "Meta CAPI API and Settings UI support 100-event fetch, balanced per-event loading, and 3-column tables",
  );

  // 5b. Older PERMANENT_FAILED rows stay prioritized ahead of newer SENT rows (never buried past page 1)
  const failedOlderEvent: MetaOutboxRowLike = {
    id: "ev-failed-old",
    eventName: "Purchase",
    eventId: "purchase:PACK_HIGHTECH_5IN1-892425",
    orderId: "PACK_HIGHTECH_5IN1-892425",
    status: "PERMANENT_FAILED",
    attemptCount: 1,
    maxAttempts: 5,
    httpStatus: 401,
    metaFbtraceId: null,
    errorMessage: "Invalid OAuth access token",
    createdAt: "2026-12-21T15:42:41.000Z",
  };
  const withOlderFailed = buildMetaOutboxLogBuckets(
    [...Array.from({ length: 30 }, (_, i) => makeOutboxRow(i + 1, "Purchase")), failedOlderEvent],
    { filter: "Purchase", limitPerColumn: 20 },
  );
  verify(
    withOlderFailed[0].events.length === 20 &&
      withOlderFailed[0].events[0].orderId === "PACK_HIGHTECH_5IN1-892425" &&
      withOlderFailed[0].events[0].status === "PERMANENT_FAILED",
    "Older PERMANENT_FAILED Purchase rows surface at the top ahead of newer SENT events",
  );

  // 6. WhatsApp normalization, template fallback, Upsell migration & order-table wiring
  const sanitizedWa = sanitizeWhatsAppSettings({ businessPhoneNumber: "0798282495" });
  const upgradedUpsell = sanitizeUpsellSettings({
    offerPackId: "ORVA_UPSELL_ADDON",
    offerImageUrl: "/images/orva-logo.png",
  });
  const waRouteSrc = fs.readFileSync(path.join(process.cwd(), "src/app/api/orders/whatsapp/route.ts"), "utf8");
  const ordersColsSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/(main)/dashboard/ecommerce/_components/recent-orders-table/columns.tsx"),
    "utf8",
  );
  const confirmGridSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/confirm-desk/_components/confirm-desk-orders-grid.tsx"),
    "utf8",
  );
  const renderedFallback = renderWhatsAppTemplate("{productName}", {});
  verify(
    sanitizedWa.businessPhoneNumber === "213798282495" &&
      buildSupportWhatsAppMeUrl("0798282495", "test") === "https://wa.me/213798282495?text=test" &&
      renderedFallback === "منتج ORVA" &&
      DEFAULT_UPSELL_SETTINGS.offerPackId === "ORVA_UPSELL_ADDON" &&
      upgradedUpsell.offerPackId === "ORVA_UPSELL_ADDON" &&
      upgradedUpsell.offerImageUrl === "/images/orva-logo.png" &&
      !waRouteSrc.includes("total_amount") &&
      waRouteSrc.includes("normalizeOrvaOrder") &&
      ordersColsSrc.includes("OrderWhatsAppButton") &&
      confirmGridSrc.includes("OrderWhatsAppButton"),
    "WhatsApp phone normalization, ORVA upsell defaults, order total resolution, and Orders/ConfirmDesk buttons work cleanly",
  );

  console.log(`\nPASS: ${passed}/${passed} support & Meta log checks succeeded.`);
}

runTests();

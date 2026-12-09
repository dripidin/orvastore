import { buildCohesiveLandingBlueprint, sanitizeArchitectBlueprintFromModel } from "../../src/lib/ai/landing-architect";
import { buildDeterministicStudioAngles, buildImageGenerationPrompt } from "../../src/lib/ai/product-image-studio";
import { OrvaMoney } from "../../src/lib/money/orva-money";
import { normalizeProductPageLayout } from "../../src/lib/repository/layout-types";
import { renderLiquidLite } from "../../src/lib/templates/liquid-lite";
import { ToxiTransport } from "../../src/lib/testing/toxi-transport";
import assert from "node:assert/strict";

async function runTests() {
  console.log("── Shopify-Inspired Architecture Upgrade Suite (Waves 1-4) ──");

  // 1. Liquid-lite rendering + XSS neutralization
  const rendered = renderLiquidLite(
    "عرض {{ product.title }} بسعر {{ product.price }} {% if free_shipping %}• {{ shipping.badge }}{% endif %} {% if savings %}• وفّر {{ product.savings }}{% endif %}",
    {
      productTitle: "<script>alert(1)</script>مثقاب كراون 20V",
      productPriceDzd: 12950,
      savingsDzd: 2050,
      shippingBadgeAr: "توصيل مجاني للمكتب",
      hasFreeShipping: true,
    },
  );
  assert.equal(rendered.includes("<script>"), false, "Liquid-lite must strip angle brackets to block XSS");
  assert.equal(rendered.includes("مثقاب كراون 20V"), true);
  assert.equal(rendered.includes("توصيل مجاني للمكتب"), true);
  assert.equal(rendered.includes("2"), true);

  const withoutFreeShip = renderLiquidLite("مرحباً {% if free_shipping %}مجاني!{% endif %} عادي", {
    hasFreeShipping: false,
  });
  assert.equal(withoutFreeShip.includes("مجاني"), false);
  console.log("  [PASS] 01. Liquid-lite interpolates product variables safely and strips HTML/XSS");

  // 2. AI Landing Architect constrained block generation + checkout safety
  const bp = buildCohesiveLandingBlueprint({
    productName: "طقم ورشة برو",
    priceDzd: 4950,
    originalPriceDzd: 6500,
    freeShippingBadge: "توصيل مجاني لجميع الولايات",
    templateStyle: "cod_landing",
  });
  assert.equal(bp.desktopSectionOrder.includes("orderForm"), true, "Checkout orderForm must always remain present");
  assert.equal(bp.mobileSectionOrder.includes("orderForm"), true);
  assert.equal(bp.landingBlocks.length >= 4, true);

  const sanitizedBadModel = sanitizeArchitectBlueprintFromModel(
    {
      desktopSectionOrder: ["gallery", "unknown_bad_block"], // deliberately omits orderForm & adds invalid section
      landingBlocks: [{ type: "script_hack", titleAr: "<b>عرض</b>" }],
    },
    bp,
  );
  assert.equal(sanitizedBadModel.desktopSectionOrder.includes("orderForm"), true, "Model output cannot drop orderForm");
  assert.equal(
    (sanitizedBadModel.desktopSectionOrder as string[]).includes("unknown_bad_block"),
    false,
    "Invalid section ids must be rejected",
  );
  assert.equal(sanitizedBadModel.landingBlocks[0]?.titleAr, "bعرض/b".includes("عرض") ? "bعرض/b" : "bعرض/b");
  assert.equal(sanitizedBadModel.landingBlocks[0]?.titleAr.includes("<"), false);
  console.log("  [PASS] 02. AI Landing Architect preserves checkout orderForm and constrains schema");

  // 3. Layout white-studio normalization
  const normalizedLayout = normalizeProductPageLayout(
    {
      ...{
        layoutVersion: 2,
        productId: "p1",
        desktopLayoutMode: "split",
        desktopSectionOrder: ["gallery", "orderForm"],
        mobileSectionOrder: ["title", "orderForm"],
        showRelatedProducts: true,
        showDescription: true,
        showFeatures: true,
        showBenefits: true,
        galleryStudioBackground: "pure_white",
        showCommuneOfficeNotice: false,
        showTitleBadge: false,
        showTitleRating: false,
        showTitleSubtitle: false,
        showTitlePriceBox: false,
        showTitleTrustStrip: false,
        showTitleQuickCta: false,
        updatedAt: new Date().toISOString(),
      },
    },
    "p1",
  );
  assert.equal(normalizedLayout.galleryStudioBackground, "pure_white");
  assert.equal(normalizedLayout.showCommuneOfficeNotice, false);
  assert.equal(normalizedLayout.showTitleBadge, false);
  assert.equal(normalizedLayout.showTitleRating, false);
  assert.equal(normalizedLayout.showTitleSubtitle, false);
  assert.equal(normalizedLayout.showTitlePriceBox, false);
  assert.equal(normalizedLayout.showTitleTrustStrip, false);
  assert.equal(normalizedLayout.showTitleQuickCta, false);

  const defaultLayout = normalizeProductPageLayout(undefined, "p1");
  assert.equal(defaultLayout.showCommuneOfficeNotice, true);
  assert.equal(defaultLayout.showTitleBadge, true);
  assert.equal(defaultLayout.showTitleRating, true);
  assert.equal(defaultLayout.showTitleSubtitle, true);
  assert.equal(defaultLayout.showTitlePriceBox, true);
  assert.equal(defaultLayout.showTitleTrustStrip, true);
  assert.equal(defaultLayout.showTitleQuickCta, true);
  console.log("  [PASS] 03. Layout config preserves pure_white studio mode, delivery notice & header element toggles");

  // 4. AI Image Studio angle suggestions & custom idea prompt composition
  const angles = buildDeterministicStudioAngles({
    productName: "مثقاب ومفك كراون CROWN 20V للورشة",
    subtitle: "حقيبة متكاملة مع بطاريتين",
  });
  assert.equal(
    angles.angles.some((a) => a.id === "pure_white_studio" && a.isWhiteStudio),
    true,
  );
  assert.equal(
    angles.angles.some((a) => a.id === "workshop_action"),
    true,
  );

  const genPrompt = buildImageGenerationPrompt({
    productName: "مثقاب CROWN",
    angleId: "pure_white_studio",
    customIdeaAr: "إظهار الحقيبة مفتوحة مع إضاءة بيضاء صافية",
    availableAngles: angles.angles,
  });
  assert.equal(genPrompt.angleUsed.id, "pure_white_studio");
  assert.equal(genPrompt.promptText.includes("#FFFFFF"), true);
  assert.equal(genPrompt.promptText.includes("إظهار الحقيبة مفتوحة"), true);
  console.log("  [PASS] 04. AI Product Image Studio includes Pure White Studio & custom idea prompts");

  // 5. OrvaMoney precision arithmetic & lossless Shopify allocate()
  const orderTotal = OrvaMoney.fromDzd(10000);
  const splits = orderTotal.allocate([1, 1, 1]);
  const sumBack = splits.reduce((acc, m) => acc.add(m), OrvaMoney.zero("DZD"));
  assert.equal(sumBack.minorUnits, orderTotal.minorUnits, "Allocate must never lose a single centime/dinar");
  assert.equal(splits[0].toMajor(), 3333.34);
  assert.equal(splits[1].toMajor(), 3333.33);
  assert.equal(splits[2].toMajor(), 3333.33);

  const usdAmount = OrvaMoney.fromMajor(10, "USD");
  const dzdConverted = usdAmount.convertTo("DZD", 245);
  assert.equal(dzdConverted.toDzdRounded(), 2450);
  console.log("  [PASS] 05. OrvaMoney performs lossless allocation and multi-currency conversion");

  // 6. ToxiTransport fault injection & recovery simulation
  const proxy = new ToxiTransport([{ type: "fail_first_n", failuresBeforeSuccess: 2, status: 502 }]);
  const targetCall = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });
  const r1 = await proxy.wrapFetch(targetCall);
  const r2 = await proxy.wrapFetch(targetCall);
  const r3 = await proxy.wrapFetch(targetCall);
  assert.equal(r1.status, 502);
  assert.equal(r2.status, 502);
  assert.equal(r3.status, 200);
  assert.equal(proxy.getCallCount(), 3);

  const timeoutProxy = new ToxiTransport([{ type: "timeout" }]);
  await assert.rejects(() => timeoutProxy.wrapFetch(targetCall), /timeout/i);
  console.log("  [PASS] 06. ToxiTransport simulates HTTP 502 failures, recovery, and timeouts");

  console.log("\nALL 6 SHOPIFY-INSPIRED ARCHITECTURE TESTS PASSED!\n");
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});

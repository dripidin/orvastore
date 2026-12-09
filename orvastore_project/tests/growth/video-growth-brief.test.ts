import { buildDeterministicVideoGrowthBrief } from "../../src/lib/ai/growth-brief-generator";
import assert from "node:assert/strict";

async function runTests() {
  console.log("── Wave 4 AI Growth Studio 9:16 Video & SEO Brief Suite ──");

  const brief = buildDeterministicVideoGrowthBrief({
    productName: "مثقاب أورفا الاحترافي 20V",
    subtitle: "حقيبة متكاملة للأشغال المنزلية والورشة",
    priceDzd: 6900,
    freeShippingBadge: "توصيل مجاني للمكتب",
    highlights: ["بطاريتان ليثيوم 20V", "ضمان عام كامل ومعاينة قبل الدفع"],
  });

  assert.ok(brief.seoTitle.includes("6"));
  assert.ok(brief.seoTitle.length <= 70);
  assert.ok(brief.seoDescription.length <= 160);
  assert.equal(brief.motionBeats.length, 3);
  assert.ok(brief.effectCraftPrompt.includes("1080x1920"));
  assert.equal(brief.adHooksAr.length, 3);

  console.log("  [PASS] 01. 9:16 Video Motion Beats, EffectCraft Prompt & SEO caps verified\n");
}

runTests().catch((err) => {
  console.error("Wave 4 test failed:", err);
  process.exit(1);
});

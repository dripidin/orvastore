import { type NextRequest, NextResponse } from "next/server";

import { buildCohesiveLandingBlueprint, sanitizeArchitectBlueprintFromModel } from "@/lib/ai/landing-architect";
import { verifyAdminSessionOrLocalDevDemo } from "@/lib/auth/admin-auth";
import type { ProductPageTemplateStyle } from "@/lib/repository/layout-types";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";
import { getAdminSettingsInternal } from "@/lib/settings/server";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!(await verifyAdminSessionOrLocalDevDemo(request))) {
    return NextResponse.json({ success: false, error: "Unauthorized: Admin session required" }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      productName?: string;
      subtitle?: string;
      priceDzd?: number;
      originalPriceDzd?: number | null;
      highlights?: string[];
      freeShippingBadge?: string | null;
      templateStyle?: ProductPageTemplateStyle;
      goal?: string;
    };

    const deterministic = buildCohesiveLandingBlueprint({
      productName: body.productName ?? "منتج ORVA",
      subtitle: body.subtitle,
      priceDzd: body.priceDzd,
      originalPriceDzd: body.originalPriceDzd,
      highlights: body.highlights,
      freeShippingBadge: body.freeShippingBadge,
      templateStyle: body.templateStyle,
      goal: body.goal,
    });

    const settings = await getAdminSettingsInternal().catch(() => null);
    if (!settings?.geminiAi?.enabled || !settings.geminiAi.apiKey) {
      return NextResponse.json({ success: true, blueprint: deterministic });
    }

    const model =
      settings.geminiAi.model && settings.geminiAi.model !== "auto" ? settings.geminiAi.model : "gemini-2.5-flash";

    const promptText = [
      "أنت مهندس تصميم صفحات هبوط التجارة الإلكترونية في الجزائر (COD).",
      "صمم صفحة متماسكة باستخدام هذه البلوكات المسموحة فقط:",
      "hero_offer, how_it_works, before_after, comparison_table, trust_guarantee, stock_scarcity, banner.",
      "وأقسام الصفحة المسموحة:",
      "gallery, orderForm, promoBanner, title, subtitle, specs, features, description, benefits, reviews, faq, relatedProducts (يجب إبقاء orderForm دائماً).",
      `المنتج: ${body.productName ?? "منتج ORVA"} | السعر: ${body.priceDzd ?? 0} د.ج | النمط: ${deterministic.templateStyle}`,
      body.subtitle ? `الوصف المختصر: ${body.subtitle}` : "",
      body.goal ? `هدف التاجر: ${body.goal}` : "",
      "أعد JSON فقط بالشكل: { recommendedGalleryBackground: 'default'|'pure_white', promoCountdownTextAr: string, designRationaleAr: string, desktopSectionOrder: string[], mobileSectionOrder: string[], landingBlocks: [{type,badgeAr,titleAr,bodyAr,ctaLabelAr,items,beforeLabelAr,afterLabelAr,beforePoints,afterPoints}], faqItems: [{question,answer}] }.",
    ]
      .filter(Boolean)
      .join("\n");

    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-goog-api-key": settings.geminiAi.apiKey,
          },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: promptText }] }],
            generationConfig: { temperature: 0.4, maxOutputTokens: 2000, responseMimeType: "application/json" },
          }),
          cache: "no-store",
          signal: AbortSignal.timeout(25_000),
        },
      );

      if (!response.ok) {
        return NextResponse.json({ success: true, blueprint: deterministic });
      }
      const resJson = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const raw = resJson.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? "")
        .join("")
        .trim();
      if (!raw) {
        return NextResponse.json({ success: true, blueprint: deterministic });
      }
      const parsed = JSON.parse(raw) as unknown;
      const blueprint = sanitizeArchitectBlueprintFromModel(parsed, deterministic);
      return NextResponse.json({ success: true, blueprint });
    } catch {
      return NextResponse.json({ success: true, blueprint: deterministic });
    }
  } catch (err: unknown) {
    console.error("[API /api/store-products/design-landing] Error:", err);
    return NextResponse.json(
      { success: false, error: safePublicErrorMessage(err, "تعذر تصميم الصفحة بالوكيل.") },
      { status: 400 },
    );
  }
}

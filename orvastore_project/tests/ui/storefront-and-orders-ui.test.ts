import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as unknown as { React: typeof React }).React = React;

import { StorefrontHeader } from "../../src/components/storefront/layout/storefront-header";
import { StorefrontFooter } from "../../src/components/storefront/layout/storefront-footer";
import { StickyMobileOrderBar } from "../../src/components/storefront/pack/sticky-mobile-order-bar";
import { PackFaq } from "../../src/components/storefront/pack/pack-faq";
import { buildProductPageJsonLd, buildStorefrontHomeJsonLd } from "../../src/lib/seo/storefront-schema";
import { sidebarItems } from "../../src/navigation/sidebar/sidebar-items";
import { STOREFRONT_PACKS } from "../../src/data/storefront-packs";
import { createDefaultLayoutConfig } from "../../src/lib/repository/layout-types";

async function runUiMarkupAndSeoSuite() {
  // 1. Navbar compact mobile sizing & aria landmark
  const headerHtml = renderToStaticMarkup(React.createElement(StorefrontHeader, { products: [] }));
  assert.ok(headerHtml.includes("size-8 sm:size-12"), "Navbar logo shrinks on small viewports");
  assert.ok(headerHtml.includes("text-base sm:text-2xl"), "Navbar store title shrinks on small viewports");
  assert.ok(headerHtml.includes("hidden sm:inline"), "PhoneBadge collapses hotline prefix on small viewports");
  assert.ok(headerHtml.includes("aria-label="), "Navbar includes accessible landmark");

  // 2. Footer responsiveness & semantic nav
  const footerHtml = renderToStaticMarkup(React.createElement(StorefrontFooter, { products: [] }));
  assert.ok(footerHtml.includes("overflow-x-clip"), "Footer guards horizontal overflow");
  assert.ok(footerHtml.includes('aria-label="باقات العتاد المتوفرة"'), "Footer links use semantic nav");

  // 3. Sticky mobile CTA bar with price
  const stickyHtml = renderToStaticMarkup(
    React.createElement(StickyMobileOrderBar, {
      priceDzd: 4950,
      originalPriceDzd: 6500,
      packName: "PACK1",
    }),
  );
  assert.ok(stickyHtml.includes("4"));
  assert.ok(stickyHtml.includes("950"));
  assert.ok(stickyHtml.includes("min-w-0 flex-1"), "Sticky mobile CTA wraps cleanly inside viewport");

  // 4. Pack FAQ updated 69-wilaya policy & aria-labelledby
  const faqHtml = renderToStaticMarkup(React.createElement(PackFaq));
  assert.ok(faqHtml.includes("69"), "FAQ reflects all 69 wilayas Stop-Desk support");
  assert.ok(faqHtml.includes('aria-labelledby="pack-faq-heading"'), "FAQ section has matching aria-labelledby");

  // 5. Product & Home Schema.org JSON-LD
  const sampleProduct = {
    id: "p-pack1",
    packId: "PACK1",
    slug: "pack1",
    route: "/pack1/",
    sku: "ORVA-PACK1",
    title: STOREFRONT_PACKS.PACK1.nameAr,
    subtitle: STOREFRONT_PACKS.PACK1.subtitleAr,
    description: STOREFRONT_PACKS.PACK1.descriptionAr,
    priceDzd: STOREFRONT_PACKS.PACK1.priceDzd,
    originalPriceDzd: STOREFRONT_PACKS.PACK1.originalPriceDzd,
    savingsDzd: STOREFRONT_PACKS.PACK1.savingsDzd,
    stockQuantity: 20,
    showOutOfStock: false,
    isFeatured: true,
    updatedAt: new Date().toISOString(),
    landing: STOREFRONT_PACKS.PACK1,
    layout: createDefaultLayoutConfig("pack1"),
  } as any;

  const homeSchema = buildStorefrontHomeJsonLd([sampleProduct]);
  assert.ok(homeSchema["@graph"].some((n: any) => n["@type"] === "FAQPage"));
  const prodSchema = buildProductPageJsonLd(sampleProduct);
  assert.ok(prodSchema["@graph"].some((n: any) => n["@type"] === "BreadcrumbList"));
  assert.ok(prodSchema["@graph"].some((n: any) => n["@type"] === "Product"));

  // 6. Storefront checkout secrecy & optional address source checks
  const checkoutFormSrc = fs.readFileSync(
    path.resolve(__dirname, "../../src/components/storefront/checkout/embedded-cod-order-form.tsx"),
    "utf8",
  );
  assert.equal(checkoutFormSrc.includes("شركة التوصيل:"), false, "Courier brand badge removed from customer checkout");
  assert.equal(/required=\{deliveryType === "DOMICILE"\}/.test(checkoutFormSrc), false, "Address is not required");

  // 7. OrderPushDialog cleanup check (no CourierDZ, no 27-provider dropdown, no quick config accordion)
  const pushDialogSrc = fs.readFileSync(
    path.resolve(__dirname, "../../src/app/(main)/dashboard/ecommerce/_components/order-push-dialog.tsx"),
    "utf8",
  );
  assert.equal(pushDialogSrc.includes("CourierDZ"), false, "CourierDZ branding removed from OrderPushDialog");
  assert.equal(pushDialogSrc.includes("COURIER_DZ_PROVIDERS"), false, "Unconfigured courier grid/select removed");
  assert.equal(pushDialogSrc.includes("showConfig"), false, "Quick credential accordion removed");

  // 7b. OrderDetailsDrawer fbclid truncation + product items customization check
  const drawerSrc = fs.readFileSync(
    path.resolve(__dirname, "../../src/app/(main)/dashboard/ecommerce/_components/order-details-drawer.tsx"),
    "utf8",
  );
  assert.ok(drawerSrc.includes("shortenLongToken(fbclid"), "fbclid uses shortened token display");
  assert.ok(drawerSrc.includes("تخصيص المنتجات"), "Order details includes customize products action");
  assert.ok(drawerSrc.includes("update_order_items"), "Order details persists product item edits");

  // 8. Sidebar & dedicated pages separation
  const group1 = sidebarItems[0].items;
  const overviewItem = group1.find((i) => i.id === "overview");
  const ordersItem = group1.find((i) => i.id === "orders");
  assert.equal(overviewItem && "url" in overviewItem ? overviewItem.url : undefined, "/dashboard/ecommerce");
  assert.equal(ordersItem && "url" in ordersItem ? ordersItem.url : undefined, "/dashboard/orders");

  const overviewSrc = fs.readFileSync(
    path.resolve(__dirname, "../../src/app/(main)/dashboard/ecommerce/_components/ecommerce-overview-shell.tsx"),
    "utf8",
  );
  assert.equal(overviewSrc.includes("<RecentOrders"), false, "Store Overview no longer embeds RecentOrders");

  const ordersPagePath = path.resolve(__dirname, "../../src/app/(main)/dashboard/orders/page.tsx");
  assert.equal(fs.existsSync(ordersPagePath), true, "Dedicated /dashboard/orders page exists");

  // 9. Global Antigravity skills validation
  const globalSkillsDir = "C:/Users/user/.agents/skills";
  for (const reqSkill of ["ponytail", "ponytail-review", "sp-executing-plans", "as-code-review-and-quality"]) {
    assert.equal(fs.existsSync(path.join(globalSkillsDir, reqSkill, "SKILL.md")), true, `${reqSkill} installed globally`);
  }

  console.log("  [PASS] All UI markup, SEO schema, secrecy, push-modal cleanup, route split, and global skills checks passed.");
}

runUiMarkupAndSeoSuite().catch((err) => {
  console.error(err);
  process.exit(1);
});

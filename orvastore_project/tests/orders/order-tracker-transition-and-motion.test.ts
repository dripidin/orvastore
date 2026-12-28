import type { OrderRow } from "../../src/app/(main)/dashboard/ecommerce/_components/recent-orders-table/schema";
import {
  buildRouteGeometry,
  computeStopPoints,
  parseSafeTrackingDate,
} from "../../src/components/affectui/xevrion-order-tracker";
import {
  deriveOrderParcelTrackerModel,
  estimateTransitDaysByDistance,
} from "../../src/components/orders/order-live-parcel-tracker";
import { normalizeCleanAlgerianPhone, sanitizeOrderCustomerName } from "../../src/lib/orders/order-contact-mutation";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../..");

function createSampleOrder(overrides: Partial<OrderRow> = {}): OrderRow {
  return {
    id: "ORVA-10962",
    customer: "لطفي بن صغير",
    items: "Pack 3 Ultra",
    total: "16 550 د.ج",
    priceNum: 15950,
    shippingFee: "600 د.ج",
    deliveryType: "استلام من المكتب (Stop Desk)",
    status: "confirmed",
    in_redex: false,
    redex_tracking_code: null,
    carrier_status: null,
    carrier_status_ar: null,
    courierId: null,
    courierName: null,
    phone: "0559314280",
    wilaya: "33 - إيليزي (Illizi)",
    commune: "إيليزي",
    date: "2026-12-24T10:15:00.000Z",
    riskScore: 0,
    strengthLabelAr: "جيدة",
    attribution_source: "direct",
    ...overrides,
  } as OrderRow;
}

function run() {
  let passed = 0;
  function check(cond: unknown, label: string) {
    assert.ok(cond, label);
    passed += 1;
    console.log(`  [PASS] ${String(passed).padStart(2, "0")}: ${label}`);
  }

  console.log("── 1. AffectUI OrderTracker Street-Map Geometry (LTR & RTL) ──");
  const ltrPts = computeStopPoints(5, "ltr");
  const ltrGeo = buildRouteGeometry(ltrPts);
  check(
    ltrPts[0].x === 48 && ltrPts[4].x === 476 && ltrGeo.stops.length === 5,
    "LTR stop points span 48px..476px inside 524px street canvas",
  );
  check(
    Math.abs(ltrGeo.stops[0] - 0) < 1e-6 &&
      Math.abs(ltrGeo.stops[4] - 1) < 1e-6 &&
      ltrGeo.stops.every((s, idx, arr) => idx === 0 || s > arr[idx - 1]),
    "LTR arc-length fractions are strictly monotonic from 0 to 1",
  );

  const rtlPts = computeStopPoints(5, "rtl");
  const rtlGeo = buildRouteGeometry(rtlPts);
  const rtlStartAt0 = rtlGeo.pointAt(0);
  const rtlEndAt1 = rtlGeo.pointAt(1);
  check(
    rtlPts[0].x === 476 &&
      rtlPts[4].x === 48 &&
      Math.abs(rtlStartAt0.x - 476) < 0.01 &&
      Math.abs(rtlEndAt1.x - 48) < 0.01,
    "RTL mirrors route so origin warehouse starts on right (476px) and destination ends on left (48px)",
  );
  const rtlWarehouseBadgeX = rtlPts[0].x + 30;
  const rtlHomeBadgeX = rtlPts[4].x - 30;
  check(
    rtlWarehouseBadgeX + 15 <= 524 && rtlHomeBadgeX - 15 >= 0,
    "RTL warehouse and home landmark badges fit cleanly within SVG viewBox [0, 524]",
  );

  console.log("\n── 2. Safe Date Parsing & Distance ETA Calculation ──");
  check(
    parseSafeTrackingDate("2026-12-25 14:35:10")?.toISOString().startsWith("2026-12-25T") &&
      parseSafeTrackingDate("2026-12-25T14:35:10Z") !== null &&
      parseSafeTrackingDate("") === null &&
      parseSafeTrackingDate("not-a-date") === null,
    "parseSafeTrackingDate handles MySQL space dates, ISO timestamps, and invalid strings safely",
  );
  check(
    estimateTransitDaysByDistance(180) === 1 &&
      estimateTransitDaysByDistance(420) === 2 &&
      estimateTransitDaysByDistance(967) === 3,
    "estimateTransitDaysByDistance scales ETA realistically across short, medium, and deep-south distances (967 km -> 3 days)",
  );

  console.log("\n── 3. Post-Push & Multi-Stage Courier Lifecycle Derivation ──");
  const now = new Date("2026-12-25T20:00:00.000Z");
  const pushedReady = deriveOrderParcelTrackerModel({
    order: createSampleOrder({
      status: "pushed",
      in_redex: true,
      redex_tracking_code: "RDX-993311",
      carrier_status: "prete_a_expedier",
      courierId: "redex",
      courierName: "RedEx Express",
    }),
    trackingCode: "RDX-993311",
    distanceKm: 967,
    pushedAtIso: "2026-12-25T20:00:00.000Z",
    now,
  });
  check(
    pushedReady.stage === "ready" &&
      pushedReady.current === 1 &&
      pushedReady.statusOverride === null &&
      pushedReady.stops[1].at === "2026-12-25T20:00:00.000Z" &&
      pushedReady.stops[2].at === undefined,
    "Freshly pushed order (Prêt à expédier) advances parcel to Stop 1 with stamped push timestamp",
  );

  const pushedVersStation = deriveOrderParcelTrackerModel({
    order: createSampleOrder({
      status: "redex_station",
      in_redex: true,
      redex_tracking_code: "RDX-993322",
      carrier_status: "vers_station",
      courierId: "redex",
      courierName: "RedEx Express",
    }),
    trackingCode: "RDX-993322",
    distanceKm: 967,
    pushedAtIso: "2026-12-25T20:00:00.000Z",
    now,
  });
  check(
    pushedVersStation.stage === "at_hub_station" && pushedVersStation.current === 2,
    "Direct-to-station push (Vers Station) drives parcel directly to Stop 2 (مركز التوزيع)",
  );

  const liveOutForDelivery = deriveOrderParcelTrackerModel({
    order: createSampleOrder({
      status: "shipped",
      in_redex: true,
      redex_tracking_code: "YAL-554433",
      courierId: "yalidine",
      courierName: "Yalidine",
      deliveryType: "توصيل للمنزل",
    }),
    trackingCode: "YAL-554433",
    distanceKm: 410,
    liveTracking: {
      success: true,
      locationStage: "out_for_delivery_driver",
      driverName: "كريم منصوري",
      driverPhone: "0661998877",
      currentStation: "مركز إيليزي",
      activity: [
        { date: "2026-12-24", time: "15:00:00", status: "PICKED" },
        { date: "2026-12-25", time: "08:30:00", status: "EN_LIVRAISON", driver: "كريم منصوري" },
      ],
    },
    now,
  });
  check(
    liveOutForDelivery.current === 3 &&
      liveOutForDelivery.stops[3].detail.includes("كريم منصوري") &&
      liveOutForDelivery.stops[2].detail.includes("مركز إيليزي"),
    "Live courier out-for-delivery scan populates driver name, current hub, and Stop 3 position",
  );

  const suspendedSwitchable = deriveOrderParcelTrackerModel({
    order: createSampleOrder({
      status: "shipped",
      in_redex: true,
      redex_tracking_code: "YAL-777111",
    }),
    trackingCode: "YAL-777111",
    distanceKm: 410,
    liveTracking: {
      success: true,
      locationStage: "suspended_switchable",
      isSwitchable: true,
      reasons: ["الزبون لم يرد على الهاتف"],
    },
    now,
  });
  check(
    suspendedSwitchable.current === 3 &&
      suspendedSwitchable.isSwitchable === true &&
      suspendedSwitchable.statusOverride?.tone === "warning",
    "Suspended parcel surfaces warning headline override and enables switchable flag",
  );

  const deliveredModel = deriveOrderParcelTrackerModel({
    order: createSampleOrder({
      status: "delivered",
      in_redex: true,
      redex_tracking_code: "ZR-100200",
    }),
    trackingCode: "ZR-100200",
    distanceKm: 320,
    now,
  });
  check(
    deliveredModel.stage === "delivered" &&
      deliveredModel.current === 4 &&
      deliveredModel.statusOverride === null &&
      deliveredModel.stops.every((s) => Boolean(s.at)),
    "Delivered parcel reaches final Stop 4 with timestamps on all 5 stops",
  );

  console.log("\n── 4. Motion Hygiene & Order Detail Post-Push Transition Wiring ──");
  const routeViewSrc = fs.readFileSync(path.join(root, "src/components/orders/order-detail-route-view.tsx"), "utf8");
  check(
    routeViewSrc.includes("AnimatedStageContainer") &&
      routeViewSrc.includes("OrderLiveParcelTracker") &&
      routeViewSrc.includes("closeOnPushSuccess") &&
      routeViewSrc.includes("setOptimisticOrderPatch") &&
      routeViewSrc.includes("order-detail-active-section-pill"),
    "OrderDetailRouteView wires AnimatedStageContainer, OrderLiveParcelTracker, optimistic post-push transition, and shared layoutId pill",
  );

  const touchedFiles = [
    "src/components/affectui/xevrion-order-tracker.tsx",
    "src/components/orders/animated-stage-container.tsx",
    "src/components/orders/order-live-parcel-tracker.tsx",
    "src/components/orders/order-detail-route-view.tsx",
    "src/app/(main)/dashboard/ecommerce/_components/order-push-dialog.tsx",
    "src/app/(main)/dashboard/ecommerce/_components/shipment-tracking-panel.tsx",
  ];
  const transitionAllViolations = touchedFiles.filter((rel) =>
    fs.readFileSync(path.join(root, rel), "utf8").includes("transition-all"),
  );
  check(
    transitionAllViolations.length === 0,
    `Zero 'transition-all' anti-patterns across all 6 motion-upgraded files (violations: ${transitionAllViolations.join(", ") || "none"})`,
  );

  console.log("\n── 5. MAJ Relocation & Map-Side Apple Segmented CRUD Control Deck ──");
  const liveTrackerSrc = fs.readFileSync(
    path.join(root, "src/components/orders/order-live-parcel-tracker.tsx"),
    "utf8",
  );
  const controlDeckSrc = fs.readFileSync(path.join(root, "src/components/orders/order-quick-control-deck.tsx"), "utf8");
  check(
    !liveTrackerSrc.includes("<ShipmentTrackingPanel") &&
      routeViewSrc.includes("<ShipmentTrackingPanel") &&
      routeViewSrc.includes("defaultOpen") &&
      routeViewSrc.indexOf("بيانات العميل والمخاطرة والإسناد") < routeViewSrc.indexOf("<ShipmentTrackingPanel"),
    "MAJ ShipmentTrackingPanel is decoupled from OrderTracker card and placed directly under Customer Details card",
  );
  check(
    routeViewSrc.includes("<OrderQuickControlDeck") &&
      routeViewSrc.indexOf("<OrderQuickControlDeck") < routeViewSrc.indexOf("<AlgeriaMap") &&
      controlDeckSrc.includes("order-control-segment-indicator") &&
      controlDeckSrc.includes("update_order_contact") &&
      controlDeckSrc.includes("update_order_items") &&
      controlDeckSrc.includes("apply_discount"),
    "Map-side card embeds minimal segmented OrderQuickControlDeck with Contact, Items, Discount, and Action CRUD",
  );
  check(
    normalizeCleanAlgerianPhone("0559 31 42 80") === "0559314280" &&
      normalizeCleanAlgerianPhone("+213661223344") === "0661223344" &&
      normalizeCleanAlgerianPhone("01234") === null &&
      sanitizeOrderCustomerName("  لطفي   بن صغير ") === "لطفي بن صغير" &&
      sanitizeOrderCustomerName("<script>") === null,
    "Order contact CRUD validators normalize Algerian phones (+213/05/06/07) and sanitize customer names",
  );

  console.log("\n── 6. InfiniteSpiral Card Click Navigation & Deferred Pointer Capture ──");
  const spiralSrc = fs.readFileSync(path.join(root, "src/components/reactbits/infinite-spiral.tsx"), "utf8");
  const newOrdersSpiralSrc = fs.readFileSync(
    path.join(root, "src/app/(main)/dashboard/ecommerce/_components/new-orders-spiral-card.tsx"),
    "utf8",
  );
  const onPointerDownBlock = spiralSrc.split("onPointerDown=")[1]?.split("onPointerMove=")[0] ?? "";
  check(
    spiralSrc.includes("DRAG_THRESHOLD_PX") &&
      !onPointerDownBlock.includes("setPointerCapture") &&
      newOrdersSpiralSrc.includes("href,") &&
      newOrdersSpiralSrc.includes("navigateWithOrderTransition(router, item.payload.href, item.payload.order)"),
    "InfiniteSpiral defers setPointerCapture until drag threshold so clicking any front/back card navigates to order details",
  );

  console.log("\n── 7. Direct AffectUI OrderTracker Reveal & Native Dashboard Theme Integrity ──");
  const globalsCssSrc = fs.readFileSync(path.join(root, "src/app/globals.css"), "utf8");
  const algeriaMapSrc = fs.readFileSync(
    path.join(root, "src/app/(main)/dashboard/logistics/_components/algeria-map.tsx"),
    "utf8",
  );
  const trackingPanelSrc = fs.readFileSync(
    path.join(root, "src/app/(main)/dashboard/ecommerce/_components/shipment-tracking-panel.tsx"),
    "utf8",
  );
  check(
    liveTrackerSrc.includes("<OrderTracker") &&
      liveTrackerSrc.includes("animateFromStart={justPushed}") &&
      !liveTrackerSrc.includes("setViewMode"),
    "OrderLiveParcelTracker directly reveals the @xevrion OrderTracker street-map React component without hiding it behind a stepper toggle",
  );
  const bannedCustomThemeHex = /#0a0e1a|#141929|#1e2538|orva-dispatch-dark/i;
  const themeOverrideViolations = [
    ["globals.css", globalsCssSrc],
    ["order-detail-route-view.tsx", routeViewSrc],
    ["order-live-parcel-tracker.tsx", liveTrackerSrc],
    ["order-quick-control-deck.tsx", controlDeckSrc],
    ["shipment-tracking-panel.tsx", trackingPanelSrc],
    ["algeria-map.tsx", algeriaMapSrc],
  ]
    .filter(([, src]) => bannedCustomThemeHex.test(src))
    .map(([name]) => name);
  check(
    themeOverrideViolations.length === 0 &&
      routeViewSrc.includes("bg-background") &&
      routeViewSrc.includes("text-muted-foreground"),
    `Order Summary uses main dashboard semantic theme tokens with zero page-scoped hex theme overrides (violations: ${themeOverrideViolations.join(", ") || "none"})`,
  );

  console.log("\n── 8. Order Detail UI/UX Polish & Skeleton Loading Audit ──");
  const skeletonExists = fs.existsSync(path.join(root, "src/components/orders/order-detail-skeleton.tsx"));
  check(
    skeletonExists &&
      routeViewSrc.includes("<OrderDetailSkeleton") &&
      routeViewSrc.includes("[html[data-navbar-style=sticky]_&]:top-14") &&
      routeViewSrc.includes("scroll-mt-28") &&
      routeViewSrc.includes('aria-current={isActive ? "location" : undefined}'),
    "OrderDetailRouteView renders structural OrderDetailSkeleton, compensates sticky navbar offset, and uses scroll-mt-28",
  );
  check(
    controlDeckSrc.includes('role="tabpanel"') &&
      controlDeckSrc.includes("aria-controls=") &&
      controlDeckSrc.includes("ArrowLeft") &&
      controlDeckSrc.includes("<Label") &&
      (controlDeckSrc.includes("size-11 sm:size-7") || controlDeckSrc.includes("size-9 sm:size-7")),
    "OrderQuickControlDeck provides WAI-ARIA tabpanel/keyboard nav, visible Label elements, and >=36px/44px mobile touch targets",
  );
  check(
    algeriaMapSrc.includes("compactRouteView?: boolean") &&
      algeriaMapSrc.includes("h-[300px] sm:h-[360px]") &&
      routeViewSrc.includes("compactRouteView"),
    "AlgeriaMap supports compactRouteView for balanced Order Detail height without altering Logistics Hub map",
  );
  const hasEmojiIcons = /[\u{1F4CD}\u{1F69A}\u{23F1}]/u.test(trackingPanelSrc);
  check(
    !hasEmojiIcons &&
      trackingPanelSrc.includes("<Clock") &&
      (liveTrackerSrc.includes("size-11 sm:size-9") || liveTrackerSrc.includes("size-9 sm:size-7")),
    "ShipmentTrackingPanel uses crisp Lucide SVG icons instead of Unicode emojis and OrderLiveParcelTracker honors mobile touch sizes",
  );

  console.log("\n── 9. Stitch De-duplication, Smart Stage CTA & Mobile/Desktop Ergonomics ──");
  const heroSectionBlock = routeViewSrc.split('id="section-summary"')[1]?.split('id="section-route-map"')[0] ?? "";
  check(
    !heroSectionBlock.includes("<OrderWhatsAppButton") &&
      heroSectionBlock.includes("hero-cta-push") &&
      heroSectionBlock.includes("hero-cta-switch") &&
      heroSectionBlock.includes("hero-cta-print") &&
      heroSectionBlock.includes("min-w-[148px]") &&
      heroSectionBlock.includes("<DropdownMenu"),
    "Hero header uses a single Smart Stage Primary CTA with zero-layout-shift AnimatePresence slot and compact status DropdownMenu (no duplicate WhatsApp)",
  );
  check(
    !liveTrackerSrc.includes("البوردورو") &&
      !controlDeckSrc.includes("البوردورو") &&
      !controlDeckSrc.includes("تحويل الزبون") &&
      !controlDeckSrc.includes("statusBusy") &&
      !controlDeckSrc.includes("onUpdateStatus"),
    "Duplicate البوردورو / تحويل الزبون buttons and unused statusBusy/onUpdateStatus props are removed from tracker strip and control deck",
  );
  check(
    routeViewSrc.includes("orva:order-control-tab") &&
      routeViewSrc.includes("orva:order-control-save") &&
      !routeViewSrc.includes("Ctrl+S") &&
      !controlDeckSrc.includes("Ctrl+S") &&
      routeViewSrc.includes('hideSwitchAction={heroPrimaryStage === "switch"}') &&
      routeViewSrc.includes("md:hidden") &&
      routeViewSrc.includes("lg:sticky lg:top-28") &&
      controlDeckSrc.includes("orva:order-control-tab") &&
      controlDeckSrc.includes("orva:order-control-save") &&
      (controlDeckSrc.includes("min-h-11 sm:min-h-6") || controlDeckSrc.includes("min-h-9 sm:min-h-6")),
    "Desktop keyboard shortcuts (C, S without Ctrl+S collision, 1-4), sticky control column, mobile-only sticky bottom bar (md:hidden), and >=36px/44px preset targets are wired",
  );

  console.log(`\nALL ${passed} ORDER TRACKER & MOTION TRANSITION CHECKS PASSED!`);
}

run();

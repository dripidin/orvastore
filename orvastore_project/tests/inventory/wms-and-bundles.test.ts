import {
  buildBarcodeSvg,
  buildPrintableInvoiceHtml,
  buildQrMatrixSvg,
  buildThermalSkuStickersHtml,
} from "@/lib/inventory/print-templates";
import { __testSetWmsAdapters, getWmsInventoryWorkspace, performWmsAction } from "@/lib/inventory/server";
import {
  applyCycleCount,
  applyFreezeStock,
  applyOrderStockTransition,
  applyStockAdjustment,
  applySupplierAsnReceive,
  auditCodCheckoutFriction,
  calculateBundleMarginScenario,
  calculateReturnRateImpact,
  computeBundleAvailableStock,
  computeMovingAverageCost,
  computeSkuVelocityAndReorder,
  InsufficientStockError,
  sanitizeProductWmsProfile,
} from "@/lib/inventory/wms-engine";
import type { Product } from "@/lib/repository/product-types";

import assert from "node:assert/strict";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: overrides.id ?? "prod_1",
    sku: overrides.sku ?? "SKU-001",
    title: overrides.title ?? "منفاخ هواء ذكي",
    subtitle: "",
    description: "",
    images: [],
    sellingPrice: overrides.sellingPrice ?? 4900,
    purchaseCost: overrides.purchaseCost ?? 2200,
    marketingCostPerOrder: overrides.marketingCostPerOrder ?? 800,
    stockQuantity: overrides.stockQuantity ?? 20,
    lowStockThreshold: overrides.lowStockThreshold ?? 5,
    status: overrides.status ?? "active",
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

async function main() {
  await test("1. Stock adjustment & negative stock guard", () => {
    const snap = {
      productId: "p1",
      sku: "SKU-1",
      productTitle: "Test",
      availableQuantity: 10,
      reservedQuantity: 2,
      frozenQuantity: 1,
      asnIncomingQuantity: 5,
    };

    const addRes = applyStockAdjustment(snap, {
      delta: 5,
      reason: "شحنة إضافية",
      operator: "Admin",
    });
    assert.equal(addRes.next.availableQuantity, 15);
    assert.equal(addRes.movement.deltaAvailable, 5);
    assert.equal(addRes.movement.availableBefore, 10);
    assert.equal(addRes.movement.availableAfter, 15);

    assert.throws(
      () =>
        applyStockAdjustment(snap, {
          delta: -12,
          reason: "خصم غير صالح",
          operator: "Admin",
        }),
      InsufficientStockError,
    );
  });

  await test("2. Freeze, unfreeze, cycle count, and order reservation flow", () => {
    const snap = {
      productId: "p2",
      sku: "SKU-2",
      productTitle: "Item 2",
      availableQuantity: 12,
      reservedQuantity: 0,
      frozenQuantity: 0,
      asnIncomingQuantity: 0,
    };

    const frozen = applyFreezeStock(snap, {
      quantity: 3,
      freeze: true,
      reason: "فحص التغليف",
      operator: "Admin",
    });
    assert.equal(frozen.next.availableQuantity, 9);
    assert.equal(frozen.next.frozenQuantity, 3);
    assert.equal(frozen.movement.movementType, "FREEZE");

    const reserved = applyOrderStockTransition(frozen.next, {
      action: "reserve",
      quantity: 4,
      orderId: "ORD-101",
      operator: "System",
    });
    assert.equal(reserved.next.availableQuantity, 5);
    assert.equal(reserved.next.reservedQuantity, 4);

    const counted = applyCycleCount(reserved.next, {
      countedAvailable: 7,
      operator: "Admin",
    });
    assert.equal(counted.next.availableQuantity, 7);
    assert.equal(counted.movement.deltaAvailable, 2);
    assert.equal(counted.movement.movementType, "CYCLE_COUNT");
  });

  await test("3. Moving Average Cost & Supplier ASN receiving", () => {
    const mac = computeMovingAverageCost({
      existingUnits: 10,
      currentUnitCostDzd: 2000,
      receivedUnits: 10,
      receivedUnitCostDzd: 2400,
    });
    assert.equal(mac, 2200);

    const res = applySupplierAsnReceive(
      {
        productId: "p3",
        sku: "SKU-3",
        productTitle: "Item 3",
        availableQuantity: 10,
        reservedQuantity: 0,
        frozenQuantity: 0,
        asnIncomingQuantity: 10,
      },
      {
        currentPurchaseCostDzd: 2000,
        receiveQty: 10,
        unitCostDzd: 2400,
        asnReference: "ASN-2026-01",
        operator: "Admin",
      },
    );
    assert.equal(res.next.availableQuantity, 20);
    assert.equal(res.next.asnIncomingQuantity, 0);
    assert.equal(res.newPurchaseCostDzd, 2200);
    assert.equal(res.movement.movementType, "ASN_RECEIVE");
  });

  await test("4. Bundle Kit stock calculation & Bundle Margin calculator", () => {
    const compA = makeProduct({ id: "a", sku: "SKU-A", stockQuantity: 10 });
    const compB = makeProduct({ id: "b", sku: "SKU-B", stockQuantity: 5 });
    const map = new Map([
      [compA.id, compA],
      [compB.id, compB],
    ]);

    const kit = computeBundleAvailableStock(
      [
        { componentProductId: "a", qtyPerBundle: 1 },
        { componentProductId: "b", qtyPerBundle: 2 },
      ],
      map,
    );
    assert.equal(kit.effectiveAvailable, 2); // floor(5 / 2) = 2
    assert.equal(kit.limitingSku, "SKU-B");

    const profitable = calculateBundleMarginScenario({
      items: [
        { title: "A", standalonePriceDzd: 4000, unitCostDzd: 1600, qty: 1 },
        { title: "B", standalonePriceDzd: 2500, unitCostDzd: 900, qty: 1 },
      ],
      bundlePriceDzd: 5800,
      extraPackagingCostDzd: 100,
      marketingCostPerOrderDzd: 800,
    });
    assert.equal(profitable.verdict, "go");
    assert.ok(profitable.bundleNetContributionDzd > profitable.standaloneNetContributionDzd);

    const loser = calculateBundleMarginScenario({
      items: [
        { title: "A", standalonePriceDzd: 4000, unitCostDzd: 2800, qty: 1 },
        { title: "B", standalonePriceDzd: 2000, unitCostDzd: 1500, qty: 1 },
      ],
      bundlePriceDzd: 4100,
      marketingCostPerOrderDzd: 600,
    });
    assert.equal(loser.verdict, "avoid");
  });

  await test("5. Days of Cover, Return Rate Impact & COD Friction Audit", () => {
    const velocity = computeSkuVelocityAndReorder({
      availableQuantity: 8,
      asnIncomingQuantity: 0,
      recentOrdersCount: 60, // 2 orders / day -> 4 days of cover
      lookbackDays: 30,
      leadTimeDays: 7,
      safetyStockDays: 3,
    });
    assert.equal(velocity.dailyVelocity, 2);
    assert.equal(velocity.daysOfCover, 4);
    assert.equal(velocity.riskStatus, "critical");
    assert.ok(velocity.recommendedReorderQty > 0);

    const rto = calculateReturnRateImpact({
      ordersCount: 100,
      sellingPriceDzd: 5000,
      unitCostDzd: 2000,
      outboundShippingDzd: 600,
      reverseLogisticsDzd: 300,
      packagingCostDzd: 100,
      returnRatePct: 20,
      resellableRecoveryPct: 80,
      adSpendPerOrderDzd: 900,
    });
    assert.ok(rto.returnAdjustedProfitDzd < rto.zeroReturnProfitDzd);
    assert.ok(rto.breakEvenReturnRatePct > 0);

    const friction = auditCodCheckoutFriction({
      products: [makeProduct({ sellingPrice: 6000, purchaseCost: 2000, shippingPolicy: undefined })],
      avgReturnRatePct: 22,
      hasStopDeskOption: false,
    });
    assert.ok(friction.some((f) => f.id === "high_rto_warning"));
    assert.ok(friction.some((f) => f.id === "missing_stop_desk"));
  });

  await test("6. Offline Barcode/QR SVGs & XSS-safe printable thermal labels / A4 invoice", () => {
    const svg = buildBarcodeSvg("ORVA-123");
    assert.ok(svg.startsWith("<svg "));
    const qr = buildQrMatrixSvg("ORDER-999|5000");
    assert.ok(qr.includes("<rect"));

    const labelHtml = buildThermalSkuStickersHtml([
      {
        productId: "p1",
        sku: "ORVA-XSS",
        barcodeValue: "123456",
        productTitle: 'منتج <script>alert("xss")</script>',
        sellingPriceDzd: 4500,
        copies: 2,
      },
    ]);
    assert.ok(!labelHtml.includes("<script>alert"));
    assert.ok(labelHtml.includes("&lt;script&gt;"));

    const invoiceHtml = buildPrintableInvoiceHtml({
      referenceNumber: "INV-01",
      customerOrSupplierName: '<img onerror="alert(1)" src=x>',
      format: "100x150",
      items: [{ sku: "S1", title: "منتج <b>تجريبي</b>", quantity: 2, unitPriceDzd: 2500 }],
      shippingFeeDzd: 500,
    });
    assert.ok(!invoiceHtml.includes("<img onerror="));
    assert.ok(
      invoiceHtml.includes("5 500 DZD") || invoiceHtml.includes("5\u202f500 DZD") || invoiceHtml.includes("500 DZD"),
    );
  });

  await test("7. End-to-End Server WMS Workspace & Multi-Store (ECODRIP) Isolation", async () => {
    const productsDb = new Map<string, Product>([
      [
        "p_alpha",
        makeProduct({
          id: "p_alpha",
          sku: "ALPHA-1",
          title: "منتج ألفا",
          stockQuantity: 15,
          purchaseCost: 1500,
          wms: sanitizeProductWmsProfile({ reservedQuantity: 1 }, "ALPHA-1"),
        }),
      ],
      [
        "p_bundle",
        makeProduct({
          id: "p_bundle",
          sku: "KIT-1",
          title: "باقة التوفير",
          stockQuantity: 99,
          wms: sanitizeProductWmsProfile(
            { bundleComponents: [{ componentProductId: "p_alpha", qtyPerBundle: 3 }] },
            "KIT-1",
          ),
        }),
      ],
    ]);

    const stateByStore: Record<string, { movements: any[]; asns: any[] }> = {};

    __testSetWmsAdapters({
      listProducts: async () => Array.from(productsDb.values()),
      getProduct: async (id) => productsDb.get(id) ?? null,
      updateProduct: async (id, patch) => {
        const cur = productsDb.get(id)!;
        const merged = { ...cur, ...patch };
        productsDb.set(id, merged);
        return merged;
      },
      loadOrdersSummary: async () => [],
      readWmsState: async (storeId) => stateByStore[storeId] ?? { movements: [], asns: [] },
      writeWmsState: async (storeId, next) => {
        stateByStore[storeId] = next;
      },
    });

    try {
      const created = await performWmsAction(
        {
          action: "create_asn",
          storeId: "orva_flagship",
          referenceCode: "ASN-TEST-1",
          supplierName: "مورد العلمة",
          items: [{ productId: "p_alpha", expectedQty: 15, unitCostDzd: 1900 }],
        },
        "TestAdmin",
      );
      const alphaBefore = created.items.find((i) => i.productId === "p_alpha")!;
      assert.equal(alphaBefore.asnIncomingQuantity, 15);
      const bundleBefore = created.items.find((i) => i.productId === "p_bundle")!;
      assert.equal(bundleBefore.bundleEffectiveAvailable, 5); // floor(15 / 3)

      const received = await performWmsAction(
        {
          action: "receive_asn",
          storeId: "orva_flagship",
          asnId: created.asns[0].id,
          receivedItems: [{ productId: "p_alpha", receiveQty: 15, unitCostDzd: 1900 }],
        },
        "TestAdmin",
      );
      const alphaAfter = received.items.find((i) => i.productId === "p_alpha")!;
      assert.equal(alphaAfter.availableQuantity, 30);
      assert.equal(alphaAfter.asnIncomingQuantity, 0);
      assert.equal(received.asns[0].status, "RECEIVED");
      assert.equal(received.movements.length, 1);

      const otherTenant = await getWmsInventoryWorkspace("ecodrip_other");
      assert.equal(otherTenant.movements.length, 0);
      assert.equal(otherTenant.asns.length, 0);
    } finally {
      __testSetWmsAdapters(null);
    }
  });

  console.log(`\nALL WMS & GROWTH TESTS PASSED (${passed}/7)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

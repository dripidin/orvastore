import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpFallbackPath = path.join(os.tmpdir(), `orva-conversion-test-${Date.now()}.json`);
process.env.ORVA_FALLBACK_ORDERS_PATH = tmpFallbackPath;

import { rerouteOrderAction } from "../../src/app/actions/reroute";
import { computeCampaignProfitability } from "../../src/lib/analytics/campaign-profitability";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import { executeRerouteOrder } from "../../src/lib/delivery/reroute-service";
import { fallbackOrdersStore, saveAllFallbackOrders } from "../../src/lib/orders-store";
import { normalizeOrvaOrder } from "../../src/lib/orva-api";

interface DbOrderRow {
  id: string;
  order_id: string;
  order_number: string;
  customer_name: string;
  customer_phone: string;
  wilaya_code: number;
  wilaya_name: string;
  commune_name: string;
  delivery_type: "DOMICILE" | "STOP_DESK";
  delivery_method: "DOMICILE" | "STOP_DESK";
  delivery_address: string;
  subtotal: number;
  delivery_fee: number;
  total: number;
  status: string;
  redex_tracking_code: string | null;
  tracking_code: string | null;
  tracking_number?: string | null;
  remarks: unknown[];
  metadata: Record<string, unknown>;
  created_at: string;
}

function createStatefulOrdersDbMock(initialRows: DbOrderRow[]) {
  const rows = initialRows.map((r) => structuredClone(r));
  const recordedOrderUpdates: Array<Record<string, unknown>> = [];
  const recordedDeliveriesUpdates: Array<{ patch: Record<string, unknown>; eqCol: string; eqVal: unknown }> = [];
  const state = { failNextOrderWrite: false };
  const mockProducts = [
    {
      id: "prod-catalog-1",
      name: "منشار كهربائي",
      name_fr: null,
      slug: "orva-saw",
      sku: "ORV-SAW",
      short_description: "وصف",
      description: "وصف كامل",
      base_price: 7500,
      original_price: 9000,
      status: "PUBLISHED",
      is_featured: true,
      stock_quantity: 10,
      metadata: {},
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  ];

  function matchOrFilter(row: DbOrderRow, filterExpr: string): boolean {
    if (!filterExpr) return true;
    const clauses = filterExpr.split(",");
    return clauses.some((clause) => {
      const m = clause.trim().match(/^([a-z0-9_]+)\.eq\.(.+)$/i);
      if (!m) return false;
      const [, col, val] = m;
      return String((row as unknown as Record<string, unknown>)[col] ?? "") === val;
    });
  }

  return {
    rows,
    recordedOrderUpdates,
    recordedDeliveriesUpdates,
    state,
    client: {
      from(table: string) {
        let mode: "select" | "update" | "insert" = "select";
        let patchData: Record<string, unknown> = {};
        let insertData: Record<string, unknown> = {};
        let orExpr = "";
        let eqCol = "";
        let eqVal: unknown;

        const builder = {
          select() {
            mode = "select";
            return builder;
          },
          update(patch: Record<string, unknown>) {
            mode = "update";
            patchData = patch;
            return builder;
          },
          insert(payload: Record<string, unknown>) {
            mode = "insert";
            insertData = payload;
            return builder;
          },
          or(expr: string) {
            orExpr = expr;
            return builder;
          },
          eq(col: string, val: unknown) {
            eqCol = col;
            eqVal = val;
            return builder;
          },
          order() {
            return builder;
          },
          in() {
            return builder;
          },
          limit() {
            return builder;
          },
          maybeSingle() {
            return builder.execute(true);
          },
          async execute(single = false) {
            if (table === "products") {
              return { data: single ? mockProducts[0] : mockProducts, error: null };
            }
            if (table === "deliveries" && mode === "update") {
              recordedDeliveriesUpdates.push({ patch: structuredClone(patchData), eqCol, eqVal });
              return { data: [], error: null };
            }
            if (table !== "orders") {
              return { data: single ? null : [], error: null };
            }
            const matched = rows.filter((r) => {
              if (eqCol && String((r as unknown as Record<string, unknown>)[eqCol]) !== String(eqVal)) return false;
              if (orExpr && !matchOrFilter(r, orExpr)) return false;
              return true;
            });

            if (mode === "select") {
              return { data: single ? (matched[0] ?? null) : matched, error: null };
            }
            if (mode === "update") {
              recordedOrderUpdates.push(structuredClone(patchData));
              if (state.failNextOrderWrite) {
                state.failNextOrderWrite = false;
                return {
                  data: null,
                  error: { code: "ER_LOCK_WAIT_TIMEOUT", message: "Simulated MySQL write failure" },
                };
              }
              for (const row of matched) {
                Object.assign(row, patchData);
              }
              return { data: matched, error: null };
            }
            if (mode === "insert") {
              if (state.failNextOrderWrite) {
                state.failNextOrderWrite = false;
                return { data: null, error: { code: "ER_DUP_ENTRY", message: "Simulated MySQL insert failure" } };
              }
              const created: DbOrderRow = {
                id: String(insertData.id || `uuid-${rows.length + 1}`),
                order_id: String(insertData.order_id || ""),
                order_number: String(insertData.order_number || ""),
                customer_name: String(insertData.customer_name || ""),
                customer_phone: String(insertData.customer_phone || ""),
                wilaya_code: Number(insertData.wilaya_code || 16),
                wilaya_name: String(insertData.wilaya_name || ""),
                commune_name: String(insertData.commune_name || ""),
                delivery_type: (insertData.delivery_type as "DOMICILE" | "STOP_DESK") || "DOMICILE",
                delivery_method: (insertData.delivery_method as "DOMICILE" | "STOP_DESK") || "DOMICILE",
                delivery_address: String(insertData.delivery_address || ""),
                subtotal: Number(insertData.subtotal || 0),
                delivery_fee: Number(insertData.delivery_fee || 0),
                total: Number(insertData.total || 0),
                status: String(insertData.status || "PENDING"),
                redex_tracking_code: null,
                tracking_code: null,
                remarks: [],
                metadata: (insertData.metadata as Record<string, unknown>) || {},
                created_at: new Date().toISOString(),
              };
              rows.push(created);
              return { data: single ? created : [created], error: null };
            }
            return { data: null, error: null };
          },
          // biome-ignore lint/suspicious/noThenProperty: chainable promise mock
          then(resolve: (v: { data: unknown; error: unknown }) => unknown) {
            return builder.execute(false).then(resolve);
          },
        };
        return builder;
      },
    },
  };
}

async function run() {
  console.log("Running DB Order Conversion & Profitability Exclusion Verification...");
  saveAllFallbackOrders([]);
  fallbackOrdersStore.length = 0;

  const mockDb = createStatefulOrdersDbMock([
    {
      id: "11111111-1111-4111-8111-111111111111",
      order_id: "ORV-DB-SRC-001",
      order_number: "ORV-DB-SRC-001",
      customer_name: "زبون أول ملغى",
      customer_phone: "0550112233",
      wilaya_code: 16,
      wilaya_name: "الجزائر",
      commune_name: "باب الزوار",
      delivery_type: "DOMICILE",
      delivery_method: "DOMICILE",
      delivery_address: "حي 5 جويلية",
      subtotal: 4950,
      delivery_fee: 600,
      total: 5550,
      status: "SHIPPED",
      redex_tracking_code: "MOCK-RDX-778899",
      tracking_code: "MOCK-RDX-778899",
      remarks: [],
      metadata: {
        fbclid: "IwAR_KeepOriginalAttribution_123",
        utm_campaign: "ramadan_tools",
      },
      created_at: "2026-12-06T10:00:00.000Z",
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      order_id: "ORV-DB-TARGET-002",
      order_number: "ORV-DB-TARGET-002",
      customer_name: "زبون ثانٍ مؤكد",
      customer_phone: "0661445566",
      wilaya_code: 31,
      wilaya_name: "وهران",
      commune_name: "وهران",
      delivery_type: "STOP_DESK",
      delivery_method: "STOP_DESK",
      delivery_address: "مكتب وهران",
      subtotal: 4950,
      delivery_fee: 400,
      total: 5350,
      status: "CONFIRMED",
      redex_tracking_code: null,
      tracking_code: null,
      remarks: [],
      metadata: {
        utm_campaign: "oran_retargeting",
      },
      created_at: "2026-12-06T11:00:00.000Z",
    },
    {
      id: "33333333-3333-4333-8333-333333333333",
      order_id: "ORV-DB-STAFF-003",
      order_number: "ORV-DB-STAFF-003",
      customer_name: "زبون قيد التأكيد",
      customer_phone: "0770123456",
      wilaya_code: 16,
      wilaya_name: "الجزائر",
      commune_name: "حيدرة",
      delivery_type: "DOMICILE",
      delivery_method: "DOMICILE",
      delivery_address: "شارع 1",
      subtotal: 4950,
      delivery_fee: 500,
      total: 5450,
      status: "PENDING",
      redex_tracking_code: null,
      tracking_code: null,
      remarks: [],
      metadata: {},
      created_at: "2026-12-06T12:00:00.000Z",
    },
  ]);

  __testSetDatabaseClient(mockDb.client as any);

  try {
    // 1. Convert DB source order -> DB target order while fallbackOrdersStore is 100% empty
    assert.equal(fallbackOrdersStore.length, 0, "fallbackOrdersStore must start empty");

    // 1a. Quantity > 2 without weightConfirmed must fail validation
    await assert.rejects(
      () =>
        rerouteOrderAction({
          orderId: "ORV-DB-SRC-001",
          newCustomerName: "زبون ثانٍ مؤكد",
          newCustomerPhone: "0661445566",
          newWilayaCode: 31,
          newWilayaName: "وهران",
          newCommuneName: "وهران",
          newDeliveryType: "STOP_DESK",
          newDeliveryAddress: "مكتب وهران",
          reason: "تحويل طرد مشحون إلى طلبية مؤكدة",
          operator: "Admin QA",
          shippedOverrideConfirmed: true,
          targetOrderId: "ORV-DB-TARGET-002",
          items: [{ productName: "Pack Pro", quantity: 3, unitPrice: 4950 }],
        }),
      /يلزم إدخال الوزن/,
    );

    // 1b. Valid DB order-to-order conversion with weightKg = 5 (2kg above 3kg threshold -> +200 DZD)
    const convRes = await rerouteOrderAction({
      orderId: "ORV-DB-SRC-001",
      newCustomerName: "زبون ثانٍ مؤكد",
      newCustomerPhone: "0661445566",
      newWilayaCode: 31,
      newWilayaName: "وهران",
      newCommuneName: "وهران",
      newDeliveryType: "STOP_DESK",
      newDeliveryAddress: "مكتب وهران",
      reason: "تحويل طرد مشحون إلى طلبية مؤكدة",
      operator: "Admin QA",
      shippedOverrideConfirmed: true,
      targetOrderId: "ORV-DB-TARGET-002",
      weightKg: 5,
      weightConfirmed: true,
      discountDzd: 350,
      items: [{ productName: "Pack Pro", quantity: 3, unitPrice: 2000 }],
    });

    assert.equal(convRes.success, true);
    assert.equal(convRes.orderId, "ORV-DB-TARGET-002");

    const updatedSrc = mockDb.rows.find((r) => r.order_id === "ORV-DB-SRC-001")!;
    const updatedTarget = mockDb.rows.find((r) => r.order_id === "ORV-DB-TARGET-002")!;

    assert.equal(updatedSrc.metadata.conversionArchived, true, "Source order marked conversionArchived");
    assert.equal(
      updatedSrc.metadata.fbclid,
      "IwAR_KeepOriginalAttribution_123",
      "Source order preserved original fbclid metadata",
    );
    assert.equal(updatedSrc.redex_tracking_code, null, "Tracking stripped from archived source order");

    assert.equal(updatedTarget.redex_tracking_code, "MOCK-RDX-778899", "Target order inherited parcel tracking");
    assert.equal(updatedTarget.metadata.utm_campaign, "oran_retargeting", "Target order preserved its utm_campaign");
    assert.equal(updatedTarget.metadata.inheritedTrackingFrom, "ORV-DB-SRC-001");

    // 2. Child-order fallback path still works when targetOrderId is omitted
    const childRes = await rerouteOrderAction({
      orderId: "ORV-DB-TARGET-002",
      newCustomerName: "زبون جديد بالهاتف",
      newCustomerPhone: "0770334455",
      newWilayaCode: 25,
      newWilayaName: "قسنطينة",
      newCommuneName: "الخروب",
      newDeliveryType: "DOMICILE",
      newDeliveryAddress: "حي الزهور",
      reason: "تحويل لزبون جديد عبر الهاتف",
      operator: "Admin QA",
      shippedOverrideConfirmed: true,
    });
    assert.equal(childRes.success, true);
    assert.ok(childRes.orderId.startsWith("REROUTE-ORV-DB-TARGET-002-"));

    // 3. Campaign Profitability excludes conversionArchived orders from double-counting
    const normalizedOrders = mockDb.rows
      .map((r) => normalizeOrvaOrder(r))
      .filter((o): o is NonNullable<typeof o> => Boolean(o));
    const profRows = computeCampaignProfitability(normalizedOrders);
    const totalCountedOrders = profRows.reduce((sum, row) => sum + row.totalOrders, 0);
    assert.equal(
      totalCountedOrders,
      mockDb.rows.filter((r) => !r.metadata.conversionArchived).length,
      "conversionArchived order must be excluded from profitability totals",
    );

    // 4. Bugbot & Staff Scope Hardening checks
    for (const patch of mockDb.recordedOrderUpdates) {
      assert.equal(
        "tracking_number" in patch,
        false,
        "orders.update() must NEVER include non-existent tracking_number column",
      );
    }
    assert.ok(
      mockDb.recordedDeliveriesUpdates.some(
        (d) =>
          d.eqCol === "tracking_number" && d.eqVal === "MOCK-RDX-778899" && d.patch.order_id === "ORV-DB-TARGET-002",
      ),
      "deliveries.update() must re-associate tracking_number to target order_id",
    );

    // 4a. Staff cannot use shippedOverrideConfirmed or reroute a SHIPPED/archived/unknown order
    await assert.rejects(
      () =>
        executeRerouteOrder(
          {
            orderId: "ORV-DB-STAFF-003",
            newCustomerName: "زبون محول",
            newCustomerPhone: "0550778899",
            newWilayaCode: 16,
            newWilayaName: "الجزائر",
            newCommuneName: "حيدرة",
            newDeliveryType: "DOMICILE",
            reason: "تجربة تجاوز شحن",
            operator: "Staff:sara",
            shippedOverrideConfirmed: true,
          },
          { callerRole: "staff" },
        ),
      /لا يمكن للمؤكد/,
    );

    await assert.rejects(
      () =>
        executeRerouteOrder(
          {
            orderId: "ORV-NONEXISTENT-999",
            newCustomerName: "زبون وهمي",
            newCustomerPhone: "0550778899",
            newWilayaCode: 16,
            newWilayaName: "الجزائر",
            newCommuneName: "حيدرة",
            newDeliveryType: "DOMICILE",
            reason: "طلبية غير موجودة",
            operator: "Staff:sara",
            shippedOverrideConfirmed: false,
          },
          { callerRole: "staff" },
        ),
      /غير موجودة|غير متاحة/,
    );

    // 4b. Staff cannot set targetOrderId
    await assert.rejects(
      () =>
        executeRerouteOrder(
          {
            orderId: "ORV-DB-STAFF-003",
            newCustomerName: "زبون محول",
            newCustomerPhone: "0550778899",
            newWilayaCode: 16,
            newWilayaName: "الجزائر",
            newCommuneName: "حيدرة",
            newDeliveryType: "DOMICILE",
            reason: "محاولة ربط بطلبية موجودة",
            operator: "Staff:sara",
            shippedOverrideConfirmed: false,
            targetOrderId: "ORV-DB-TARGET-002",
          },
          { callerRole: "staff" },
        ),
      /للإدارة فقط/,
    );

    // 4c. Staff tampered discountDzd (> 30% of subtotal) is rejected
    await assert.rejects(
      () =>
        executeRerouteOrder(
          {
            orderId: "ORV-DB-STAFF-003",
            newCustomerName: "زبون محول",
            newCustomerPhone: "0550778899",
            newWilayaCode: 16,
            newWilayaName: "الجزائر",
            newCommuneName: "حيدرة",
            newDeliveryType: "DOMICILE",
            reason: "خصم مبالغ فيه",
            operator: "Staff:sara",
            shippedOverrideConfirmed: false,
            discountDzd: 3000,
            items: [{ productId: "prod-catalog-1", productName: "منشار كهربائي", quantity: 1, unitPrice: 7500 }],
          },
          { callerRole: "staff" },
        ),
      /الخصم/,
    );

    // 4d. Staff tampered unitPrice (1 DZD) is overridden by authoritative catalog price (7500 DZD)
    const staffPricedRes = await executeRerouteOrder(
      {
        orderId: "ORV-DB-STAFF-003",
        newCustomerName: "زبون بالسعر الرسمي",
        newCustomerPhone: "0550778899",
        newWilayaCode: 16,
        newWilayaName: "الجزائر",
        newCommuneName: "حيدرة",
        newDeliveryType: "DOMICILE",
        reason: "تعديل المنتج عبر الكتالوج",
        operator: "Staff:sara",
        shippedOverrideConfirmed: false,
        items: [{ productId: "prod-catalog-1", productName: "منشار كهربائي", quantity: 1, unitPrice: 1 }],
      },
      { callerRole: "staff" },
    );
    assert.equal(staffPricedRes.success, true);
    assert.equal(staffPricedRes.updatedTotal, 7500 + staffPricedRes.updatedShippingFee);

    // 4e. DB write error must NOT be silently swallowed and must NOT mutate fallbackOrdersStore
    const fbCountBeforeFail = fallbackOrdersStore.length;
    mockDb.state.failNextOrderWrite = true;
    await assert.rejects(
      () =>
        rerouteOrderAction({
          orderId: "ORV-DB-STAFF-003",
          newCustomerName: "زبون فشل قاعدة البيانات",
          newCustomerPhone: "0550112299",
          newWilayaCode: 16,
          newWilayaName: "الجزائر",
          newCommuneName: "حيدرة",
          newDeliveryType: "DOMICILE",
          reason: "اختبار خطأ MySQL",
          operator: "Admin QA",
          shippedOverrideConfirmed: false,
        }),
      /Simulated MySQL write failure|فشل تحديث/,
    );
    assert.equal(
      fallbackOrdersStore.length,
      fbCountBeforeFail,
      "fallbackOrdersStore must not be mutated when DB write fails",
    );

    // 5. Verify bundled src/data/fallback-orders.json remained 100% clean ("[]\n")
    const repoFallbackFile = path.resolve(__dirname, "../../src/data/fallback-orders.json");
    const rawRepoFallback = fs.readFileSync(repoFallbackFile, "utf8").trim();
    assert.equal(rawRepoFallback, "[]", "Bundled src/data/fallback-orders.json must remain empty []");

    console.log(
      "  [PASS] All DB order conversion, metadata preservation, child reroute, and profitability checks passed.",
    );
  } finally {
    __testResetDatabaseInstance();
    if (fs.existsSync(tmpFallbackPath)) fs.unlinkSync(tmpFallbackPath);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

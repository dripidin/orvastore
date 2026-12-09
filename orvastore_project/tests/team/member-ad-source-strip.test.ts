import assert from "node:assert/strict";

import { jsonContainsAdSourceKey, stripAdSourceFields, stripMetaAdFields } from "../../src/lib/team/confirmation-payout";
import { filterManagementScope, toStaffManagementRawOrder } from "../../src/lib/team/staff-management-dto";

import {
  workspaceOrdersApi,
  workspaceReconciliationUrl,
  workspaceSpamsListUrl,
} from "../../src/lib/workspace/workspace-api";

const BANNED = [
  "fbclid",
  "fb_campaign_id",
  "fbCampaignId",
  "fb_adset_id",
  "fbAdsetId",
  "fb_ad_id",
  "fbAdId",
  "utm_campaign",
  "utmCampaign",
  "attribution",
  "attribution_source",
  "attributionSource",
  "ttclid",
  "ttp",
] as const;

function assertNoBannedKeys(value: unknown, path = "$"): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoBannedKeys(item, `${path}[${index}]`));
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    assert.equal(BANNED.includes(key as (typeof BANNED)[number]), false, `banned key at ${path}.${key}`);
    assertNoBannedKeys(nested, `${path}.${key}`);
  }
}

const dirty = {
  orderNumber: "ORV-99",
  status: "PENDING",
  fbclid: "abc",
  fb_campaign_id: "camp",
  fbCampaignId: "campCamel",
  ttclid: "tt-1",
  ttp: "cookie",
  attribution_source: "meta",
  attributionSource: "tiktok",
  attribution: { fbclid: "nested-click", utm_campaign: "summer" },
  remarks: [
    { event: "NOTE", text: "ok", fbclid: "in-remark", ttclid: "in-remark-tt" },
    { metadata: { utm_campaign: "hidden", keep: true } },
  ],
  metadata: {
    orderDiscount: { amountDzd: 50 },
    fb_adset_id: "adset",
    fb_ad_id: "ad",
  },
  rawOrder: {
    phone: "0550000000",
    attribution_source: "tiktok",
  },
};

const stripped = stripAdSourceFields(dirty);
assert.equal(stripped.orderNumber, "ORV-99");
assert.equal(stripped.status, "PENDING");
assert.equal((stripped.metadata as { orderDiscount: { amountDzd: number } }).orderDiscount.amountDzd, 50);
assert.equal((stripped.remarks as { event: string }[])[0].event, "NOTE");
assert.equal((stripped.remarks as { metadata: { keep: boolean } }[])[1].metadata.keep, true);
assert.equal((stripped.rawOrder as { phone: string }).phone, "0550000000");
assertNoBannedKeys(stripped);

const json = JSON.stringify(stripped);
for (const key of BANNED) {
  assert.equal(json.includes(`"${key}"`), false, `serialized JSON still contains ${key}`);
}

const alias = stripMetaAdFields({
  orderNumber: "ORV-1",
  fbclid: "x",
  remarks: [{ utm_campaign: "y", note: "keep" }],
});
assert.equal(alias.orderNumber, "ORV-1");
assert.equal((alias.remarks as { note: string }[])[0].note, "keep");
assertNoBannedKeys(alias);

const mapped = toStaffManagementRawOrder({
  id: "uuid-1",
  orderNumber: "ORV-99",
  customerName: "Ahmed",
  phone: "0550000000",
  wilaya: "Alger",
  commune: "Bab Ezzouar",
  deliveryType: "DOMICILE",
  productName: "Pack",
  quantity: 1,
  productPrice: 4000,
  shippingFee: 500,
  totalPayable: 4500,
  status: "PENDING",
  createdAt: "2026-12-07T00:00:00.000Z",
  trackingCode: "RDX-1",
  courierId: "redex",
  courierName: "Redex",
  carrierStatus: "en_preparation",
  carrierStatusAr: "قيد التجهيز",
  remarks: dirty.remarks,
  isSpam: false,
  archived: false,
});
assert.equal(mapped.orderId, "ORV-99");
assert.equal(mapped.fullName, "Ahmed");
assert.equal(jsonContainsAdSourceKey(mapped), false);
assertNoBannedKeys(mapped);

const scoped = filterManagementScope(
  [
    { orderId: "a", is_spam: false, conversionArchived: false },
    { orderId: "b", is_spam: true, conversionArchived: false },
    { orderId: "c", is_spam: false, conversionArchived: true },
  ],
  "active",
);
assert.deepEqual(
  scoped.map((row) => row.orderId),
  ["a"],
);

const staffGetJson = stripAdSourceFields({
  success: true,
  data: [
    toStaffManagementRawOrder({
      id: "uuid-2",
      orderNumber: "ORV-100",
      customerName: "Sara",
      phone: "0551111111",
      wilaya: "Alger",
      commune: "Hydra",
      deliveryType: "DOMICILE",
      productName: "Pack",
      quantity: 1,
      productPrice: 4000,
      shippingFee: 500,
      totalPayable: 4500,
      status: "PENDING",
      createdAt: "2026-12-07T00:00:00.000Z",
      trackingCode: "RDX-2",
      courierId: "redex",
      courierName: "Redex",
      carrierStatus: "en_preparation",
      carrierStatusAr: "قيد التجهيز",
      remarks: [{ event: "NOTE", fbclid: "x", ttclid: "y", utm_campaign: "z", text: "keep" }],
      isSpam: false,
      archived: false,
      phoneRevealed: false,
    }),
  ],
  orders: dirty,
});
assert.equal(jsonContainsAdSourceKey(staffGetJson), false);
assertNoBannedKeys(staffGetJson);
assert.equal((staffGetJson.data as { remarks: { text: string }[] }[])[0].remarks[0].text, "keep");

assert.equal(workspaceOrdersApi("member"), "/api/confirm-desk/orders");
assert.equal(workspaceSpamsListUrl("member"), "/api/confirm-desk/spams");
assert.equal(workspaceReconciliationUrl("member"), "/api/confirm-desk/reconciliation");
assert.equal(workspaceOrdersApi("member").includes("/api/delivery"), false);
assert.equal(workspaceSpamsListUrl("member").includes("/api/risk"), false);
assert.equal(workspaceReconciliationUrl("member").startsWith("/api/reconciliation"), false);
assert.equal(workspaceOrdersApi("admin"), "/api/delivery");
assert.equal(workspaceSpamsListUrl("admin"), "/api/risk/spams");

console.log("member ad-source strip ok");

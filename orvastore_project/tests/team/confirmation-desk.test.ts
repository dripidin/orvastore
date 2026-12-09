import { canonicalizeTeamPath, safeTeamNext } from "../../src/app/confirm-desk/_components/team-next-path";
import { isTeamNavActive, TEAM_SIGNED_IN_NAV } from "../../src/app/confirm-desk/_data/nav";
import { normalizeOrderItemsPayload, recalculateOrderTotalsWithItems } from "../../src/lib/order-items";
import {
  confirmationPayout,
  DEFAULT_CONFIRMATION_PAYOUT_DZD,
  filterStaffQueueScope,
  jsonContainsAdSourceKey,
  stripAdSourceFields,
} from "../../src/lib/team/confirmation-payout";
import {
  allowedStaffDiscountPercents,
  discountDzdFromPercent,
  percentFromDiscountDzd,
  resolveStaffDiscountChoice,
  STAFF_DISCOUNT_BASE_DZD,
} from "../../src/lib/team/staff-discount";
import {
  countUnreadByMember,
  countUnreadMessages,
  findNewInbound,
  inboundFrom,
  previewTeamChatBody,
} from "../../src/lib/team/team-chat-notify";
import assert from "node:assert/strict";

assert.equal(DEFAULT_CONFIRMATION_PAYOUT_DZD, 100);

const oneDelivered = confirmationPayout(100, [{ status: "DELIVERED" }, { status: "PENDING" }]);
assert.equal(oneDelivered.deliveredCount, 1);
assert.equal(oneDelivered.openCount, 1);
assert.equal(oneDelivered.payoutDzd, 100);

const twoDelivered = confirmationPayout(100, [{ status: "delivered" }, { status: "DELIVERED" }]);
assert.equal(twoDelivered.payoutDzd, 200);
assert.equal(twoDelivered.openCount, 0);

const spamOnly = filterStaffQueueScope(
  [
    { id: "a", isSpam: false, archived: false },
    { id: "b", isSpam: true, archived: false },
    { id: "c", isSpam: true, archived: true },
  ],
  "spam",
);
assert.deepEqual(
  spamOnly.map((order) => order.id),
  ["b"],
);

const activeOnly = filterStaffQueueScope(
  [
    { id: "a", isSpam: false, archived: false },
    { id: "b", isSpam: true, archived: false },
  ],
  "active",
);
assert.deepEqual(
  activeOnly.map((order) => order.id),
  ["a"],
);

const staffReply = {
  orderNumber: "ORV-1",
  status: "DELIVERED",
  trackingCode: "RDX-1",
  carrierStatus: "livred",
  isSpam: true,
};
const serialized = JSON.stringify(staffReply);
assert.equal(serialized.includes("fbclid"), false);
assert.equal(serialized.includes("fb_campaign_id"), false);

const nestedGet = stripAdSourceFields({
  success: true,
  data: [
    {
      orderId: "ORV-1",
      remarks: [{ fbclid: "click", ttclid: "tt", utm_campaign: "summer", note: "ok" }],
    },
  ],
});
assert.equal(jsonContainsAdSourceKey(nestedGet), false);
assert.equal((nestedGet.data as { remarks: { note: string }[] }[])[0].remarks[0].note, "ok");

assert.equal(isTeamNavActive("/confirm-desk/orders", "/confirm-desk/orders"), true);
assert.equal(isTeamNavActive("/confirm-desk/delivery", "/confirm-desk/logistics"), true);
assert.equal(isTeamNavActive("/confirm-desk/spams", "/confirm-desk/orders"), false);
assert.equal(canonicalizeTeamPath("/confirm-desk/delivery/"), "/confirm-desk/logistics");
assert.equal(safeTeamNext("/confirm-desk/delivery"), "/confirm-desk/logistics");
assert.deepEqual(
  TEAM_SIGNED_IN_NAV[0]?.items.map((item) => item.title),
  ["Overview", "الطلبيات", "السبام", "المطابقة", "اللوجستيك", "Account"],
);

assert.equal(STAFF_DISCOUNT_BASE_DZD, 800);
assert.equal(discountDzdFromPercent(10), 800);
assert.equal(discountDzdFromPercent(5), 400);
assert.deepEqual(allowedStaffDiscountPercents(10), [5, 10]);
assert.deepEqual(allowedStaffDiscountPercents(5), [5]);
assert.deepEqual(allowedStaffDiscountPercents(0), []);
assert.equal(resolveStaffDiscountChoice(5, 10).dzd, 400);
assert.equal(resolveStaffDiscountChoice(10, 10).dzd, 800);
assert.equal(resolveStaffDiscountChoice(0, 10).dzd, 0);
assert.equal(resolveStaffDiscountChoice(0, 0).dzd, 0);
const noDiscountTotals = recalculateOrderTotalsWithItems({
  subtotalDzd: 2500,
  shippingFeeDzd: 400,
  discountDzd: 0,
});
assert.equal(noDiscountTotals.discountDzd, 0);
assert.equal(noDiscountTotals.finalTotalDzd, 2900);
const tenPercentTotals = recalculateOrderTotalsWithItems({
  subtotalDzd: 2500,
  shippingFeeDzd: 400,
  discountDzd: 800,
});
assert.equal(tenPercentTotals.finalTotalDzd, 2100);
const clearedTotals = recalculateOrderTotalsWithItems({
  subtotalDzd: 2500,
  shippingFeeDzd: 400,
  discountDzd: 0,
});
assert.equal(clearedTotals.finalTotalDzd, 2900);
assert.equal(percentFromDiscountDzd(800), 10);
assert.equal(percentFromDiscountDzd(400), 5);
assert.equal(percentFromDiscountDzd(0), 0);
try {
  resolveStaffDiscountChoice(10, 5);
  assert.fail("10% should be blocked when cap is 5%");
} catch (err) {
  assert.equal(err instanceof Error, true);
}

const priced = confirmationPayout(100, [{ status: "DELIVERED" }]);
assert.equal(priced.payoutDzd > 0, true);

const items = normalizeOrderItemsPayload([{ productName: "منتج", quantity: 3, unitPrice: 1000 }]);
assert.equal(items.subtotalDzd, 3000);
const clamped = recalculateOrderTotalsWithItems({
  subtotalDzd: items.subtotalDzd,
  shippingFeeDzd: 500,
  discountDzd: 99999,
});
assert.ok(clamped.finalTotalDzd >= 1);
assert.ok(clamped.discountDzd < clamped.originalTotalDzd);

assert.equal(inboundFrom("admin"), "member");
assert.equal(inboundFrom("member"), "admin");
assert.equal(previewTeamChatBody("hello"), "hello");
assert.equal(previewTeamChatBody("x".repeat(90)).endsWith("…"), true);

const chatMessages = [
  { id: "1", memberId: "a", from: "member" as const, body: "hi", createdAt: "2026-01-01T00:00:00.000Z" },
  { id: "2", memberId: "a", from: "admin" as const, body: "ok", createdAt: "2026-01-01T00:01:00.000Z" },
  { id: "3", memberId: "b", from: "member" as const, body: "yo", createdAt: "2026-01-01T00:02:00.000Z" },
];
assert.deepEqual(countUnreadByMember(chatMessages, { a: "2026-01-01T00:00:00.000Z" }), { b: 1 });
assert.equal(
  countUnreadMessages(chatMessages, "admin", {
    readAtByMember: { a: "2026-12-01T00:00:00.000Z", b: "2026-12-01T00:00:00.000Z" },
  }),
  0,
);
assert.equal(countUnreadMessages(chatMessages, "member", { staffReadAt: "2026-01-01T00:00:30.000Z" }), 1);
assert.equal(countUnreadMessages(chatMessages, "member", { staffReadAt: "2026-01-01T00:02:00.000Z" }), 0);

const knownIds = new Set(["1"]);
const freshInbound = findNewInbound(chatMessages, "admin", knownIds);
assert.equal(freshInbound.length, 1);
assert.equal(freshInbound[0]?.id, "3");
assert.equal(knownIds.has("2"), true);

const ownSend = findNewInbound(
  [{ id: "4", memberId: "a", from: "admin", body: "sent", createdAt: "2026-01-01T00:03:00.000Z" }],
  "admin",
  knownIds,
);
assert.equal(ownSend.length, 0);

console.log("confirmation desk rules ok");

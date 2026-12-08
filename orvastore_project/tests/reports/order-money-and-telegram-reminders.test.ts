import {
  buildOrderMoneyReport,
  inheritReturnFees,
  lookupReturnTariff,
  type ReportOrder,
  type ReturnTariffBook,
} from "../../src/lib/reports/order-money";
import { countActiveSpamRows } from "../../src/lib/risk/spam-queue-count";
import {
  buildPendingReminderMessage,
  evaluateReminderGate,
  type PendingReminderCandidate,
  selectReminderOrders,
} from "../../src/lib/telegram/pending-reminder";
import assert from "node:assert/strict";

function order(partial: Partial<ReportOrder> & Pick<ReportOrder, "orderId">): ReportOrder {
  return {
    status: "pending",
    carrierStatus: null,
    inRedex: false,
    trackingCode: null,
    isSpam: false,
    conversionArchived: false,
    grandTotalDzd: 0,
    courierId: null,
    wilayaCode: null,
    createdAt: "2026-12-08T10:00:00.000Z",
    ...partial,
  };
}

const book: ReturnTariffBook = {
  enabledCourierIds: ["redex", "yalidine"],
  courierNames: { redex: "ريدكس", yalidine: "ياليدين" },
  fees: { redex: { 7: 350 } },
};

assert.equal(
  countActiveSpamRows([
    { is_spam: 1 },
    { is_spam: 0 },
    { is_spam: false, risk_decision: "BLOCK" },
    { risk_decision: "SPAM" },
    { isSpam: true },
  ]),
  3,
);

const inherited = inheritReturnFees({ 16: 400, 7: 0 }, (code) => (code === 59 ? 16 : null));
assert.equal(inherited[16], 400);
assert.equal(inherited[59], 400);
assert.equal(inherited[7], undefined);

assert.equal(lookupReturnTariff(book, "REDEX", 7), 350);
assert.equal(lookupReturnTariff(book, "redex", 16), null);
assert.equal(lookupReturnTariff(book, "yalidine", 16), null);
assert.equal(lookupReturnTariff({ ...book, fees: { ...book.fees, other: { 7: 900 } } }, "other", 7), null);

const report = buildOrderMoneyReport(
  [
    order({ orderId: "D1", status: "delivered", grandTotalDzd: 1000, courierId: "redex", wilayaCode: 7 }),
    order({
      orderId: "D2",
      status: "shipped",
      carrierStatus: "livred",
      grandTotalDzd: 500,
      courierId: "redex",
      wilayaCode: 7,
    }),
    order({ orderId: "SPAM", status: "delivered", isSpam: true, grandTotalDzd: 9000 }),
    order({ orderId: "ARCH", status: "delivered", conversionArchived: true, grandTotalDzd: 8000 }),
    order({
      orderId: "DUP",
      status: "delivered",
      grandTotalDzd: 1000,
      createdAt: "2026-12-01T00:00:00.000Z",
    }),
    order({
      orderId: "DUP",
      status: "delivered",
      grandTotalDzd: 1500,
      createdAt: "2026-12-08T00:00:00.000Z",
    }),
    order({ orderId: "R1", status: "returned", courierId: "redex", wilayaCode: 7 }),
    order({ orderId: "R2", status: "returned", courierId: "redex", wilayaCode: 16 }),
    order({ orderId: "R3", status: "returned", courierId: "yalidine", wilayaCode: 31 }),
    order({ orderId: "R4", status: "returned", isSpam: true, courierId: "redex", wilayaCode: 7 }),
    order({ orderId: "R5", status: "returned", conversionArchived: true, courierId: "redex", wilayaCode: 7 }),
  ],
  book,
);

assert.deepEqual(report.income, { orderCount: 3, totalDzd: 3000 });
assert.equal(report.returnLoss.returnedCount, 3);
assert.equal(report.returnLoss.totalLossDzd, 350);
assert.equal(report.returnLoss.missingTariffCount, 2);
assert.equal(report.returnLoss.byCompany.find((row) => row.courierId === "redex")?.lossDzd, 350);
assert.equal(report.returnLoss.byCompany.find((row) => row.courierId === "yalidine")?.missingTariffCount, 1);

const epoch = new Date("2026-12-08T00:00:00.000Z");
const pendingOrder: PendingReminderCandidate = {
  orderId: "ORVA-10951",
  wilaya: "Biskra",
  tracking: "TRK-778",
  status: "pending",
  carrierStatus: null,
  inRedex: false,
  isSpam: false,
  conversionArchived: false,
  pendingSince: "2026-12-08T08:00:00.000Z",
  confirmationOutcome: null,
};
const selected = selectReminderOrders(
  [
    pendingOrder,
    { ...pendingOrder, orderId: "OLD", pendingSince: "2026-12-01T00:00:00.000Z" },
    { ...pendingOrder, orderId: "DONE", confirmationOutcome: "confirmed" },
    { ...pendingOrder, orderId: "NOANS", confirmationOutcome: "no_answer", tracking: null },
    { ...pendingOrder, orderId: "SPAM", isSpam: true },
    { ...pendingOrder, orderId: "SHIP", status: "delivered" },
  ],
  epoch,
);
assert.deepEqual(
  selected.pending.map((item) => item.orderId),
  ["ORVA-10951", "NOANS"],
);
assert.deepEqual(
  selected.oldUnclear.map((item) => item.orderId),
  ["ORVA-10951"],
);

const message = buildPendingReminderMessage({
  pending: selected.pending,
  oldUnclear: selected.oldUnclear,
  origin: "https://orva-store.com",
});
assert.match(message, /قيد الانتظار: 2/);
assert.match(message, /ORVA-10951/);
assert.match(message, /Biskra/);
assert.match(message, /TRK-778/);
assert.match(message, /confirm-desk\/orders\?orderId=ORVA-10951/);
assert.match(message, /NOANS Biskra/);
assert.equal(/NOANS TRK/.test(message), false);

assert.equal(
  evaluateReminderGate({ now: new Date("2026-12-07T22:00:00.000Z"), epoch, sentAt: [] }).reason,
  "before-epoch",
);
assert.equal(
  evaluateReminderGate({ now: new Date("2026-12-08T10:00:00.000Z"), epoch: null, sentAt: [] }).reason,
  "no-epoch",
);

const sameDay = evaluateReminderGate({
  now: new Date("2026-12-08T18:00:00.000Z"),
  epoch,
  sentAt: ["2026-12-08T08:00:00.000Z", "2026-12-08T15:00:00.000Z"],
});
assert.equal(sameDay.reason, "daily-cap");

assert.equal(
  evaluateReminderGate({
    now: new Date("2026-12-08T13:00:00.000Z"),
    epoch,
    sentAt: ["2026-12-08T08:00:00.000Z"],
  }).reason,
  "too-soon",
);
assert.equal(
  evaluateReminderGate({
    now: new Date("2026-12-08T14:00:00.000Z"),
    epoch,
    sentAt: ["2026-12-08T08:00:00.000Z"],
  }).reason,
  "ok",
);
assert.equal(
  evaluateReminderGate({
    now: new Date("2026-12-08T12:30:00.000Z"),
    epoch: new Date("2026-12-08T12:00:00.000Z"),
    sentAt: ["2026-12-08T08:00:00.000Z"],
  }).reason,
  "ok",
);

console.log("order-money and telegram reminder checks passed");

import assert from "node:assert/strict";

import {
  calculateWeightSurcharge,
  DEFAULT_WEIGHT_PRICING,
  normalizeWeightPricing,
} from "../../src/lib/delivery/weight-surcharge";

const pricing = normalizeWeightPricing({
  thresholdKg: 3,
  homePerKgDzd: 100,
  deskPerKgDzd: 80,
});

assert.deepEqual(
  { thresholdKg: pricing.thresholdKg, homePerKgDzd: pricing.homePerKgDzd, deskPerKgDzd: pricing.deskPerKgDzd },
  { thresholdKg: 3, homePerKgDzd: 100, deskPerKgDzd: 80 },
);

const atThreshold = calculateWeightSurcharge({
  weightKg: 3,
  deliveryType: "DOMICILE",
  pricing,
  totalQuantity: 1,
});
assert.equal(atThreshold.surchargeDzd, 0);

const home = calculateWeightSurcharge({
  weightKg: 5.2,
  deliveryType: "DOMICILE",
  pricing,
  totalQuantity: 1,
});
assert.equal(home.billableKg, 3);
assert.equal(home.surchargeDzd, 300);

const desk = calculateWeightSurcharge({
  weightKg: 4,
  deliveryType: "STOP_DESK",
  pricing,
  totalQuantity: 3,
});
assert.equal(desk.surchargeDzd, 80);
assert.equal(desk.requiresWeight, true);

const missingWeight = calculateWeightSurcharge({
  weightKg: null,
  deliveryType: "DOMICILE",
  pricing: DEFAULT_WEIGHT_PRICING,
  totalQuantity: 2,
});
assert.equal(missingWeight.requiresWeight, false);
assert.equal(missingWeight.surchargeDzd, 0);

console.log("weight surcharge ok");

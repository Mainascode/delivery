import test from "node:test";
import assert from "node:assert/strict";
import { calculateDiscount, discountEligibility } from "../services/discounts.js";

test("percentage discount applies to shopping cost only by default", () => {
  const discount = { type: "PERCENTAGE", value: 10, allowDeliveryFee: false };
  assert.equal(calculateDiscount(discount, 1000, 100), 100);
});

test("fixed discounts cap at eligible amount and configured maximum", () => {
  assert.equal(calculateDiscount({ type: "FIXED", value: 500, maxDiscountAmount: 250, allowDeliveryFee: false }, 200, 100), 200);
});

test("delivery fee is included only when explicitly enabled", () => {
  assert.equal(calculateDiscount({ type: "FIXED", value: 150, allowDeliveryFee: false }, 100, 100), 100);
  assert.equal(calculateDiscount({ type: "FIXED", value: 150, allowDeliveryFee: true }, 100, 100), 150);
});

test("eligibility rejects expired, below-minimum and exhausted discounts", () => {
  const base = { active: true, startsAt: new Date(Date.now() - 1000), expiresAt: new Date(Date.now() + 10000), minOrderAmount: 500, usageLimit: 2, usageCount: 1, allowedCustomers: [] };
  assert.match(discountEligibility({ ...base, expiresAt: new Date(Date.now() - 1000) }, "user", 1000), /not currently available/);
  assert.match(discountEligibility(base, "user", 200), /minimum/);
  assert.match(discountEligibility({ ...base, usageCount: 2 }, "user", 1000), /usage limit/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { canCompleteDelivery, getOrderAmountDue, isAlternativePaymentAwaitingReview, validateAlternativePaymentAmount } from "../services/paymentVerification.js";

function order(overrides = {}) {
  return {
    status: "READY_FOR_DELIVERY",
    paymentStatus: "UNPAID",
    paymentMethod: "DIRECT_PAYMENT",
    totalAmount: 1060,
    shoppingCost: 1000,
    deliveryFee: 100,
    discount: { amount: 40 },
    paymentEvidence: { submittedAt: new Date(), reference: "TX-123" },
    paymentRequestInProgress: false,
    activeMpesaPayment: null,
    ...overrides,
  };
}

test("unverified direct payment cannot complete delivery", () => {
  const unpaidOrder = order();
  assert.equal(isAlternativePaymentAwaitingReview(unpaidOrder), true);
  assert.equal(canCompleteDelivery(unpaidOrder), false);
});

test("incorrect alternative payment amount is rejected against discounted payable total", () => {
  const result = validateAlternativePaymentAmount(order(), 1100);
  assert.equal(result.valid, false);
  assert.match(result.error, /KES 1060/);
});

test("correct direct payment amount is valid and produces the payable total", () => {
  assert.deepEqual(validateAlternativePaymentAmount(order(), 1060), { valid: true, amountDue: 1060 });
  assert.equal(getOrderAmountDue(order()), 1060);
});

test("verified direct payment permits delivery completion", () => {
  assert.equal(canCompleteDelivery(order({ paymentStatus: "CONFIRMED" })), true);
});

test("unpaid orders remain blocked", () => {
  assert.equal(canCompleteDelivery(order({ paymentStatus: "UNPAID" })), false);
});

test("an M-Pesa order cannot use alternative admin verification", () => {
  assert.equal(isAlternativePaymentAwaitingReview(order({ paymentMethod: "MPESA", activeMpesaPayment: "mpesa-payment-id" })), false);
});

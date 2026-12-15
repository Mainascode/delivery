export function isAlternativePaymentAwaitingReview(order) {
  return Boolean(
    order &&
    order.status === "READY_FOR_DELIVERY" &&
    order.paymentStatus === "UNPAID" &&
    ["CASH", "DIRECT_PAYMENT"].includes(order.paymentMethod) &&
    order.paymentEvidence?.submittedAt &&
    !order.paymentRequestInProgress &&
    !order.activeMpesaPayment
  );
}

export function getOrderAmountDue(order) {
  const shoppingCost = Number(order?.shoppingCost);
  const deliveryFee = Number(order?.deliveryFee);
  const discount = Number(order?.discount?.amount || 0);
  const total = shoppingCost + deliveryFee - discount;
  if (![shoppingCost, deliveryFee, discount, total].every(Number.isSafeInteger) || shoppingCost < 0 || deliveryFee < 0 || discount < 0 || total < 1 || order.totalAmount !== total) return null;
  return total;
}

export function validateAlternativePaymentAmount(order, amountReceived) {
  const amountDue = getOrderAmountDue(order);
  if (amountDue === null) return { valid: false, error: "The saved order total is invalid. Refresh the order before reviewing payment." };
  if (!Number.isSafeInteger(Number(amountReceived)) || Number(amountReceived) !== amountDue) return { valid: false, error: `Amount received must match KES ${amountDue}. Partial payments are not supported.` };
  return { valid: true, amountDue };
}

export function canCompleteDelivery(order) {
  return order?.status === "READY_FOR_DELIVERY" && order?.paymentStatus === "CONFIRMED";
}

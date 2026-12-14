export function calculateDiscount(discount, shoppingCost, deliveryFee) {
  const basis = Math.max(0, Number(shoppingCost || 0)) +
    (discount.allowDeliveryFee ? Math.max(0, Number(deliveryFee || 0)) : 0);
  let amount = discount.type === "PERCENTAGE"
    ? Math.floor(basis * Number(discount.value) / 100)
    : Math.min(basis, Number(discount.value));
  if (discount.maxDiscountAmount != null) amount = Math.min(amount, Number(discount.maxDiscountAmount));
  return Math.max(0, Math.min(basis, Math.floor(amount)));
}

export function discountEligibility(discount, customerId, basis) {
  const now = Date.now();
  if (!discount || !discount.active || now < new Date(discount.startsAt).getTime() || now >= new Date(discount.expiresAt).getTime()) return "This discount is not currently available.";
  if (discount.usageLimit != null && discount.usageCount >= discount.usageLimit) return "This discount has reached its usage limit.";
  if (basis < Number(discount.minOrderAmount || 0)) return "The order does not meet this discount's minimum amount.";
  if (discount.allowedCustomers?.length && !discount.allowedCustomers.some((id) => String(id) === String(customerId))) return "This discount is not available for this account.";
  return null;
}

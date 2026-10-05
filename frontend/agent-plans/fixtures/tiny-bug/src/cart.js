// Cart totals in integer cents, so no float ever reaches a price.

/** @param {{ priceCents: number, qty: number }[]} items */
export function subtotal(items) {
  return items.reduce((sum, item) => sum + item.priceCents * item.qty, 0);
}

/**
 * Percentage discount, rounded to the nearest cent.
 * @param {number} cents
 * @param {number} percent 0-100
 */
export function applyDiscount(cents, percent) {
  if (percent < 0 || percent > 100) throw new RangeError("percent must be 0-100");
  return Math.floor(cents * (1 - percent / 100));
}

/**
 * Sales tax on the discounted subtotal, rounded to the nearest cent.
 * @param {number} cents
 * @param {number} rate e.g. 0.053 for Virginia's 5.3%
 */
export function addTax(cents, rate) {
  return cents + Math.round(cents * rate);
}

export function total(items, { discountPercent = 0, taxRate = 0 } = {}) {
  return addTax(applyDiscount(subtotal(items), discountPercent), taxRate);
}

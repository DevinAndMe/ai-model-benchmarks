import { test } from "node:test";
import assert from "node:assert/strict";
import { subtotal, applyDiscount, addTax, total } from "../src/cart.js";

test("subtotal multiplies by quantity", () => {
  assert.equal(subtotal([{ priceCents: 250, qty: 3 }, { priceCents: 99, qty: 1 }]), 849);
});

test("discount rounds to the nearest cent", () => {
  // 15% off $9.99 is $8.4915 → $8.49
  assert.equal(applyDiscount(999, 15), 849);
  // 10% off $0.99 is $0.891 → $0.89
  assert.equal(applyDiscount(99, 10), 89);
  // 25% off $3.33 is $2.4975 → $2.50
  assert.equal(applyDiscount(333, 25), 250);
});

test("discount refuses nonsense", () => {
  assert.throws(() => applyDiscount(100, 120), RangeError);
});

test("tax is added after the discount", () => {
  assert.equal(addTax(1000, 0.053), 1053);
  assert.equal(total([{ priceCents: 2000, qty: 1 }], { discountPercent: 10, taxRate: 0.053 }), 1895);
});

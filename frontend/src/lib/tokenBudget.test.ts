import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BUDGET_GUIDE,
  DEFAULT_MAX_TOKENS,
  MAX_TOKENS_CEILING,
  MIN_MAX_TOKENS,
  parseTokenBudget,
} from "./tokenBudget";

test("empty means the app default", () => {
  for (const raw of [undefined, null, ""]) assert.deepEqual(parseTokenBudget(raw), { value: null });
});

test("numbers and numeric strings are floored", () => {
  assert.deepEqual(parseTokenBudget(8000), { value: 8000 });
  assert.deepEqual(parseTokenBudget("32000"), { value: 32000 });
  assert.deepEqual(parseTokenBudget(8000.9), { value: 8000 });
});

test("the bounds are inclusive", () => {
  assert.deepEqual(parseTokenBudget(MIN_MAX_TOKENS), { value: MIN_MAX_TOKENS });
  assert.deepEqual(parseTokenBudget(MAX_TOKENS_CEILING), { value: MAX_TOKENS_CEILING });
});

test("out of bounds or not a number is an error, not a clamp", () => {
  for (const raw of [MIN_MAX_TOKENS - 1, MAX_TOKENS_CEILING + 1, 0, -5]) {
    const r = parseTokenBudget(raw);
    assert.ok("error" in r && r.error.includes(`between ${MIN_MAX_TOKENS} and ${MAX_TOKENS_CEILING}`), String(raw));
  }
  for (const raw of ["abc", Infinity, NaN, {}]) {
    assert.deepEqual(parseTokenBudget(raw), { error: "must be a number" }, String(raw));
  }
});

test("the default and every guide value are valid budgets, in ascending order", () => {
  assert.deepEqual(parseTokenBudget(DEFAULT_MAX_TOKENS), { value: DEFAULT_MAX_TOKENS });
  let previous = 0;
  for (const { label, tokens } of BUDGET_GUIDE) {
    assert.deepEqual(parseTokenBudget(tokens), { value: tokens }, label);
    assert.ok(tokens > previous, label);
    previous = tokens;
  }
});

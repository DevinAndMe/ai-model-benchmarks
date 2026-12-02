import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { formatJsonText, looksLikeJson, parseJsonLoose, scanJsonDocument, stripCodeFence } from "./jsonSalvage";

describe("scanJsonDocument: complete documents", () => {
  test("a plain object passes through untouched", () => {
    assert.deepEqual(scanJsonDocument('{"a":1}'), {
      json: '{"a":1}',
      truncated: false,
      droppedChars: 0,
      trailingChars: 0,
    });
  });

  test("a code fence is stripped", () => {
    assert.equal(stripCodeFence('```json\n{"a":1}\n```'), '{"a":1}');
    assert.equal(scanJsonDocument('```json\n{"a":1}\n```')?.json, '{"a":1}');
  });

  test("prose before the document is skipped and prose after it is counted", () => {
    const r = scanJsonDocument('Here you go:\n{"a":1}\nHope that helps.');
    assert.equal(r?.json, '{"a":1}');
    assert.equal(r?.truncated, false);
    assert.equal(r?.trailingChars, "\nHope that helps.".length);
  });

  test("escaped quotes inside strings do not end the string", () => {
    assert.deepEqual(parseJsonLoose('{"q":"say \\"hi\\" twice"}')?.value, { q: 'say "hi" twice' });
  });
});

describe("scanJsonDocument: documents that stop early", () => {
  test("a reply cut mid-string keeps every complete row", () => {
    const input = '{"rows":[{"a":1},{"a":2},{"a":"hal';
    const r = scanJsonDocument(input);
    assert.equal(r?.json, '{"rows":[{"a":1},{"a":2}]}');
    assert.equal(r?.truncated, true);
    assert.equal(r?.droppedChars, input.length - '{"rows":[{"a":1},{"a":2}'.length);
  });

  test("a key whose value never arrived is dropped, not given one", () => {
    assert.equal(scanJsonDocument('{"a":1,"b":')?.json, '{"a":1}');
  });

  test("a number at the very end may be half-written, so it is dropped", () => {
    assert.equal(scanJsonDocument('{"a":1,"b":12')?.json, '{"a":1}');
  });

  test("a dangling comma is removed before closing", () => {
    assert.equal(scanJsonDocument("[1,2,")?.json, "[1,2]");
  });

  test("parseJsonLoose reports the repair, and refuses it when repairs are off", () => {
    const cut = '{"rows":[1,2,3';
    assert.deepEqual(parseJsonLoose(cut), { value: { rows: [1, 2] }, repaired: true, droppedChars: 2, trailingChars: 0 });
    assert.equal(parseJsonLoose(cut, false), null);
  });
});

describe("scanJsonDocument: malformed or missing JSON is refused, not patched", () => {
  test("mismatched brackets", () => {
    assert.equal(scanJsonDocument('{"a":1]'), null);
  });

  test("a missing colon", () => {
    assert.equal(scanJsonDocument('{"a" 1}'), null);
  });

  test("no JSON at all", () => {
    assert.equal(scanJsonDocument("no json here"), null);
    assert.equal(scanJsonDocument(""), null);
  });
});

describe("display helpers", () => {
  test("looksLikeJson wants a leading bracket and a structural character", () => {
    assert.equal(looksLikeJson('{"a":1}'), true);
    assert.equal(looksLikeJson("[1,2]"), true);
    assert.equal(looksLikeJson("{this is prose}"), false);
    assert.equal(looksLikeJson("Hello"), false);
  });

  test("formatJsonText pretty-prints, and gives up on non-JSON", () => {
    assert.deepEqual(formatJsonText('{"a":[1,2]}'), {
      formatted: JSON.stringify({ a: [1, 2] }, null, 2),
      repaired: false,
      droppedChars: 0,
      trailingChars: 0,
    });
    assert.equal(formatJsonText("not json"), null);
  });
});

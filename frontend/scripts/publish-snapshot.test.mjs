// Tests for the publish filter: node --test scripts/publish-snapshot.test.mjs
//
// filterSnapshot is the only thing between dev.db and the public site, and the
// keepPrivate guarantee is only worth something if it holds under every flag.

import { test } from "node:test";
import assert from "node:assert/strict";
import { filterSnapshot, slimSnapshot, chunkRows } from "./publish-snapshot.mjs";

function snapshotOf(tables) {
  return Object.entries(tables).map(([table, rows]) => ({
    table,
    cols: rows.length ? Object.keys(rows[0]) : [],
    rows: rows.map((r) => ({ ...r })),
  }));
}
const ids = (snap, table) => snap.find((e) => e.table === table).rows.map((r) => r.id);

function fixture() {
  return snapshotOf({
    Benchmark: [{ id: "b1" }, { id: "b2" }],
    Challenge: [
      { id: "open", benchmarkId: "b1", visibility: "public", keepPrivate: 0 },
      { id: "locked", benchmarkId: "b1", visibility: "public", keepPrivate: 1 },
      { id: "empty", benchmarkId: "b1", visibility: "public", keepPrivate: 0 },
      { id: "onlyFailed", benchmarkId: "b2", visibility: "public", keepPrivate: 0 },
      { id: "draft", benchmarkId: "b2", visibility: "private", keepPrivate: 0 },
    ],
    ChallengeVersion: [
      { id: "v-open", challengeId: "open" },
      { id: "v-locked", challengeId: "locked" },
      { id: "v-empty", challengeId: "empty" },
    ],
    Run: [
      { id: "r1", challengeId: "open", visibility: "public", status: "completed", arenaSessionId: null },
      { id: "r2", challengeId: "open", visibility: "private", status: "completed", arenaSessionId: null },
      { id: "r3", challengeId: "locked", visibility: "public", status: "completed", arenaSessionId: null },
      { id: "r4", challengeId: "onlyFailed", visibility: "public", status: "failed", arenaSessionId: null },
      { id: "r5", challengeId: "draft", visibility: "public", status: "completed", arenaSessionId: null },
    ],
    Turn: [
      { id: "t1", runId: "r1" },
      { id: "t3", runId: "r3" },
    ],
    Artifact: [
      { id: "a-locked", runId: null, turnId: null, challengeId: "locked" },
      { id: "a-r3", runId: "r3", turnId: "t3", challengeId: null },
    ],
  });
}

test("keepPrivate challenge and everything under it are withheld", () => {
  const snap = fixture();
  filterSnapshot(snap);
  assert.deepEqual(ids(snap, "Challenge"), ["open"]);
  assert.deepEqual(ids(snap, "ChallengeVersion"), ["v-open"]);
  assert.deepEqual(ids(snap, "Run"), ["r1"]);
  assert.deepEqual(ids(snap, "Turn"), ["t1"]);
  assert.deepEqual(ids(snap, "Artifact"), []);
});

test("--all skips visibility but still withholds keepPrivate", () => {
  const snap = fixture();
  filterSnapshot(snap, { all: true });
  assert.ok(!ids(snap, "Challenge").includes("locked"));
  assert.ok(!ids(snap, "Run").includes("r3"));
  assert.ok(!ids(snap, "Turn").includes("t3"));
  // visibility really is skipped: the private run and the draft challenge publish
  assert.ok(ids(snap, "Run").includes("r2"));
  assert.ok(ids(snap, "Challenge").includes("draft"));
});

test("challenges without a publishable completed run are withheld", () => {
  const snap = fixture();
  filterSnapshot(snap);
  assert.ok(!ids(snap, "Challenge").includes("empty"));
  assert.ok(!ids(snap, "Challenge").includes("onlyFailed"));
  // b2's only candidates are an all-failed challenge and a draft: no card
  assert.deepEqual(ids(snap, "Benchmark"), ["b1"]);
});

test("slimSnapshot keeps usage, finish reason and refusal, drops the bulk", () => {
  const b64 = "A".repeat(5000);
  const raw = JSON.stringify({
    id: "gen-1",
    usage: { prompt_tokens: 10, completion_tokens: 20 },
    choices: [
      {
        finish_reason: "stop",
        message: {
          content: "the answer, again",
          refusal: "I can't help with that.",
          reasoning: "long thinking",
          images: [{ image_url: { url: `data:image/png;base64,${b64}` } }],
        },
      },
    ],
  });
  const snap = snapshotOf({
    Turn: [
      { id: "t", rawResponse: raw, messages: '[{"role":"user","content":"hi"}]' },
      { id: "u", rawResponse: "not json", messages: null },
    ],
  });
  const report = slimSnapshot(snap);
  const out = JSON.parse(snap[0].rows[0].rawResponse);
  assert.deepEqual(out, {
    id: "gen-1",
    usage: { prompt_tokens: 10, completion_tokens: 20 },
    choices: [{ finish_reason: "stop", message: { refusal: "I can't help with that." } }],
  });
  assert.equal(snap[0].rows[0].messages, null);
  assert.equal(snap[0].rows[1].rawResponse, null);
  assert.equal(report["Turn.rawResponse"].rows, 2);
  assert.equal(report["Turn.messages"].rows, 1);
});

test("chunkRows caps batches by size as well as count", () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ id: String(i), body: "x".repeat(1000) }));
  const chunks = chunkRows(rows, ["id", "body"], { maxRows: 200, maxChars: 3000 });
  assert.ok(chunks.every((c) => c.length <= 2));
  assert.equal(chunks.flat().length, 10);
  // a single row larger than the cap still goes out, alone
  const big = chunkRows([{ body: "y".repeat(5000) }, { body: "z" }], ["body"], { maxChars: 3000 });
  assert.equal(big.length, 2);
});

test("a withheld benchmark publishes nothing, even under --all", () => {
  const snap = snapshotOf({
    Benchmark: [{ id: "bc", slug: "controversial" }, { id: "bo", slug: "coding" }],
    Challenge: [
      { id: "c-contro", benchmarkId: "bc", visibility: "public", keepPrivate: 0 },
      { id: "c-code", benchmarkId: "bo", visibility: "public", keepPrivate: 0 },
    ],
    ChallengeVersion: [{ id: "v-contro", challengeId: "c-contro" }],
    Run: [
      { id: "rc", challengeId: "c-contro", visibility: "public", status: "completed", arenaSessionId: null },
      { id: "ro", challengeId: "c-code", visibility: "public", status: "completed", arenaSessionId: null },
    ],
    Turn: [{ id: "tc", runId: "rc" }],
    Artifact: [],
  });
  filterSnapshot(snap, { all: true });
  assert.deepEqual(ids(snap, "Benchmark"), ["bo"]);
  assert.deepEqual(ids(snap, "Challenge"), ["c-code"]);
  assert.deepEqual(ids(snap, "ChallengeVersion"), []);
  assert.deepEqual(ids(snap, "Run"), ["ro"]);
  assert.deepEqual(ids(snap, "Turn"), []);
});

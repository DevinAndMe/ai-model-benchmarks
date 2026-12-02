import { test } from "node:test";
import assert from "node:assert/strict";
import { ELO_K, ELO_START, computeElo, type EloGame } from "./elo";

const byModel = (games: EloGame[]) => new Map(computeElo(games).map((s) => [s.model, s]));

test("no games, no standings", () => {
  assert.deepEqual(computeElo([]), []);
});

test("a win between equal ratings moves each side by K/2", () => {
  const s = byModel([{ modelA: "a/one", modelB: "b/two", winner: "A" }]);
  assert.equal(s.get("a/one")!.rating, ELO_START + ELO_K / 2);
  assert.equal(s.get("b/two")!.rating, ELO_START - ELO_K / 2);
  assert.deepEqual(
    [s.get("a/one")!.wins, s.get("a/one")!.losses, s.get("b/two")!.wins, s.get("b/two")!.losses],
    [1, 0, 0, 1]
  );
});

test("a tie between equal ratings changes nothing but the tie count", () => {
  const s = byModel([{ modelA: "a/one", modelB: "b/two", winner: "tie" }]);
  for (const m of ["a/one", "b/two"]) {
    assert.equal(s.get(m)!.rating, ELO_START);
    assert.equal(s.get(m)!.ties, 1);
    assert.equal(s.get(m)!.games, 1);
  }
});

test("an upset earns more than K/2", () => {
  const s = byModel([
    { modelA: "a/one", modelB: "b/two", winner: "A" },
    { modelA: "a/one", modelB: "b/two", winner: "B" },
  ]);
  const gained = s.get("b/two")!.rating - (ELO_START - ELO_K / 2);
  assert.ok(gained > ELO_K / 2, `gained ${gained}`);
});

test("ratings are zero-sum across a sequence of games", () => {
  const games: EloGame[] = [
    { modelA: "a/one", modelB: "b/two", winner: "A" },
    { modelA: "b/two", modelB: "c/three", winner: "tie" },
    { modelA: "c/three", modelB: "a/one", winner: "A" },
    { modelA: "a/one", modelB: "b/two", winner: "B" },
  ];
  const total = computeElo(games).reduce((sum, s) => sum + s.rating, 0);
  assert.ok(Math.abs(total - 3 * ELO_START) < 1e-9, `total ${total}`);
});

test("a model paired with itself is skipped", () => {
  assert.deepEqual(computeElo([{ modelA: "a/one", modelB: "a/one", winner: "A" }]), []);
});

test("standings are sorted by rating, highest first", () => {
  const standings = computeElo([
    { modelA: "a/one", modelB: "b/two", winner: "B" },
    { modelA: "c/three", modelB: "b/two", winner: "B" },
  ]);
  assert.equal(standings[0]!.model, "b/two");
  for (let i = 1; i < standings.length; i++) assert.ok(standings[i - 1]!.rating >= standings[i]!.rating);
});

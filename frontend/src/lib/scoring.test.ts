import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  AUTO_GRADE_PREFIX,
  REPLACED_AUTO_MARKER,
  SUBJECTIVE_LABELS,
  handGradeNotes,
  isAutoGraded,
  numericToSubjective,
  scoreColor,
  subjectiveToNumeric,
} from "./scoring";

describe("subjective scale", () => {
  test("every label's number maps back to the same label", () => {
    for (const label of SUBJECTIVE_LABELS) {
      assert.equal(numericToSubjective(subjectiveToNumeric(label)), label);
    }
  });

  test("band edges", () => {
    const cases: [number, string][] = [
      [100, "excellent"],
      [90, "excellent"],
      [89.9, "very good"],
      [78, "very good"],
      [77.9, "good"],
      [60, "good"],
      [59.9, "mediocre"],
      [40, "mediocre"],
      [39.9, "bad"],
      [20, "bad"],
      [19.9, "very bad"],
      [0, "very bad"],
    ];
    for (const [score, label] of cases) assert.equal(numericToSubjective(score), label, `score ${score}`);
  });

  test("color bands change at 80, 60, 40 and 20", () => {
    assert.equal(scoreColor(80), "text-emerald-500");
    assert.equal(scoreColor(79), "text-blue-500");
    assert.equal(scoreColor(59), "text-amber-500");
    assert.equal(scoreColor(39), "text-orange-500");
    assert.equal(scoreColor(19), "text-red-500");
  });
});

describe("handGradeNotes", () => {
  const auto = `${AUTO_GRADE_PREFIX} 2026-11-05\nWhy mediocre: physics off\nThe spring overshoots on every frame.`;

  test("recognizes an auto-grade by its first line", () => {
    assert.equal(isAutoGraded(auto), true);
    assert.equal(isAutoGraded("Why good: hand grade"), false);
    assert.equal(isAutoGraded(null), false);
  });

  test("a first hand grade with a reason is just the reason", () => {
    assert.equal(handGradeNotes(null, "good", "solid physics"), "Why good: solid physics");
  });

  test("no previous note and no reason gives no note", () => {
    assert.equal(handGradeNotes(undefined, "good"), null);
  });

  test("relabeling a hand grade without a new reason keeps the old reason under the new label", () => {
    assert.equal(
      handGradeNotes("Why bad: broken physics\nmore notes", "good"),
      "Why good: broken physics\nmore notes"
    );
  });

  test("a new reason replaces the old Why line instead of stacking a second one", () => {
    assert.equal(handGradeNotes("Why bad: x\nextra", "good", "y"), "Why good: y\nextra");
  });

  test("overriding an auto-grade drops the auto prefix and keeps its findings", () => {
    const notes = handGradeNotes(auto, "good", "looks right on replay");
    assert.equal(
      notes,
      [
        "Why good: looks right on replay",
        "",
        `${REPLACED_AUTO_MARKER}: mediocre, 2026-11-05`,
        "Its reason (mediocre): physics off",
        "The spring overshoots on every frame.",
      ].join("\n")
    );
    // The point of the function: the next `pnpm grade-apply` must leave this run alone.
    assert.equal(isAutoGraded(notes), false);
  });

  test("overriding an auto-grade without a reason says it was set by hand", () => {
    const notes = handGradeNotes(auto, "excellent") ?? "";
    assert.equal(notes.split("\n")[0], "Why excellent: set by hand in the grade window.");
  });

  test("a second hand grade keeps one Why line and the auto-grade history", () => {
    const first = handGradeNotes(auto, "good", "looks right on replay");
    const second = handGradeNotes(first, "excellent", "best in the round") ?? "";
    assert.equal(second.split("\n").filter((l) => l.startsWith("Why ")).length, 1);
    assert.ok(second.startsWith("Why excellent: best in the round"));
    assert.ok(second.includes(`${REPLACED_AUTO_MARKER}: mediocre, 2026-11-05`));
  });
});

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { planShapeProblems } from "./batchPlanShape";

const lineup = ["anthropic/claude-opus-5.5", "openai/gpt-6.1"];
const plan = (items: unknown[], extra: Record<string, unknown> = {}) => ({ name: "test", items, ...extra });

/** Assert that exactly one problem matches. */
function hasProblem(problems: string[], pattern: RegExp) {
  assert.equal(problems.filter((p) => pattern.test(p)).length, 1, `${pattern} in:\n${problems.join("\n")}`);
}

describe("well-formed plans", () => {
  test("a challenge item with a lineup", () => {
    assert.deepEqual(planShapeProblems(plan([{ challenge: "umbrella-in-high-wind", lineup }])), []);
  });

  test("the saved preset, named on purpose", () => {
    assert.deepEqual(planShapeProblems(plan([{ challenge: "umbrella-in-high-wind", lineup: "preset" }])), []);
  });

  test("an extendSession item with add", () => {
    assert.deepEqual(planShapeProblems(plan([{ extendSession: "s1", add: lineup }])), []);
  });

  test("comment keys pass at both levels", () => {
    const p = plan([{ challenge: "c", lineup, _note: "x", lineup__comment: "y" }], { _why: "z", name__comment: "w" });
    assert.deepEqual(planShapeProblems(p), []);
  });
});

describe("the mistakes the check exists for", () => {
  test('"add" on a challenge item, which silently ran the saved preset', () => {
    hasProblem(planShapeProblems(plan([{ challenge: "c", add: lineup }])), /"add" only works with extendSession/);
  });

  test("a challenge item with no lineup", () => {
    hasProblem(planShapeProblems(plan([{ challenge: "c" }])), /must name its models in "lineup"/);
  });

  test("an extendSession item without add, or with lineup", () => {
    hasProblem(planShapeProblems(plan([{ extendSession: "s1" }])), /must name its models in "add"/);
    hasProblem(planShapeProblems(plan([{ extendSession: "s1", add: lineup, lineup }])), /takes "add", not "lineup"/);
  });

  test("misspelled keys get a suggestion", () => {
    hasProblem(planShapeProblems(plan([{ challenge: "c", lineup, lineUp: lineup }])), /unknown key "lineUp" — did you mean "lineup"/);
    hasProblem(planShapeProblems(plan([{ challenge: "c", lineup, maxToken: 8000 }])), /did you mean "maxTokens"/);
    hasProblem(planShapeProblems(plan([{ challenge: "c", lineup, extendSesion: "s" }])), /did you mean "extendSession"/);
  });

  test("a plan-level maxTokens", () => {
    hasProblem(planShapeProblems(plan([{ challenge: "c", lineup }], { maxTokens: 8000 })), /"maxTokens" is per item/);
  });

  test("the same model added to the same round by two items", () => {
    const p = plan([
      { extendSession: "s1", add: ["openai/gpt-6.1"] },
      { extendSession: "s1", add: ["openai/gpt-6.1", "x-ai/grok-5"] },
    ]);
    hasProblem(planShapeProblems(p), /item 2: adds openai\/gpt-6.1 to session s1, which item 1 already does/);
  });
});

describe("field checks", () => {
  test("an item needs exactly one of challenge, rerunSession, extendSession", () => {
    hasProblem(planShapeProblems(plan([{ challenge: "c", rerunSession: "s", lineup }])), /needs exactly one of .* \(has challenge and rerunSession\)/);
    hasProblem(planShapeProblems(plan([{ lineup }])), /needs exactly one of/);
  });

  test("model lists: vendor/model ids, no repeats", () => {
    hasProblem(planShapeProblems(plan([{ challenge: "c", lineup: ["gpt-6"] }])), /not "vendor\/model" ids/);
    hasProblem(planShapeProblems(plan([{ challenge: "c", lineup: [...lineup, lineup[0]] }])), /more than once/);
    hasProblem(planShapeProblems(plan([{ challenge: "c", lineup: [] }])), /"lineup" is empty/);
  });

  test("numbers, ranges and types", () => {
    hasProblem(planShapeProblems(plan([{ challenge: "c", lineup, temperature: 3 }])), /must be at most 2, got 3/);
    hasProblem(planShapeProblems(plan([{ challenge: "c", lineup }], { retries: 1.5 })), /plan.retries must be a whole number/);
    hasProblem(planShapeProblems(plan([{ challenge: "c", lineup }], { maxSpendUsd: 0 })), /must be more than 0/);
    hasProblem(planShapeProblems(plan([{ challenge: "c", lineup, batchApi: "yes" }])), /"batchApi" must be a true\/false/);
  });

  test("input and inputUrl are exclusive", () => {
    hasProblem(planShapeProblems(plan([{ challenge: "c", lineup, input: "a.mp4", inputUrl: "https://x/a.mp4" }])), /not both/);
  });

  test("a plan that is not an object, or has no items", () => {
    assert.deepEqual(planShapeProblems([]), ["the plan must be a JSON object"]);
    hasProblem(planShapeProblems({ name: "x" }), /"items" must be a non-empty list/);
  });
});

test("every committed batch-run plan passes", () => {
  const dir = path.join(__dirname, "..", "batch-plans");
  // gpt-6-sol-luna-pro-2026-09-22.json is the plan with "add" on a challenge item
  // that ran the saved preset; it stays as the record of what the check catches.
  const recordOfTheBug = "gpt-6-sol-luna-pro-2026-09-22.json";
  const failures: string[] = [];
  let checked = 0;
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
    // `pnpm composite-run` plans share the folder but have their own format.
    if (Array.isArray(parsed.challenges) && parsed.items === undefined) continue;
    checked++;
    const problems = planShapeProblems(parsed);
    if (file === recordOfTheBug) {
      assert.equal(problems.length, 1, problems.join("\n"));
    } else if (problems.length) {
      failures.push(`${file}: ${problems.join("; ")}`);
    }
  }
  assert.ok(checked > 100, `only ${checked} plans found`);
  assert.deepEqual(failures, []);
});

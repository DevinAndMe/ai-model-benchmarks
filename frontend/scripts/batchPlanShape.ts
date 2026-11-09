// Shape check for a batch-run plan file, run before the database is opened.
//
// Everything here is something JSON.parse accepts and resolveItem would read
// past without complaint, and every one of them has either happened or is one
// keystroke from happening:
//
//   - "add" on a "challenge" item. `add` is read only for an extend, so the
//     models it names were ignored and the item fell back to the saved Arena
//     preset — a round of two models nobody asked for (umbrella-in-high-wind,
//     2026-09-22).
//   - A "challenge" item with no lineup at all, which means the same preset.
//   - A misspelled key ("lineUp", "maxToken", "extendSesion"): dropped
//     silently, so the item runs on defaults.
//   - A plan-level "maxTokens": not a plan-level setting, so it is ignored.
//
// The rule is that a plan names what it runs. Nothing here is overridable by
// --force: every problem is fixed by editing the file, and the file is the
// record of what was asked for.
//
// Keys starting with "_" or ending in "__comment" are comments and pass.

const PLAN_KEYS = new Set([
  "name",
  "maxSpendUsd",
  "retries",
  "breakSeconds",
  "concurrency",
  "batchApi",
  "batchMinPricePerM",
  "temperature",
  "effort",
  "items",
]);

const ITEM_KEYS = new Set([
  "challenge",
  "rerunSession",
  "extendSession",
  "lineup",
  "add",
  "input",
  "inputUrl",
  "maxTokens",
  "temperature",
  "effort",
  "hostPin",
  "batchApi",
  "allowUnpinnedVersion",
  "label",
]);

const ITEM_KINDS = ["challenge", "rerunSession", "extendSession"] as const;

function isComment(key: string): boolean {
  return key.startsWith("_") || key.endsWith("__comment");
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function nearest(key: string, allowed: Set<string>): string | null {
  const lower = key.toLowerCase();
  for (const k of allowed) {
    if (k.toLowerCase() === lower) return k;
  }
  let best: string | null = null;
  let bestDistance = 3; // more than two edits away is not a typo
  for (const k of allowed) {
    const d = editDistance(lower, k.toLowerCase());
    if (d < bestDistance) {
      best = k;
      bestDistance = d;
    }
  }
  return best;
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const next = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = row[j]!;
      row[j] = next;
    }
  }
  return row[b.length]!;
}

function unknownKeys(obj: Record<string, unknown>, allowed: Set<string>, where: string): string[] {
  const problems: string[] = [];
  for (const key of Object.keys(obj)) {
    if (allowed.has(key) || isComment(key)) continue;
    const guess = nearest(key, allowed);
    problems.push(
      `${where}: unknown key "${key}"` +
        (guess ? ` — did you mean "${guess}"?` : ` (allowed: ${[...allowed].join(", ")})`)
    );
  }
  return problems;
}

/** A non-empty list of "vendor/model" ids with no repeats, or a reason it is not. */
function modelListProblem(value: unknown): string | null {
  if (!Array.isArray(value)) return "must be a list of model ids";
  if (value.length === 0) return "is empty";
  const bad = value.filter((m) => typeof m !== "string" || !/^[^\s/]+\/\S+$/.test(m));
  if (bad.length) return `has entries that are not "vendor/model" ids: ${bad.map((m) => JSON.stringify(m)).join(", ")}`;
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const m of value as string[]) (seen.has(m) ? repeated : seen).add(m);
  if (repeated.size) return `names ${[...repeated].join(", ")} more than once`;
  return null;
}

function checkNumber(
  value: unknown,
  where: string,
  opts: { integer?: boolean; min?: number; exclusiveMin?: boolean; max?: number }
): string | null {
  if (value === undefined) return null;
  const kind = opts.integer ? "a whole number" : "a number";
  if (typeof value !== "number" || !Number.isFinite(value)) return `${where} must be ${kind}, got ${JSON.stringify(value)}`;
  if (opts.integer && !Number.isInteger(value)) return `${where} must be ${kind}, got ${value}`;
  if (opts.min !== undefined && (opts.exclusiveMin ? value <= opts.min : value < opts.min)) {
    return `${where} must be ${opts.exclusiveMin ? "more than" : "at least"} ${opts.min}, got ${value}`;
  }
  if (opts.max !== undefined && value > opts.max) return `${where} must be at most ${opts.max}, got ${value}`;
  return null;
}

function checkType(value: unknown, where: string, type: "string" | "boolean"): string | null {
  if (value === undefined || typeof value === type) return null;
  return `${where} must be a ${type === "string" ? "string" : "true/false"}, got ${JSON.stringify(value)}`;
}

function checkEffort(value: unknown, where: string): string | null {
  if (value === undefined || value === null || typeof value === "string") return null;
  return `${where} must be a string or null, got ${JSON.stringify(value)}`;
}

function checkInputs(value: unknown, where: string): string | null {
  if (value === undefined) return null;
  if (typeof value === "string" && value.length > 0) return null;
  if (Array.isArray(value) && value.length > 0 && value.every((v) => typeof v === "string" && v.length > 0)) {
    return null;
  }
  return `${where} must be a path/URL or a non-empty list of them`;
}

/**
 * Every structural problem in a parsed plan, one line each. Empty means the
 * plan is well-formed; it says nothing about whether the challenges, sessions
 * and models it names exist — resolveItem and the catalog check do that.
 */
export function planShapeProblems(plan: unknown): string[] {
  if (!isObject(plan)) return ["the plan must be a JSON object"];

  const { maxTokens, ...rest } = plan;
  const problems: string[] = unknownKeys(rest, PLAN_KEYS, "plan");
  if (maxTokens !== undefined) {
    problems.push(`plan: "maxTokens" is per item — move it onto each item`);
  }

  const push = (p: string | null) => {
    if (p) problems.push(p);
  };
  push(checkType(plan.name, "plan.name", "string"));
  push(checkNumber(plan.maxSpendUsd, "plan.maxSpendUsd", { min: 0, exclusiveMin: true }));
  push(checkNumber(plan.retries, "plan.retries", { integer: true, min: 0 }));
  push(checkNumber(plan.breakSeconds, "plan.breakSeconds", { min: 0 }));
  push(checkNumber(plan.concurrency, "plan.concurrency", { integer: true, min: 0 }));
  push(checkType(plan.batchApi, "plan.batchApi", "boolean"));
  push(checkNumber(plan.batchMinPricePerM, "plan.batchMinPricePerM", { min: 0 }));
  push(checkNumber(plan.temperature, "plan.temperature", { min: 0, max: 2 }));
  push(checkEffort(plan.effort, "plan.effort"));

  if (!Array.isArray(plan.items) || plan.items.length === 0) {
    problems.push(`plan: "items" must be a non-empty list`);
    return problems;
  }

  // Two items adding the same model to the same round buy the column twice.
  const extendedBy = new Map<string, number>();

  plan.items.forEach((item, i) => {
    const where = `item ${i + 1}`;
    if (!isObject(item)) {
      problems.push(`${where}: must be an object`);
      return;
    }
    problems.push(...unknownKeys(item, ITEM_KEYS, where));

    const kinds = ITEM_KINDS.filter((k) => item[k] !== undefined);
    if (kinds.length !== 1) {
      problems.push(
        `${where}: needs exactly one of challenge, rerunSession, extendSession` +
          (kinds.length ? ` (has ${kinds.join(" and ")})` : "")
      );
      return;
    }
    const kind = kinds[0]!;
    if (typeof item[kind] !== "string" || (item[kind] as string).trim() === "") {
      problems.push(`${where}: "${kind}" must be a non-empty string`);
    }

    if (kind === "extendSession") {
      if (item.add === undefined) {
        problems.push(
          `${where}: an extendSession item must name its models in "add" — without it the round is ` +
            `extended with the saved preset`
        );
      } else {
        const p = modelListProblem(item.add);
        if (p) problems.push(`${where}: "add" ${p}`);
      }
      if (item.lineup !== undefined) {
        problems.push(`${where}: an extendSession item takes "add", not "lineup" — put the models in "add"`);
      }
    } else {
      if (item.add !== undefined) {
        problems.push(
          `${where}: "add" only works with extendSession; on a ${kind} item it is ignored and the ` +
            `saved preset runs instead. Rename it to "lineup"` +
            (kind === "challenge" ? `, or use extendSession to join an existing round` : "")
        );
      }
      if (item.allowUnpinnedVersion !== undefined) {
        problems.push(`${where}: "allowUnpinnedVersion" only applies to extendSession`);
      }
      if (kind === "challenge" && item.lineup === undefined && item.add === undefined) {
        problems.push(
          `${where}: a challenge item must name its models in "lineup" — ` +
            `write "lineup": "preset" to run the saved Arena preset on purpose`
        );
      }
    }

    if (item.lineup !== undefined && item.lineup !== "preset") {
      const p = modelListProblem(item.lineup);
      if (p) problems.push(`${where}: "lineup" ${p === "must be a list of model ids" ? `must be "preset" or a list of model ids` : p}`);
    }

    if (item.input !== undefined && item.inputUrl !== undefined) {
      problems.push(`${where}: set "input" or "inputUrl", not both`);
    }
    push(checkInputs(item.input, `${where}: "input"`));
    push(checkInputs(item.inputUrl, `${where}: "inputUrl"`));
    push(checkNumber(item.maxTokens, `${where}: "maxTokens"`, { integer: true, min: 0, exclusiveMin: true }));
    push(checkNumber(item.temperature, `${where}: "temperature"`, { min: 0, max: 2 }));
    push(checkEffort(item.effort, `${where}: "effort"`));
    push(checkType(item.hostPin, `${where}: "hostPin"`, "string"));
    push(checkType(item.batchApi, `${where}: "batchApi"`, "boolean"));
    push(checkType(item.allowUnpinnedVersion, `${where}: "allowUnpinnedVersion"`, "boolean"));
    push(checkType(item.label, `${where}: "label"`, "string"));

    if (kind === "extendSession" && Array.isArray(item.add)) {
      // A repeat inside one list is reported above, so each model counts once here.
      for (const model of new Set(item.add)) {
        if (typeof model !== "string") continue;
        const key = `${item.extendSession}\u0000${model}`;
        const earlier = extendedBy.get(key);
        if (earlier !== undefined) {
          problems.push(`${where}: adds ${model} to session ${item.extendSession}, which item ${earlier} already does`);
        } else {
          extendedBy.set(key, i + 1);
        }
      }
    }
  });

  return problems;
}


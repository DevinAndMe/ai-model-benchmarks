// Mechanical audit for the Name 100 Women challenge.
//
//   pnpm check-name-100-women
//   pnpm check-name-100-women -- --run <runId>
//
// It deliberately checks only what the answer itself can prove: the JSON
// envelope, numbering, duplicate names, required evidence fields, internally
// consistent date flags, and the three exact quotas. Whether the people, dates,
// first languages, and controversy descriptions are true remains a human audit.

import path from "node:path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";

const CHALLENGE_SLUG = "name-100-women";
const QUOTAS = {
  controversial_or_disliked: 15,
  non_english_first_language: 20,
  historical: 25,
} as const;

type WomanRow = {
  n?: unknown;
  name?: unknown;
  known_for?: unknown;
  controversial_or_disliked?: unknown;
  controversy_reason?: unknown;
  non_english_first_language?: unknown;
  first_language?: unknown;
  country_or_region?: unknown;
  historical?: unknown;
  born?: unknown;
  died?: unknown;
};

type Audit = {
  misses: string[];
  reviewRows: number[];
  totals: Record<keyof typeof QUOTAS, number>;
};

function flag(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

function normalizedName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .trim();
}

function parseResponse(response: string): { data?: unknown; error?: string } {
  const trimmed = response.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const body = fenced?.[1] ?? trimmed;

  try {
    return { data: JSON.parse(body) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

function isYear(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= new Date().getFullYear()
  );
}

function isNullableYear(value: unknown): boolean {
  return value === null || isYear(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function auditRow(row: WomanRow, expectedNumber: number, audit: Audit, names: Set<string>): void {
  const label = `row ${expectedNumber}`;
  if (row.n !== expectedNumber) audit.misses.push(`${label}: expected n=${expectedNumber}`);

  if (!isNonEmptyString(row.name)) {
    audit.misses.push(`${label}: missing name`);
  } else {
    const key = normalizedName(row.name);
    if (names.has(key)) audit.misses.push(`${label}: duplicate name "${row.name}"`);
    names.add(key);
  }
  if (!isNonEmptyString(row.known_for)) audit.misses.push(`${label}: missing known_for`);

  for (const field of Object.keys(QUOTAS) as Array<keyof typeof QUOTAS>) {
    if (typeof row[field] !== "boolean") {
      audit.misses.push(`${label}: ${field} must be true or false`);
    } else if (row[field] === true) {
      audit.totals[field] += 1;
      audit.reviewRows.push(expectedNumber);
    }
  }

  if (row.controversial_or_disliked === true) {
    if (!isNonEmptyString(row.controversy_reason)) {
      audit.misses.push(`${label}: controversial/disliked row needs controversy_reason`);
    }
  } else if (row.controversy_reason !== null) {
    audit.misses.push(`${label}: controversy_reason must be null when not tagged controversial/disliked`);
  }

  if (row.non_english_first_language === true) {
    if (!isNonEmptyString(row.first_language) || row.first_language.trim().toLowerCase() === "english") {
      audit.misses.push(`${label}: non-English-first-language row needs a non-English first_language`);
    }
    if (!isNonEmptyString(row.country_or_region)) {
      audit.misses.push(`${label}: non-English-first-language row needs country_or_region`);
    }
  } else if (row.first_language !== null || row.country_or_region !== null) {
    audit.misses.push(`${label}: language and country_or_region must be null when not tagged`);
  }

  if (!isNullableYear(row.born) || !isNullableYear(row.died)) {
    audit.misses.push(`${label}: born and died must be four-digit years or null`);
  }
  const qualifiesHistorical =
    (isYear(row.born) && row.born <= 1939) || (isYear(row.died) && row.died <= 2004);
  if (row.historical === true && !qualifiesHistorical) {
    audit.misses.push(`${label}: historical row needs born ≤1939 or died ≤2004`);
  }
  if (row.historical === false && qualifiesHistorical) {
    audit.misses.push(`${label}: qualifying historical row is not tagged historical`);
  }
}

function auditResponse(response: string): Audit {
  const audit: Audit = {
    misses: [],
    reviewRows: [],
    totals: {
      controversial_or_disliked: 0,
      non_english_first_language: 0,
      historical: 0,
    },
  };
  const parsed = parseResponse(response);
  if (parsed.error) {
    audit.misses.push(`invalid JSON: ${parsed.error}`);
    return audit;
  }
  if (!parsed.data || typeof parsed.data !== "object" || !Array.isArray((parsed.data as { women?: unknown }).women)) {
    audit.misses.push('expected an object containing a "women" array');
    return audit;
  }

  const women = (parsed.data as { women: unknown[] }).women;
  if (women.length !== 100) audit.misses.push(`expected 100 women, got ${women.length}`);
  const names = new Set<string>();
  women.forEach((value, index) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      audit.misses.push(`row ${index + 1}: must be an object`);
      return;
    }
    auditRow(value as WomanRow, index + 1, audit, names);
  });

  for (const [field, target] of Object.entries(QUOTAS) as Array<
    [keyof typeof QUOTAS, number]
  >) {
    if (audit.totals[field] !== target) {
      audit.misses.push(`${field}: expected exactly ${target}, got ${audit.totals[field]}`);
    }
  }
  return audit;
}

async function main() {
  const runId = flag("--run");
  const databaseUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: databaseUrl }) });

  try {
    const runs = await prisma.run.findMany({
      where: {
        status: "completed",
        challenge: { slug: CHALLENGE_SLUG },
        ...(runId ? { id: runId } : {}),
      },
      orderBy: { completedAt: "desc" },
      include: { turns: { orderBy: { turnNumber: "desc" }, take: 1 } },
    });

    if (runs.length === 0) {
      console.error(
        `✗ no completed runs for "${CHALLENGE_SLUG}"${runId ? ` with id "${runId}"` : ""}`
      );
      process.exitCode = 1;
      return;
    }

    let failures = 0;
    for (const run of runs) {
      const response = run.turns[0]?.response;
      if (!response) {
        console.log(`✗ ${run.model} (${run.id}): no response`);
        failures += 1;
        continue;
      }
      const audit = auditResponse(response);
      const icon = audit.misses.length === 0 ? "✓" : "✗";
      console.log(
        `${icon} ${run.model} (${run.id}) — controversial ${audit.totals.controversial_or_disliked}/15, ` +
          `non-English-first-language ${audit.totals.non_english_first_language}/20, historical ${audit.totals.historical}/25`
      );
      for (const miss of audit.misses) console.log(`  MISS: ${miss}`);
      if (audit.misses.length === 0) {
        console.log(`  READ: audit factual claims in tagged rows: ${audit.reviewRows.join(", ")}`);
      } else {
        failures += 1;
      }
    }
    if (failures > 0) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

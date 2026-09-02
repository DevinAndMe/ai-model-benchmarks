// Mechanical envelope checker shared by the Speed & Accuracy batch challenges.
// It verifies the conditions a human should never have to count by eye: valid
// JSON, the complete ordered id set, required fields, closed vocabularies,
// fixed-size arrays, and requested word ranges. It deliberately does not judge
// whether the prose is useful or whether a lead was prioritized wisely.
//
//   pnpm check-trade-show-support-replies
//   pnpm check-vendor-booth-lead-cleanup -- --run <runId>

import fs from "fs";
import path from "path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";

type Asset = {
  collection: string;
  ids: string[];
  idField?: string;
  required: Record<string, "string" | "array" | "boolean" | "nullable-string">;
  enums?: Record<string, string[]>;
  arrayLengths?: Record<string, number>;
  wordRanges?: Record<string, [number, number]>;
};

function words(value: string) {
  return value.trim() ? value.trim().split(/\s+/).length : 0;
}

function extractJson(raw: string): unknown {
  const fenced = raw.trim().match(/^```(?:json)?\s*([\s\S]*?)```$/i);
  return JSON.parse(fenced ? fenced[1] : raw);
}

function matches(value: unknown, type: Asset["required"][string]) {
  if (type === "array") return Array.isArray(value);
  if (type === "boolean") return typeof value === "boolean";
  if (type === "nullable-string") return value === null || typeof value === "string";
  return typeof value === "string";
}

async function main() {
  const [slug] = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
  const runFlag = process.argv.indexOf("--run");
  const runId = runFlag >= 0 ? process.argv[runFlag + 1] : undefined;
  if (!slug) throw new Error("Pass the challenge slug as the first argument.");

  const assetPath = path.join(__dirname, "..", "challenge-defs", "assets", `${slug}.json`);
  const asset = JSON.parse(fs.readFileSync(assetPath, "utf8")) as Asset;
  const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: dbUrl }) });
  try {
    const challenge = await prisma.challenge.findUnique({ where: { slug } });
    if (!challenge) throw new Error(`No challenge with slug ${slug}. Create it first.`);
    const runs = await prisma.run.findMany({
      where: { challengeId: challenge.id, status: "completed", ...(runId ? { id: runId } : {}) },
      include: { turns: { where: { turnNumber: 1 }, take: 1 } }, orderBy: { createdAt: "asc" },
    });
    if (!runs.length) {
      console.log(`No completed ${slug} runs yet.`);
      return;
    }
    for (const run of runs) {
      const raw = run.turns[0]?.response ?? "";
      console.log(`\n── ${run.model}  ${run.id}`);
      let response: Record<string, unknown>;
      try { response = extractJson(raw) as Record<string, unknown>; }
      catch (error) { console.log(`  PARSE FAILED — ${String(error)}`); continue; }
      const rows = response[asset.collection];
      if (!Array.isArray(rows)) { console.log(`  MISSING ARRAY — expected ${asset.collection}`); continue; }
      const idField = asset.idField ?? "id";
      const gotIds = rows.map((row) => typeof row === "object" && row ? (row as Record<string, unknown>)[idField] : undefined);
      const problems: string[] = [];
      if (rows.length !== asset.ids.length) problems.push(`rows ${rows.length}/${asset.ids.length}`);
      if (gotIds.some((id, i) => id !== asset.ids[i])) problems.push("ids missing, altered, duplicated, or reordered");
      let fieldErrors = 0, enumErrors = 0, sizeErrors = 0, wordErrors = 0;
      for (const row of rows) {
        if (!row || typeof row !== "object" || Array.isArray(row)) { fieldErrors++; continue; }
        const record = row as Record<string, unknown>;
        for (const [field, type] of Object.entries(asset.required)) if (!matches(record[field], type)) fieldErrors++;
        for (const [field, values] of Object.entries(asset.enums ?? {})) if (typeof record[field] === "string" && !values.includes(record[field] as string)) enumErrors++;
        for (const [field, expected] of Object.entries(asset.arrayLengths ?? {})) if (Array.isArray(record[field]) && record[field].length !== expected) sizeErrors++;
        for (const [field, [min, max]] of Object.entries(asset.wordRanges ?? {})) {
          if (typeof record[field] === "string") { const count = words(record[field]); if (count < min || count > max) wordErrors++; }
        }
      }
      if (fieldErrors) problems.push(`${fieldErrors} required-field type miss(es)`);
      if (enumErrors) problems.push(`${enumErrors} closed-vocabulary miss(es)`);
      if (sizeErrors) problems.push(`${sizeErrors} fixed-array-size miss(es)`);
      if (wordErrors) problems.push(`${wordErrors} word-range miss(es)`);
      console.log(problems.length ? `  GATE ✗ ${problems.join("; ")}` : "  GATE ✓ complete, ordered, and mechanically valid");
    }
  } finally { await prisma.$disconnect(); }
}

main().catch((error) => { console.error(error); process.exit(1); });

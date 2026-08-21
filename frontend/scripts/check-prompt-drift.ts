// Has a prompt been edited in the app UI since its defs file was last synced?
//
//   pnpm check-prompt-drift            # every challenge-defs/*.json
//   pnpm check-prompt-drift clip-audits.json
//
// ─── The failure this exists for ────────────────────────────────────────────
//
// Prompts have two homes and only one of them is in git. `challenge-defs/*.json`
// points at a markdown file per challenge; the challenge edit form writes
// straight to `Challenge.openingPrompt` and files a `ChallengeVersion`. Editing
// in the UI is a perfectly good thing to do — it is where a prompt gets fixed
// between takes — but it leaves the markdown file behind, and nothing says so.
//
// Then `pnpm create-challenges <defs> --update` reads the stale file, sees text
// that differs from the row, and does exactly what it is built to do: files the
// OLD text as a NEW version. On 2026-08-21 that reverted `stream-audit-consultant`
// from its v1.3 UI edit and `ad-teardown` from v1.5 and v1.6 — a "less whimsical
// prompt" pass — in one command, while printing `prompt bumped to`, which reads
// like progress. Both were restored from their `ChallengeVersion` snapshots, but
// only because nothing had answered the bad versions yet. An hour later and a
// recorded round would have been asked a question its author had already retired.
//
// `--dry-run --update` does not catch this: it prints "would update" for every
// row and says nothing about which prompts it is about to bump. Hence this.
//
// ─── The rule ───────────────────────────────────────────────────────────────
//
// Run this BEFORE `create-challenges --update`, and before editing any prompt
// markdown. On a `drift` finding, sync the UI text down to the markdown file and
// commit that on its own — then make the edit you actually came to make, on top
// of what the app really holds. `--sync` does the copying for you.
//
// Read-only unless `--sync` is passed. It never touches the database.

import path from "path";
import fs from "fs/promises";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";

const DEFS_DIR = path.join(__dirname, "..", "challenge-defs");

type Verdict = "ok" | "drift" | "missing-row" | "no-prompt-file";

type Finding = {
  defsFile: string;
  slug: string;
  verdict: Verdict;
  /** The live version in the database, for the report line. */
  version?: string;
  promptFile?: string;
  dbText?: string;
  fileText?: string;
};

/** create-challenges' own normalisation — compare what it would compare. */
function normalize(text: string): string {
  return text.replace(/\r\n/g, "\n").trim();
}

async function main() {
  const args = process.argv.slice(2);
  const sync = args.includes("--sync");
  const named = args.filter((a) => !a.startsWith("--"));

  const files = named.length
    ? named.map((n) => path.basename(n))
    : (await fs.readdir(DEFS_DIR)).filter((f) => f.endsWith(".json"));

  const prisma = new PrismaClient({
    adapter: new PrismaLibSql({ url: process.env.DATABASE_URL ?? "file:dev.db" }),
  });

  const findings: Finding[] = [];

  for (const file of files.sort()) {
    const full = path.join(DEFS_DIR, file);
    let defs: {
      defaults?: { promptFile?: string };
      challenges: { slug?: string; title: string; promptFile?: string }[];
    };
    try {
      defs = JSON.parse(await fs.readFile(full, "utf8"));
    } catch {
      continue; // not a defs file (assets, judge-notes, …)
    }
    if (!Array.isArray(defs.challenges)) continue;

    for (const def of defs.challenges) {
      const slug = def.slug ?? "";
      const promptFile = def.promptFile ?? defs.defaults?.promptFile;
      if (!slug) continue;

      if (!promptFile) {
        findings.push({ defsFile: file, slug, verdict: "no-prompt-file" });
        continue;
      }

      const row = await prisma.challenge.findUnique({
        where: { slug },
        select: { openingPrompt: true, majorVersion: true, minorVersion: true },
      });
      if (!row) {
        findings.push({ defsFile: file, slug, verdict: "missing-row", promptFile });
        continue;
      }

      const version = `v${row.majorVersion}.${row.minorVersion}`;
      const fileText = normalize(await fs.readFile(path.resolve(DEFS_DIR, promptFile), "utf8"));
      const dbText = normalize(row.openingPrompt ?? "");

      findings.push({
        defsFile: file,
        slug,
        verdict: fileText === dbText ? "ok" : "drift",
        version,
        promptFile,
        dbText,
        fileText,
      });
    }
  }

  await prisma.$disconnect();

  const drifted = findings.filter((f) => f.verdict === "drift");
  const broken = findings.filter((f) => f.verdict === "missing-row" || f.verdict === "no-prompt-file");

  console.log("");
  let currentFile = "";
  for (const f of findings) {
    if (f.defsFile !== currentFile) {
      currentFile = f.defsFile;
      console.log(`  ${currentFile}`);
    }
    const mark =
      f.verdict === "ok" ? "  ok    " : f.verdict === "drift" ? "  DRIFT " : "  ?     ";
    const note =
      f.verdict === "drift"
        ? `${f.version} in the app differs from ${f.promptFile}` +
          ` (${f.dbText!.length} chars vs ${f.fileText!.length})`
        : f.verdict === "missing-row"
          ? "in the defs file but not in the database — run create-challenges"
          : f.verdict === "no-prompt-file"
            ? "no promptFile (inline openingPrompt, or manual-only) — not checked"
            : `${f.version}`;
    console.log(`${mark}${f.slug.padEnd(32)} ${note}`);
  }

  console.log("");
  if (!drifted.length) {
    console.log(
      `  no drift — ${findings.filter((f) => f.verdict === "ok").length} prompt(s) match the database.` +
        (broken.length ? ` ${broken.length} not checked (see above).` : "")
    );
    return;
  }

  if (sync) {
    for (const f of drifted) {
      await fs.writeFile(path.resolve(DEFS_DIR, f.promptFile!), f.dbText! + "\n");
      console.log(`  synced ${f.slug} → ${f.promptFile}`);
    }
    console.log(
      `\n  ${drifted.length} prompt(s) written from the database.` +
        `\n  COMMIT THIS ON ITS OWN before making any further prompt edit — the diff is` +
        `\n  the record of what was changed in the UI, and it is worth reading.`
    );
    return;
  }

  console.log(
    `  ${drifted.length} prompt(s) drifted. The app holds the newer text.\n\n` +
      `  DO NOT run \`create-challenges --update\` yet: it reads the markdown file,\n` +
      `  and it would file the older text as a new version.\n\n` +
      `  Sync down, then commit that on its own:\n\n` +
      `      pnpm check-prompt-drift --sync\n` +
      `      git add challenge-defs/prompts && git commit -m "Back-sync prompts edited in the UI"\n`
  );
  process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

// Grade composite challenges mechanically: no judge and no model calls.
//
//   pnpm check-composite python-quick-ten --self-test     prove the key works
//   pnpm check-composite python-quick-ten                 grade and print, write nothing
//   pnpm check-composite python-quick-ten --write         also store the scores
//   pnpm check-composite python-quick-ten --session <id>  only one round
//   pnpm check-composite python-quick-ten --failures      print why each answer failed
//   pnpm check-composite python-quick-ten --new           only runs with no score yet
//
// A question passes or fails on each take. The run's score is the share of its
// answered questions that passed, as a percent. A question that never got a
// response from the provider is reported separately and left out of the score. An
// empty answer, as when thinking used up the token limit, counts as wrong.

import "dotenv/config";
import fs from "fs";
import { pathToFileURL } from "url";
import path from "path";
import { prisma } from "../src/lib/db";
import { compositeSlot, compositeTakes, entrantKey, parseCompositeMeta, parseCompositePrompt } from "../src/lib/composite";
import { assertDockerReady, gradePython } from "./composite/gradePython";
import { assertRustReady, gradeRust } from "./composite/gradeRust";
import { gradeJson } from "./composite/gradeJson";
import { Browser, gradeTailwind } from "./composite/gradeTailwind";
import type { JsonPart, PartVerdict, PythonPart, RustPart, TailwindPart } from "./composite/types";

type Key =
  | { grader: "python"; parts: PythonPart[] }
  | { grader: "rust"; parts: RustPart[] }
  | { grader: "json"; parts: JsonPart[] }
  | { grader: "tailwind"; parts: TailwindPart[] };

const FENCE_LANGUAGE = { python: "python", rust: "rust", json: "json", tailwind: "html" };

const AUTO_PREFIX = "[Auto-graded by check-composite]";

async function loadKey(slug: string): Promise<Key> {
  const file = path.resolve("challenge-defs/assets/composite", `${slug}.ts`);
  if (!fs.existsSync(file)) throw new Error(`No answer key at ${file}`);
  return (await import(pathToFileURL(file).href)) as Key;
}

function fence(lang: string, code: string) {
  return "```" + lang + "\n" + code + "\n```";
}

async function makeGrader(key: Key) {
  if (key.grader === "python") {
    assertDockerReady();
    return {
      grade: (part: number, response: string) => gradePython(key.parts[part], response),
      close: () => {},
    };
  }
  if (key.grader === "rust") {
    assertRustReady();
    return {
      grade: (part: number, response: string) => gradeRust(key.parts[part], response),
      close: () => {},
    };
  }
  if (key.grader === "json") {
    return {
      grade: async (part: number, response: string) => gradeJson(key.parts[part], response),
      close: () => {},
    };
  }
  const browser = await Browser.launch();
  return {
    grade: (part: number, response: string) => gradeTailwind(browser, key.parts[part], response),
    close: () => browser.close(),
  };
}

async function selfTest(key: Key): Promise<boolean> {
  const lang = FENCE_LANGUAGE[key.grader];
  const grader = await makeGrader(key);
  let ok = true;
  for (let i = 0; i < key.parts.length; i++) {
    const part = key.parts[i];
    const good = [part.reference, ...(part.alternates ?? [])];
    for (const [n, answer] of good.entries()) {
      const v = await grader.grade(i, fence(lang, answer));
      if (!v.pass) {
        ok = false;
        console.log(`✗ ${part.id}: correct answer ${n + 1} fails: ${v.reason}`);
      }
    }
    for (const [n, answer] of part.wrong.entries()) {
      const v = await grader.grade(i, fence(lang, answer));
      if (v.pass) {
        ok = false;
        console.log(`✗ ${part.id}: wrong answer ${n + 1} passes`);
      }
    }
    console.log(`  ${part.id}: ${good.length} correct, ${part.wrong.length} wrong checked`);
  }
  grader.close();
  return ok;
}

async function main() {
  const argv = process.argv.slice(2);
  const slug = argv[0];
  if (!slug || slug.startsWith("--")) {
    console.error("usage: pnpm check-composite <slug> [--self-test] [--write] [--session <id>]");
    process.exit(2);
  }
  const flag = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : null;
  };
  const write = argv.includes("--write");
  const showFailures = argv.includes("--failures");
  const key = await loadKey(slug);

  if (argv.includes("--self-test")) {
    const ok = await selfTest(key);
    console.log(ok ? "\nKey holds." : "\nKey has problems.");
    process.exitCode = ok ? 0 : 1;
    return;
  }

  const session = flag("--session");
  const runs = await prisma.run.findMany({
    where: {
      challenge: { slug },
      status: "completed",
      ...(session ? { arenaSessionId: session } : {}),
      ...(argv.includes("--new") ? { finalScore: null } : {}),
    },
    orderBy: { startedAt: "asc" },
    include: {
      challenge: { select: { maxTurns: true } },
      challengeVersion: { select: { openingPrompt: true } },
      turns: { orderBy: { turnNumber: "asc" } },
    },
  });

  const grader = await makeGrader(key);
  const rows: { model: string; score: number; line: string; empty: number; missing: number; output: number; cost: number }[] = [];

  for (const run of runs) {
    const prompt = parseCompositePrompt(run.challengeVersion?.openingPrompt ?? "");
    if (prompt.parts.length !== key.parts.length) {
      console.log(`! ${run.model} ${run.id}: prompt has ${prompt.parts.length} questions, key has ${key.parts.length}. Skipped.`);
      continue;
    }
    const takes = compositeTakes(run.challenge.maxTurns, prompt.parts.length);
    const perPart = key.parts.map(() => ({ pass: 0, total: 0 }));
    const failures: string[] = [];
    let empty = 0;

    for (const turn of run.turns) {
      const { part, take } = compositeSlot(turn.turnNumber, takes);
      if (part >= key.parts.length) continue;
      const verdict: PartVerdict = await grader.grade(part, turn.response);
      if (!turn.response.trim()) empty++;
      perPart[part].total++;
      if (verdict.pass) perPart[part].pass++;
      else failures.push(`${key.parts[part].id} take ${take + 1}: ${verdict.reason}`);
      if (showFailures && !verdict.pass) {
        console.log(`${run.model}  ${key.parts[part].id} take ${take + 1}: ${verdict.reason}`);
      }
      if (write) {
        await prisma.turn.update({ where: { id: turn.id }, data: { rawScore: verdict.pass ? 1 : 0 } });
      }
    }

    const answered = perPart.reduce((n, p) => n + p.total, 0);
    const passed = perPart.reduce((n, p) => n + p.pass, 0);
    const expected = key.parts.length * takes;
    const score = answered ? (passed / answered) * 100 : 0;

    if (write && answered) {
      await prisma.run.update({
        where: { id: run.id },
        data: {
          finalScore: Math.round(score * 10) / 10,
          scoreNotes:
            `${AUTO_PREFIX} ${new Date().toISOString().slice(0, 10)}\n\n` +
            `${passed} of ${answered} answers passed` +
            (answered < expected ? `; ${expected - answered} have no answer (provider failure or spend cap)` : "") +
            `.\n\n` +
            (failures.length ? failures.map((f) => `- ${f}`).join("\n") : "No failures."),
        },
      });
    }

    const meta = parseCompositeMeta(run.externalMeta);
    rows.push({
      model: `${entrantKey(run.model, meta)}${meta?.host ? ` | ${meta.host.quantization}` : ""}`,
      score,
      line: perPart.map((p) => (p.total ? String(p.pass) : "-")).join(" "),
      empty,
      missing: expected - answered,
      output: answered ? Math.round(run.totalOutputTokens / answered) : 0,
      cost: run.totalCostUsd,
    });
  }
  grader.close();

  console.log(`\n${slug}: passes per question, out of the takes run`);
  console.log(`questions: ${key.parts.map((p) => p.id).join(", ")}\n`);
  for (const r of rows.sort((a, b) => b.score - a.score)) {
    console.log(
      `${r.score.toFixed(1).padStart(5)}%  ${r.model.padEnd(68)} ${r.line}   ` +
        `empty ${r.empty}  unanswered ${r.missing}  avg ${r.output} tok  $${r.cost.toFixed(4)}`
    );
  }
  console.log(write ? "\nScores written." : "\nNothing written. Add --write to store the scores.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

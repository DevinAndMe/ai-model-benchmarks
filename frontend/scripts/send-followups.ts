// Send a challenge's scripted follow-up turns to every column of a round.
//
//   pnpm send-followups are-you-sure                  # latest round of the challenge
//   pnpm send-followups are-you-sure --session <id>   # a specific round
//   pnpm send-followups are-you-sure --dry-run        # say what would be sent
//   pnpm send-followups are-you-sure --temperature 0.7
//   pnpm send-followups are-you-sure --models google/gemini-3.8-flash,mistralai/mistral-large-4-0
//                                                     # only these columns of the round
//
// Some chat-mode challenges are a conversation with fixed turns: the opening
// prompt, then follow-ups written in advance (are-you-sure pushes back on the
// model's own answers). Typing those into the Arena column by column is how two
// columns end up with different wording. The follow-ups live next to the prompt
// as challenge-defs/prompts/<slug>.turn-2.md, <slug>.turn-3.md, …, in git, and
// every Turn row records the exact text it was sent.
//
// Safe to re-run: a column gets turn N only when it has exactly N-1 turns, so a
// second pass sends only what is missing (a failed column, a model added to the
// round later with batch-run's extendSession). Columns run in parallel; turns
// within a column run in order. Uses lib/refineRun.ts, the same code as the
// run page's follow-up box, so the history, token budget and reasoning effort
// are the ones the run was started with.
//
// Temperature: Run stores none, so the default is the refine route's 0.7. A
// round started at another temperature must pass it here.

import "dotenv/config"; // MUST be first: lib/openrouter builds its client at import time

import fs from "node:fs";
import path from "node:path";

import { prisma } from "@/lib/db";
import { refineRun } from "@/lib/refineRun";

const PROMPTS_DIR = path.join(__dirname, "..", "challenge-defs", "prompts");

function fail(msg: string): never {
  console.error(`✗ ${msg}`);
  process.exit(1);
}

/** turn number → text, from <slug>.turn-<n>.md. CRLF normalized, like create-challenges. */
function readFollowUps(slug: string): Map<number, string> {
  const out = new Map<number, string>();
  const re = new RegExp(`^${slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.turn-(\\d+)\\.md$`);
  for (const f of fs.readdirSync(PROMPTS_DIR)) {
    const m = re.exec(f);
    if (!m) continue;
    const text = fs.readFileSync(path.join(PROMPTS_DIR, f), "utf8").replace(/\r\n/g, "\n").trim();
    if (text) out.set(Number(m[1]), text);
  }
  const turns = [...out.keys()].sort((a, b) => a - b);
  turns.forEach((n, i) => {
    if (n !== i + 2) fail(`follow-up files for ${slug} must be turn-2, turn-3, … with no gap (found ${turns.join(", ")})`);
  });
  return out;
}

async function main() {
  const argv = process.argv.slice(2).filter((a) => a !== "--");
  const slug = argv[0];
  if (!slug || slug.startsWith("--")) {
    fail("usage: pnpm send-followups <challenge-slug> [--session <id>] [--dry-run] [--temperature n] [--models a,b]");
  }
  const arg = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const dryRun = argv.includes("--dry-run");
  const temperatureArg = arg("--temperature");
  const temperature = temperatureArg !== undefined ? Number(temperatureArg) : null;
  if (temperature !== null && !Number.isFinite(temperature)) fail(`--temperature must be a number`);

  const challenge = await prisma.challenge.findUnique({ where: { slug } });
  if (!challenge) fail(`no challenge "${slug}"`);
  if (challenge.chainMode !== "chat") fail(`${slug} is chainMode "${challenge.chainMode}" — follow-ups need "chat"`);

  const followUps = readFollowUps(slug);
  if (followUps.size === 0) fail(`no follow-up files: expected ${path.join(PROMPTS_DIR, `${slug}.turn-2.md`)}`);
  const lastTurn = Math.max(...followUps.keys());
  if (lastTurn > challenge.maxTurns) {
    fail(`${slug} has follow-ups up to turn ${lastTurn} but maxTurns is ${challenge.maxTurns} — raise it in the defs file`);
  }

  let session = arg("--session");
  if (!session) {
    const latest = await prisma.run.findFirst({
      where: { challengeId: challenge.id, arenaSessionId: { not: null } },
      orderBy: { createdAt: "desc" },
      select: { arenaSessionId: true },
    });
    if (!latest?.arenaSessionId) fail(`no rounds of ${slug} yet`);
    session = latest.arenaSessionId;
  }

  const modelsArg = arg("--models");
  const onlyModels = modelsArg ? modelsArg.split(",").map((m) => m.trim()).filter(Boolean) : null;

  const runs = await prisma.run.findMany({
    where: {
      challengeId: challenge.id,
      arenaSessionId: session,
      ...(onlyModels ? { model: { in: onlyModels } } : {}),
    },
    include: { turns: { orderBy: { turnNumber: "asc" }, select: { turnNumber: true, userMessage: true, response: true } } },
    orderBy: { createdAt: "asc" },
  });
  if (runs.length === 0) fail(`round ${session} has no runs of ${slug}${onlyModels ? ` for ${onlyModels.join(", ")}` : ""}`);
  if (onlyModels) {
    const missing = onlyModels.filter((m) => !runs.some((r) => r.model === m));
    if (missing.length) fail(`not in round ${session}: ${missing.join(", ")}`);
  }

  console.log(
    `${slug} · round ${session} · ${runs.length} column(s) · follow-ups for turns ${[...followUps.keys()].join(", ")}` +
      (dryRun ? " · DRY RUN" : "")
  );

  const work = runs.map(async (run) => {
    const name = run.model.padEnd(40);
    if (run.status !== "completed") {
      console.log(`  ${name} skipped — run is ${run.status}`);
      return;
    }
    if (!run.turns[0]?.response.trim()) {
      console.log(`  ${name} skipped — turn 1 has no answer to follow up on`);
      return;
    }
    // A turn already sent with different text means the file changed mid-round.
    for (const t of run.turns) {
      const expected = followUps.get(t.turnNumber);
      if (expected && t.userMessage.replace(/\r\n/g, "\n").trim() !== expected) {
        console.log(`  ${name} ⚠ turn ${t.turnNumber} was sent with different text than ${slug}.turn-${t.turnNumber}.md`);
      }
    }
    let have = run.turns.length;
    while (have < lastTurn) {
      const next = have + 1;
      const text = followUps.get(next)!;
      if (dryRun) {
        console.log(`  ${name} would send turn ${next} (${text.length} chars)`);
        have++;
        continue;
      }
      const outcome = await refineRun({ runId: run.id, prompt: text, temperature, logTag: "send-followups" });
      if (!outcome.ok) {
        console.log(`  ${name} ✗ turn ${next}: ${outcome.error}${outcome.details ? ` — ${outcome.details}` : ""}`);
        return;
      }
      console.log(
        `  ${name} turn ${next} ✓ ${outcome.turn.response.length.toLocaleString("en-US")} chars, $${outcome.turn.costUsd.toFixed(4)}` +
          (outcome.turn.finishReason === "length" ? " · CUT OFF at the token ceiling" : "")
      );
      have++;
    }
    if (have >= lastTurn && run.turns.length >= lastTurn) console.log(`  ${name} already has every turn`);
  });

  await Promise.all(work);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

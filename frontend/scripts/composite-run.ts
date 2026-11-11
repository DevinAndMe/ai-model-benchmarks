// Run composite challenges with each entrant pinned to one host and thinking setting.
//
//   pnpm composite-run batch-plans/<plan>.json --dry-run
//   pnpm composite-run batch-plans/<plan>.json
//   pnpm composite-run batch-plans/<plan>.json --yes     when the worst case is over maxSpendUsd
//   pnpm composite-run batch-plans/<plan>.json --fill [--fill-usd 0.10]
//
// maxSpendUsd stops the plan on actual spend. maxUsdPerRun stops one entrant's run.
//
// A run stopped by its cap skips its last questions, which are the hardest ones, so its
// score covers an easier set than its neighbors. --fill sends only the unanswered
// questions into the same run and stops sending once it has spent --fill-usd on that run.
// Answers already in flight can pass that amount. check-composite --new then regrades it.
//
// pnpm batch-run treats a model as one column in a round. Here one model can appear
// several times, because a host, a quantization or a thinking setting makes a
// different result: "qwen3.8-27b on DeepInfra bf16 with thinking off" is an entrant.
//
// Host details are read live from OpenRouter when the plan starts, so each run records
// the quantization the host stated that day. Re-running a plan skips entrants that
// already completed in that plan's rounds, so an interrupted plan can simply be run again.
//
// Plan:
//   {
//     "name": "...",
//     "challenges": ["python-quick-ten"],
//     "sessions": { "python-quick-ten": "<fixed uuid>" },
//     "temperature": 0.7,
//     "maxSpendUsd": 3,
//     "maxUsdPerRun": 0.25,
//     "entrants": [{ "model": "qwen/qwen3.5-9b", "host": "deepinfra/bf16", "thinking": "none" }]
//   }
// `thinking` is any rung of lib/reasoningEffort.ts. Leave it out to send no reasoning
// field, which keeps the host's own default.

import "dotenv/config"; // MUST be first, as in batch-run.ts: lib/openrouter reads the key at load.
import fs from "node:fs";

import { prisma } from "@/lib/db";
import { executeRun, fillCompositeRun } from "@/lib/runExecution";
import {
  COMPOSITE_SPEND_CAP_ERROR,
  compositeTakes,
  entrantKey,
  parseCompositeMeta,
  parseCompositePrompt,
  type CompositeHost,
} from "@/lib/composite";
import { isReasoningEffort, type ReasoningEffort } from "@/lib/reasoningEffort";

type Entrant = { model: string; host: string; thinking?: string; maxUsdPerRun?: number };
type Plan = {
  name: string;
  challenges: string[];
  sessions: Record<string, string>;
  temperature?: number;
  maxSpendUsd: number;
  maxUsdPerRun: number;
  concurrency?: number;
  entrants: Entrant[];
};

type Endpoint = {
  tag: string;
  provider_name: string;
  quantization: string | null;
  status: number;
  uptime_last_1d: number | null;
  context_length: number | null;
  max_completion_tokens: number | null;
  supported_parameters: string[];
  pricing: { prompt: string; completion: string };
};

const money = (n: number) => `$${n.toFixed(n < 0.1 ? 4 : 2)}`;

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

async function loadEndpoints(model: string): Promise<Endpoint[]> {
  const res = await fetch(`https://openrouter.ai/api/v1/models/${model}/endpoints`);
  if (!res.ok) fail(`${model}: OpenRouter returned ${res.status} for its endpoints`);
  return ((await res.json()) as { data: { endpoints: Endpoint[] } }).data.endpoints;
}

async function fillGaps(plan: Plan, maxUsd: number, dryRun: boolean) {
  // Sessions are shared by every plan that ever ran a topic, so only this plan's own
  // entrants count: filling another plan's runs would re-send (and bill) its questions,
  // and summing their spend would trip this plan's ceiling before anything is sent.
  const planEntrants = new Set(plan.entrants.map((e) => [e.model, e.host, e.thinking ?? "default"].join(" | ")));
  const runs = (
    await prisma.run.findMany({
      where: { arenaSessionId: { in: Object.values(plan.sessions) }, status: "completed" },
      orderBy: { totalCostUsd: "asc" },
      select: { id: true, model: true, totalCostUsd: true, externalMeta: true, challenge: { select: { slug: true } } },
    })
  ).filter((r) => planEntrants.has(entrantKey(r.model, parseCompositeMeta(r.externalMeta))));
  let spent = runs.reduce((sum, r) => sum + r.totalCostUsd, 0);
  const gaps = runs.filter((r) => (parseCompositeMeta(r.externalMeta)?.missing.length ?? 0) > 0);
  console.log(`${gaps.length} runs have unanswered questions. The plan has spent ${money(spent)} of ${money(plan.maxSpendUsd)}.`);

  for (const run of gaps) {
    const meta = parseCompositeMeta(run.externalMeta)!;
    const name = `${run.challenge.slug} · ${entrantKey(run.model, meta)}`;
    if (dryRun) {
      console.log(`  ${name}: ${meta.missing.length} questions, up to ${money(maxUsd)} more`);
      continue;
    }
    if (spent >= plan.maxSpendUsd) {
      console.log(`Stopping: ${money(spent)} spent, over the plan ceiling.`);
      break;
    }
    const result = await fillCompositeRun({ runId: run.id, maxUsd, logTag: "composite-run" });
    spent += result.costUsd;
    console.log(
      `✓ ${name}: ${result.answered} of ${result.sent} answered, ${money(result.costUsd)}` +
        (result.missing.length ? `, ${result.missing.length} still unanswered` : "") +
        (result.spendCapHit ? "  ! spend cap reached" : "")
    );
  }
  console.log(dryRun ? "--dry-run: nothing was run." : `\nThe plan has now spent ${money(spent)}. Grade with check-composite --new --write.`);
}

async function main() {
  const argv = process.argv.slice(2);
  const file = argv.find((a) => !a.startsWith("--") && argv[argv.indexOf(a) - 1] !== "--fill-usd");
  if (!file) fail("usage: pnpm composite-run <plan.json> [--dry-run] [--yes] [--fill [--fill-usd 0.10]]");
  const dryRun = argv.includes("--dry-run");
  const plan = JSON.parse(fs.readFileSync(file, "utf8")) as Plan;
  const temperature = plan.temperature ?? 0.7;

  if (argv.includes("--fill")) {
    const i = argv.indexOf("--fill-usd");
    const maxUsd = i >= 0 ? Number(argv[i + 1]) : 0.1;
    if (!(maxUsd > 0)) fail("--fill-usd needs a positive amount");
    await fillGaps(plan, maxUsd, dryRun);
    return;
  }

  // Every entrant is checked before anything is spent, because a typo found halfway
  // through a plan leaves a table that cannot be compared.
  const endpoints = new Map<string, Endpoint[]>();
  for (const model of new Set(plan.entrants.map((e) => e.model))) {
    endpoints.set(model, await loadEndpoints(model));
  }

  const resolved = plan.entrants.map((entrant) => {
    const endpoint = endpoints.get(entrant.model)!.find((e) => e.tag === entrant.host);
    if (!endpoint) {
      fail(`${entrant.model}: no endpoint tagged ${entrant.host}. It has: ${endpoints.get(entrant.model)!.map((e) => e.tag).join(", ")}`);
    }
    if (entrant.thinking !== undefined && !isReasoningEffort(entrant.thinking)) {
      fail(`${entrant.model}: "${entrant.thinking}" is not a thinking rung`);
    }
    if (entrant.thinking && !endpoint.supported_parameters.includes("reasoning")) {
      fail(`${entrant.model} on ${entrant.host}: this host takes no reasoning parameter, so thinking "${entrant.thinking}" could not be honored`);
    }
    const host: CompositeHost = {
      tag: endpoint.tag,
      name: endpoint.provider_name,
      quantization: endpoint.quantization ?? "unknown",
      contextLength: endpoint.context_length,
    };
    return { ...entrant, endpoint, host, thinking: (entrant.thinking ?? null) as ReasoningEffort | null };
  });

  // Worst case: every question burns its token limit, up to the per-run spend cap.
  const jobs: { challenge: { id: string; slug: string; versionId: string; maxTokens: number }; entrant: (typeof resolved)[number]; ceiling: number }[] = [];
  let estimate = 0;
  console.log(`\n${plan.name}\n`);
  for (const slug of plan.challenges) {
    const challenge = await prisma.challenge.findUnique({
      where: { slug },
      include: { versions: { orderBy: [{ majorVersion: "desc" }, { minorVersion: "desc" }], take: 1 } },
    });
    if (!challenge || challenge.chainMode !== "composite") fail(`${slug} is not a composite challenge`);
    const session = plan.sessions[slug];
    if (!session) fail(`The plan has no session for ${slug}`);
    const version = challenge.versions[0];
    const parts = parseCompositePrompt(version.openingPrompt).parts.length;
    const calls = parts * compositeTakes(challenge.maxTurns, parts);
    const maxTokens = challenge.defaultMaxTokens ?? 8000;

    const done = await prisma.run.findMany({
      where: { challengeId: challenge.id, arenaSessionId: session, status: "completed" },
      select: { model: true, externalMeta: true },
    });
    const finished = new Set(done.map((r) => entrantKey(r.model, parseCompositeMeta(r.externalMeta))));

    console.log(`${slug} v${version.majorVersion}.${version.minorVersion}, ${calls} calls per entrant, ${maxTokens} tokens per answer`);
    for (const entrant of resolved) {
      const key = [entrant.model, entrant.host.tag, entrant.thinking ?? "default"].join(" | ");
      const label = `  ${key.padEnd(62)} ${entrant.host.quantization.padEnd(8)}`;
      if (finished.has(key)) {
        console.log(`${label} already done`);
        continue;
      }
      const limit = Math.min(maxTokens, entrant.endpoint.max_completion_tokens ?? maxTokens);
      const worst =
        calls * (Number(entrant.endpoint.pricing.prompt) * 400 + Number(entrant.endpoint.pricing.completion) * limit);
      const cap = entrant.maxUsdPerRun ?? plan.maxUsdPerRun;
      const ceiling = Math.min(worst, cap);
      estimate += ceiling;
      const warning = entrant.endpoint.status < 0 ? `  ! host status ${entrant.endpoint.status}` : "";
      console.log(`${label} ≤ ${money(ceiling)}${warning}`);
      jobs.push({
        challenge: { id: challenge.id, slug, versionId: version.id, maxTokens: limit },
        entrant,
        ceiling,
      });
    }
    console.log();
  }

  console.log(`worst case ≤ ${money(estimate)} for ${jobs.length} runs (plan ceiling ${money(plan.maxSpendUsd)})`);
  if (dryRun) {
    console.log("--dry-run: nothing was run.");
    return;
  }
  if (estimate > plan.maxSpendUsd && !argv.includes("--yes")) {
    fail(`The worst case is over maxSpendUsd. Pass --yes to run anyway and stop once ${money(plan.maxSpendUsd)} has been spent.`);
  }

  // Cheapest first, so hitting the spend ceiling costs the expensive rows and not
  // a whole table of cheap ones.
  jobs.sort((a, b) => a.ceiling - b.ceiling);

  let spent = 0;
  let next = 0;
  const concurrency = plan.concurrency ?? 3;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, jobs.length) }, async () => {
      for (let i = next++; i < jobs.length; i = next++) {
        const { challenge, entrant } = jobs[i];
        const name = `${challenge.slug} · ${entrant.model} on ${entrant.host.tag} · ${entrant.thinking ?? "default"}`;
        const started = Date.now();
        const outcome = await executeRun({
          challengeId: challenge.id,
          challengeVersionId: challenge.versionId,
          model: entrant.model,
          maxTokens: challenge.maxTokens,
          temperature,
          reasoningEffort: entrant.thinking,
          arenaSessionId: plan.sessions[challenge.slug],
          host: entrant.host,
          maxUsdPerRun: entrant.maxUsdPerRun ?? plan.maxUsdPerRun,
          logTag: "composite-run",
        });
        const seconds = Math.round((Date.now() - started) / 1000);
        if (!outcome.ok) {
          console.log(`✗ ${name}: ${outcome.details ?? outcome.error}`);
          continue;
        }

        const run = await prisma.run.findUniqueOrThrow({
          where: { id: outcome.run.id },
          select: {
            totalCostUsd: true,
            externalMeta: true,
            turns: { select: { response: true, finishReason: true, providerName: true } },
          },
        });
        spent += run.totalCostUsd;
        const meta = parseCompositeMeta(run.externalMeta);
        const empty = run.turns.filter((t) => !t.response.trim()).length;
        const cutOff = run.turns.filter((t) => t.finishReason === "length").length;
        const strays = [...new Set(run.turns.map((t) => t.providerName).filter((p) => p && p !== entrant.host.name))];
        const unsent = meta?.missing.filter((m) => m.error === COMPOSITE_SPEND_CAP_ERROR).length ?? 0;
        console.log(
          `✓ ${name}: ${run.turns.length} answers, ${empty} empty, ${cutOff} cut off, ` +
            `${(meta?.missing.length ?? 0) - unsent} no response, ${unsent} unsent, ${meta?.reasoningTokens ?? 0} reasoning tokens, ` +
            `${money(run.totalCostUsd)}, ${seconds}s` +
            (meta?.spendCapHit ? "  ! spend cap reached" : "") +
            (strays.length ? `  ! answered by ${strays.join(", ")}` : "")
        );
        // Runs in flight finish, so the total can pass this by up to their per-run caps.
        if (spent > plan.maxSpendUsd) {
          console.log(`Stopping: ${money(spent)} spent, over the plan ceiling.`);
          next = jobs.length;
        }
      }
    })
  );
  console.log(`\nSpent ${money(spent)}. Runs are private until published.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

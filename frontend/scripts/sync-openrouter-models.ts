// Refresh the local OpenRouter model catalog (the OpenRouterModel table that
// feeds the model picker and the /models page).
//
//   pnpm db:sync-models
//
// What it does, each run:
//   1. Fetches the full OpenRouter model feed (all output modalities).
//   2. Keeps only *generative* models — ones that output text, image, audio or
//      video. Embeddings / rerank / classifier-only models are skipped, since
//      you never benchmark them here and they only clutter the public catalog.
//   3. Upserts every kept model. A model that is past its expirationDate is
//      stored but flagged unavailable.
//   4. Sweeps: any non-manual model that was NOT in this feed (it left
//      OpenRouter, or is now non-generative) is flagged availableOnOpenRouter =
//      false. It stays in the DB for reference, but the picker stops
//      recommending it. Historical runs are untouched — Run.model is a plain
//      string, not a foreign key.
//   5. Prints a summary: new / updated / retired / skipped.
//   6. When there's anything to report, writes a timestamped changelog of models
//      added / newly expiring to ./openrouter-model-lineup-changes/<yyyyMMdd-HHmm>.md
//      — a running list of what's worth covering (or covering before it's gone).
//
// After syncing, run `pnpm db:publish-snapshot` to push the refreshed catalog
// to the public Turso DB.
//
// This script is the record keeper, not the lookout: it only sees what changed
// the moment you happen to run it. ../model-watch/ polls the same feed every 15
// minutes and pushes a notification when an unfamiliar id appears, which is the
// cue to come back here and run this.
//
// Requires OPENROUTER_API_KEY in .env.

import fs from "node:fs";
import path from "node:path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import {
  buildLineupChangesMarkdown,
  lineupFileStamp,
  type LineupModel,
} from "./lineup-changelog";
import {
  auditPresets,
  formatPresetAudit,
  judgeSlotsFrom,
  FRESHNESS_SELECT,
  JUDGE_BENCHMARK_SELECT,
  JUDGE_CHALLENGE_SELECT,
  SAVED_PRESET_PATH,
  type FreshnessRow,
} from "./presetFreshness";

type OpenRouterModel = {
  id: string;
  canonical_slug?: string | null;
  name: string;
  description: string;
  context_length: number | null;
  created: number;
  architecture: {
    input_modalities: string[];
    output_modalities: string[];
    modality: string | null;
    tokenizer: string | null;
  };
  default_parameters?: Record<string, unknown> | null;
  pricing: Record<string, unknown>;
  supported_parameters: string[];
  top_provider?: {
    context_length?: number | null;
    max_completion_tokens?: number | null;
    is_moderated?: boolean;
  } | null;
  hugging_face_id?: string | null;
  knowledge_cutoff?: string | null;
  expiration_date?: string | null;
};

// Output modalities we care about — the generative kinds the benchmark exercises
// (text-to-text, text-to-image, image-to-text, TTS, video). A model whose only
// outputs are outside this set (embeddings, rerank, …) is skipped entirely.
const GENERATIVE_OUTPUTS = new Set(["text", "image", "audio", "video"]);

function isGenerative(m: OpenRouterModel): boolean {
  const outputs = m.architecture?.output_modalities ?? [];
  return outputs.some((o) => GENERATIVE_OUTPUTS.has(o));
}

// A model still in the feed but past its announced expiration date is treated as
// gone — present today, but not something to keep recommending.
function isExpired(m: OpenRouterModel, now: Date): boolean {
  if (!m.expiration_date) return false;
  const exp = new Date(m.expiration_date);
  return Number.isFinite(exp.getTime()) && exp.getTime() < now.getTime();
}

function toLineupModel(m: OpenRouterModel): LineupModel {
  return {
    id: m.id,
    name: m.name,
    description: m.description,
    created: m.created,
    group: m.architecture?.tokenizer ?? null,
    inputModalities: m.architecture?.input_modalities ?? [],
    outputModalities: m.architecture?.output_modalities ?? [],
    contextLength: m.context_length ?? null,
    promptPrice: m.pricing?.prompt,
    completionPrice: m.pricing?.completion,
    expirationDate: m.expiration_date ?? null,
  };
}

async function main() {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    console.error("OPENROUTER_API_KEY is not set in .env — aborting.");
    process.exit(1);
  }

  const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: dbUrl }) });

  console.log("Fetching all OpenRouter models (output_modalities=all)...");
  // Default is text-only; ask for every modality so we catch image/audio/video gen models.
  const res = await fetch("https://openrouter.ai/api/v1/models?output_modalities=all", {
    headers: { Authorization: `Bearer ${apiKey}` },
  });

  if (!res.ok) {
    console.error(`OpenRouter responded ${res.status}: ${await res.text()}`);
    process.exit(1);
  }

  const { data } = (await res.json()) as { data: OpenRouterModel[] };
  console.log(`Received ${data.length} models from OpenRouter.`);

  // Snapshot the catalog before we touch it, so we can tell new from updated and
  // know which currently-available models fell out of this feed.
  const existing = await prisma.openRouterModel.findMany({
    where: { isManual: false },
    select: { id: true, availableOnOpenRouter: true, expirationDate: true },
  });
  const existingIds = new Set(existing.map((m) => m.id));
  const previouslyAvailable = new Set(
    existing.filter((m) => m.availableOnOpenRouter).map((m) => m.id)
  );
  // id → expirationDate the last sync recorded, so we can spot models that just
  // gained an expiration (null/absent → a date) — i.e. announced for removal.
  const prevExpiration = new Map(existing.map((m) => [m.id, m.expirationDate]));

  const now = new Date();
  const generative = data.filter(isGenerative);
  const skippedNonGenerative = data.length - generative.length;

  // Ids we saw in this feed as generative — the "keep" set the sweep protects.
  const seenIds = new Set(generative.map((m) => m.id));

  let created = 0;
  let updated = 0;
  let expired = 0;
  const addedModels: OpenRouterModel[] = [];
  const newlyExpiring: Array<{ m: OpenRouterModel; prev: string | null }> = [];

  for (const m of generative) {
    const available = !isExpired(m, now);
    if (!available) expired++;

    // NOTE: this object is the whole update payload, so any column absent from
    // it survives a sync untouched. That is load-bearing for the curator layer
    // (curatorSummary/curatorNote, audioInVideo/audioStandalone/audioProbedAt/
    // audioProbeDetail) and for `notes` — all local knowledge OpenRouter cannot
    // supply. Do not add them here.
    const record = {
      canonicalSlug: m.canonical_slug ?? null,
      name: m.name,
      description: m.description ?? "",
      group: m.architecture?.tokenizer ?? null,
      contextLength: m.context_length ?? null,
      maxCompletionTokens: m.top_provider?.max_completion_tokens ?? null,
      primaryModality: m.architecture?.modality ?? null,
      inputModalities: JSON.stringify(m.architecture?.input_modalities ?? []),
      outputModalities: JSON.stringify(m.architecture?.output_modalities ?? []),
      supportedParameters: JSON.stringify(m.supported_parameters ?? []),
      pricing: JSON.stringify(m.pricing ?? {}),
      defaultParameters: m.default_parameters ? JSON.stringify(m.default_parameters) : null,
      openrouterCreatedAt: new Date(m.created * 1000),
      knowledgeCutoff: m.knowledge_cutoff ?? null,
      expirationDate: m.expiration_date ?? null,
      huggingFaceId: m.hugging_face_id ?? null,
      isModerated: m.top_provider?.is_moderated ?? false,
      availableOnOpenRouter: available,
      lastSeenAt: now,
      isManual: false,
    };

    await prisma.openRouterModel.upsert({
      where: { id: m.id },
      update: record,
      create: { id: m.id, ...record },
    });

    if (existingIds.has(m.id)) {
      updated++;
      // Did this known model just gain an expiration date?
      const prevExp = prevExpiration.get(m.id) ?? null;
      if (m.expiration_date && !prevExp) {
        newlyExpiring.push({ m, prev: prevExp });
      }
    } else {
      created++;
      addedModels.push(m);
    }
  }

  // Sweep: models we had marked available but that didn't come back as generative
  // in this feed are now retired. Kept in the DB, just no longer recommended.
  const retiredIds = [...previouslyAvailable].filter((id) => !seenIds.has(id));
  if (retiredIds.length > 0) {
    const retired = await prisma.openRouterModel.findMany({
      where: { id: { in: retiredIds } },
      select: { id: true, name: true },
    });
    await prisma.openRouterModel.updateMany({
      where: { id: { in: retiredIds } },
      data: { availableOnOpenRouter: false },
    });

    console.log(`\n⚠ ${retired.length} model(s) retired (no longer in the feed):`);
    for (const r of retired.slice(0, 25)) console.log(`    ${r.id}`);
    if (retired.length > 25) console.log(`    …and ${retired.length - 25} more.`);
  }

  if (addedModels.length > 0) {
    console.log(`\n+ ${addedModels.length} new model(s):`);
    for (const m of addedModels) console.log(`    ${m.id}  (${m.name})`);
  }
  if (newlyExpiring.length > 0) {
    console.log(`\n⏳ ${newlyExpiring.length} model(s) newly given an expiration date:`);
    for (const e of newlyExpiring) console.log(`    ${e.m.id}  expires ${e.m.expiration_date}`);
  }

  const totalAvailable = await prisma.openRouterModel.count({
    where: { availableOnOpenRouter: true },
  });

  console.log("\nSync summary:");
  console.log(`  + ${created} new`);
  console.log(`  ~ ${updated} updated`);
  console.log(`  ⚠ ${retiredIds.length} retired`);
  console.log(`  · ${skippedNonGenerative} skipped (non-generative: embeddings, rerank, …)`);
  if (expired > 0) console.log(`  · ${expired} kept but flagged unavailable (past expiration date)`);
  console.log(`  = ${totalAvailable} models now available (recommended in the picker)`);

  // Drop a timestamped changelog of what's new / newly expiring for video planning.
  if (addedModels.length > 0 || newlyExpiring.length > 0) {
    const changesDir = path.join(__dirname, "..", "openrouter-model-lineup-changes");
    fs.mkdirSync(changesDir, { recursive: true });
    const stamp = lineupFileStamp(now);
    const md = buildLineupChangesMarkdown({
      now,
      totalFetched: data.length,
      generativeKept: generative.length,
      retiredCount: retiredIds.length,
      added: addedModels.map(toLineupModel),
      newlyExpiring: newlyExpiring.map((e) => ({
        model: toLineupModel(e.m),
        previousExpiration: e.prev,
      })),
    });
    fs.writeFileSync(path.join(changesDir, `${stamp}.md`), md, "utf8");
    console.log(`  📝 Lineup changes → openrouter-model-lineup-changes/${stamp}.md`);
  } else {
    console.log("  · No added or newly-expiring models — no changelog written.");
  }

  // The catalog just moved. The models this project *defaults* to did not — the
  // Arena's preselected lineup is a constant in a file, and the Round Review's
  // judge is a DB row, and the round they open is the round that gets recorded.
  // A sync is the only moment anyone is looking at this, so it is the moment to
  // say so. Read-only: see presetFreshness.ts for why it suggests and doesn't
  // swap.
  const freshnessRows = (await prisma.openRouterModel.findMany({
    select: FRESHNESS_SELECT,
  })) as FreshnessRow[];
  const presetReport = formatPresetAudit(
    auditPresets(freshnessRows, {
      savedPresetPath: SAVED_PRESET_PATH,
      judges: judgeSlotsFrom(
        await prisma.benchmark.findMany({ select: JUDGE_BENCHMARK_SELECT }),
        await prisma.challenge.findMany({ select: JUDGE_CHALLENGE_SELECT })
      ),
    })
  );
  if (presetReport) console.log(presetReport);

  console.log("\nRun `pnpm db:publish-snapshot` to push the refreshed catalog to the public site.");

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

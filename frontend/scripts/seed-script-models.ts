// Register the script-backed image models (see src/lib/scriptModels.ts) in the
// local model catalog so they show up in every model picker.
//
//   pnpm db:seed-script-models
//
// WHY THIS WORKS THE WAY IT DOES
// The pickers all read GET /api/admin/models, which serves the OpenRouterModel
// table. Rather than teach every picker about a second source, we insert the
// script models as ordinary catalog rows flagged `isManual: true`. Two existing
// behaviours make that safe:
//
//   - `availableOnOpenRouter` defaults to true, so they're "recommended" and
//     appear in the pickers without any query change.
//   - `db:sync-models`' retire sweep only inspects `isManual: false` rows, so an
//     OpenRouter catalog refresh will never flag these unavailable — even though
//     OpenRouter has never heard of them.
//
// Re-running this is safe: it upserts, and deliberately does NOT touch
// `openrouterCreatedAt` on rows that already exist (see below).
//
// After seeding, `pnpm db:publish-snapshot` will carry these rows to the public
// catalog like any other model. That's harmless — the public site is view-only
// and can't run anything — but it does mean `script/…` ids are publicly visible
// alongside the runs made with them.

import path from "node:path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { SCRIPT_MODELS } from "../src/lib/scriptModels";

async function main() {
  const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: dbUrl }) });

  const now = new Date();
  let created = 0;
  let updated = 0;

  for (const m of SCRIPT_MODELS) {
    const existing = await prisma.openRouterModel.findUnique({
      where: { id: m.id },
      select: { id: true },
    });

    // Everything the pickers read. `outputModalities: ["image"]` is what puts
    // these into `?outputModality=image` results, i.e. image challenges only.
    const shared = {
      name: m.name,
      description: m.description,
      group: m.group,
      contextLength: null,
      maxCompletionTokens: null,
      primaryModality: "text->image",
      inputModalities: JSON.stringify(["text"]),
      outputModalities: JSON.stringify(["image"]),
      supportedParameters: JSON.stringify([]),
      // Deliberately NOT priced as prompt/completion $-per-token: these bill per
      // image, which the arena's token-based cost estimate can't model. It will
      // count them as "without pricing data" rather than silently estimating $0.
      // The real per-image figure is recorded on each Run via costUsd, and kept
      // here under a non-token key for reference on the /models page.
      pricing: JSON.stringify({ image_output: String(m.costPerImageUsd) }),
      defaultParameters: null,
      knowledgeCutoff: null,
      expirationDate: null,
      huggingFaceId: null,
      isModerated: false,
      isManual: true,
      availableOnOpenRouter: true,
      lastSeenAt: now,
      notes:
        `Script-backed: runs ${m.script} via uv against ${m.provider} ` +
        `(${m.upstreamModel}). Requires ${m.requiredEnv}. Not an OpenRouter model.`,
    };

    await prisma.openRouterModel.upsert({
      where: { id: m.id },
      // `openrouterCreatedAt` is only set at creation. The pickers' stale-sink
      // sorts on it, so refreshing it on every seed run would keep re-floating
      // these to the top of the list forever.
      create: { id: m.id, openrouterCreatedAt: now, ...shared },
      update: shared,
    });

    if (existing) updated++;
    else created++;
  }

  console.log(`Script-backed models seeded: ${created} new, ${updated} updated.`);
  for (const m of SCRIPT_MODELS) {
    console.log(`  ${m.id.padEnd(36)} ${m.provider.padEnd(10)} ${m.upstreamModel}`);
  }
  console.log(
    "\nThey now appear in the image-challenge model pickers. " +
      "Run `pnpm db:publish-snapshot` to carry them to the public catalog."
  );

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

// Register the self-hosted fine-tuned models (see src/lib/tunedModels.ts) in
// the local model catalog so they show up in the text-challenge model pickers.
//
//   pnpm db:seed-tuned-models
//
// Same mechanism as seed-script-models.ts and for the same reasons: the rows
// are `isManual: true`, so they appear in every picker (availableOnOpenRouter
// defaults true) and the db:sync-models retire sweep can never touch them.
// Re-running is safe: upserts, and `openrouterCreatedAt` is only set at
// creation so the stale-sink sort isn't re-floated on every seed.
//
// Pricing is deliberately empty — these run on our own GPU; the per-run cost is
// GPU rental, not tokens, and the cost panel should say "without pricing data"
// rather than estimate $0.

import path from "node:path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { TUNED_MODELS } from "../src/lib/tunedModels";

async function main() {
  const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: dbUrl }) });

  const now = new Date();
  let created = 0;
  let updated = 0;

  for (const m of TUNED_MODELS) {
    const existing = await prisma.openRouterModel.findUnique({
      where: { id: m.id },
      select: { id: true },
    });

    const shared = {
      name: m.name,
      description: m.description,
      group: m.group,
      // Qwen3.8-27B's native window. vLLM may be launched with a smaller
      // --max-model-len; the challenges here are short either way.
      contextLength: 262144,
      maxCompletionTokens: null,
      primaryModality: "text->text",
      inputModalities: JSON.stringify(["text"]),
      outputModalities: JSON.stringify(["text"]),
      supportedParameters: JSON.stringify(["max_tokens", "temperature"]),
      pricing: JSON.stringify({}),
      defaultParameters: null,
      knowledgeCutoff: null,
      expirationDate: null,
      huggingFaceId: m.huggingFaceId,
      isModerated: false,
      isManual: true,
      availableOnOpenRouter: true,
      lastSeenAt: now,
      notes:
        `Self-hosted on our vLLM endpoint as "${m.endpointModel}" ` +
        "(TUNED_LLM_BASE_URL). LoRA experiment model — not on OpenRouter. " +
        "Warm the endpoint before a session; first request after idle pays " +
        "the cold start.",
    };

    await prisma.openRouterModel.upsert({
      where: { id: m.id },
      create: { id: m.id, openrouterCreatedAt: now, ...shared },
      update: shared,
    });

    if (existing) updated++;
    else created++;
  }

  console.log(`Tuned models seeded: ${created} new, ${updated} updated.`);
  for (const m of TUNED_MODELS) {
    console.log(`  ${m.id.padEnd(28)} -> ${m.endpointModel}`);
  }
  console.log(
    "\nThey now appear in the text-challenge model pickers. Set " +
      "TUNED_LLM_BASE_URL before running them; `pnpm db:publish-snapshot` " +
      "carries the rows to the public catalog if/when you want that."
  );

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

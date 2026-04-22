import path from "node:path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";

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

  let upserted = 0;
  for (const m of data) {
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
      isManual: false,
    };

    await prisma.openRouterModel.upsert({
      where: { id: m.id },
      update: record,
      create: { id: m.id, ...record },
    });
    upserted++;
  }

  console.log(`Upserted ${upserted} OpenRouter models.`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

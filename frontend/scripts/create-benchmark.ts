// Create a benchmark (a themed suite) from the command line.
//
//   pnpm create-benchmark <slug> "<Title>" "<description>" [--color '#hex'] [--review-model id]
//
// Why this exists: create-challenges.ts resolves `"benchmark": "<slug>"` and
// fails if no such suite exists, so a new themed batch cannot be applied until
// its benchmark row is there. Two of the six existing suites were created
// outside prisma/seed.ts, which left "make a new benchmark" as a step that had
// to be done by hand against the database or through the admin API with a dev
// server running. This is the same job as a one-liner, offline, and idempotent.
//
// Talks to Prisma directly, matching create-challenges / sync-openrouter-models.
// Re-running with an existing slug reports it and changes nothing — updating a
// benchmark's title or description is a job for the UI, not a create script.

import path from "path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { slugify } from "../src/lib/slug";

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

function flag(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i === -1 ? undefined : argv[i + 1];
}

async function main() {
  const argv = process.argv.slice(2);
  const positional = argv.filter(
    (a, i) => !a.startsWith("--") && !argv[i - 1]?.startsWith("--")
  );
  const [rawSlug, title, description] = positional;

  if (!rawSlug || !title || !description) {
    fail(
      'usage: pnpm create-benchmark <slug> "<Title>" "<description>" ' +
        "[--color '#hex'] [--review-model <openrouter id>]"
    );
  }

  const slug = slugify(rawSlug);
  const color = flag(argv, "--color");
  const reviewModel = flag(argv, "--review-model");

  if (color && !/^#[0-9a-fA-F]{6}$/.test(color)) {
    fail(`--color must be a #rrggbb hex value, got "${color}"`);
  }

  const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: dbUrl }) });

  try {
    const existing = await prisma.benchmark.findUnique({ where: { slug } });
    if (existing) {
      console.log(`= ${slug} already exists ("${existing.title}") — nothing changed`);
      return;
    }

    const created = await prisma.benchmark.create({
      data: {
        slug,
        title,
        description,
        ...(color ? { color } : {}),
        ...(reviewModel ? { reviewModel } : {}),
      },
    });
    console.log(`✓ created ${created.slug} — ${created.title}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));

import path from "node:path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";

// Use DATABASE_URL from .env, falling back to project-root dev.db (matches prisma.config.ts)
const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
const adapter = new PrismaLibSql({ url: dbUrl });
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log("Seeding database...");

  // Create tags
  const tags = await Promise.all(
    ["creative-writing", "logic", "visual", "code", "audio", "comparison"].map((name) =>
      prisma.tag.upsert({
        where: { name },
        update: {},
        create: { name },
      })
    )
  );

  // Create benchmarks
  const creativeBenchmark = await prisma.benchmark.upsert({
    where: { slug: "creative-writing" },
    update: {},
    create: {
      title: "Creative Writing",
      slug: "creative-writing",
      description:
        "Tests models on storytelling, prose quality, narrative structure, and creative expression.",
      color: "#8b5cf6",
    },
  });

  const reasoningBenchmark = await prisma.benchmark.upsert({
    where: { slug: "reasoning" },
    update: {},
    create: {
      title: "Reasoning & Logic",
      slug: "reasoning",
      description:
        "Tests models on logical reasoning, puzzle solving, and step-by-step problem analysis.",
      color: "#3b82f6",
    },
  });

  const codingBenchmark = await prisma.benchmark.upsert({
    where: { slug: "coding" },
    update: {},
    create: {
      title: "Coding",
      slug: "coding",
      description:
        "Tests models on code generation, correctness, best practices, and UI/UX sensibility.",
      color: "#10b981",
    },
  });

  const visualBenchmark = await prisma.benchmark.upsert({
    where: { slug: "visual-generation" },
    update: {},
    create: {
      title: "Visual Generation",
      slug: "visual-generation",
      description:
        "Tests models on image generation quality, composition, lighting, and realism.",
      color: "#f59e0b",
    },
  });

  // Default Round Review judge per suite
  // (docs/design/20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md §3.1).
  //
  // Set here rather than in the upserts above because `update: {}` deliberately
  // leaves existing rows alone, and because this must also cover benchmarks
  // created outside the seed (vision-perception) — skipped silently when absent.
  //
  // The split is modality, not quality: a judge on a clip or image suite has to
  // be able to *open the thing being judged*. A text-only judge on a perception
  // challenge doesn't score it badly, it scores it backwards — it rewards
  // whichever entrant described the most, and description is what a fabricating
  // model produces most of (§7). Leaving these null is what put the text-only
  // fallback on a video challenge in the first place.
  //
  // Keep these on the current generation — `pnpm check-presets` audits the rows
  // these write, and a judge one generation behind is the same silent cost as a
  // stale lineup. The Gemini three moved 3.7 → 3.8 Flash on 2026-09-03, in step
  // with the arena lineups, which is what keeps the deliberate judge-is-also-an-
  // entrant overlap on car-identification and where-was-this actually overlapping
  // (docs/design/20260816_THE_JUDGE_THAT_RANKED_ITSELF.md — that conflict is wanted, so the
  // judge has to move whenever the lineup does).
  //
  // The three text benchmarks moved claude-opus-5 → claude-opus-5.5 on
  // 2026-10-05. creative-writing follows the live row (Opus, like the other text
  // suites) rather than the Gemini value this map used to hold.
  //
  // All three moved claude-opus-5.5 → gpt-6.1-terra-pro on 2026-10-28, to cut
  // OpenRouter spend on re-run reviews.
  const reviewJudges: Record<string, string> = {
    "vision-perception": "google/gemini-4-argon",
    "visual-generation": "google/gemini-4-argon",
    coding: "openai/gpt-6.1-terra-pro",
    reasoning: "openai/gpt-6.1-terra-pro",
    "creative-writing": "openai/gpt-6.1-terra-pro",
  };
  for (const [slug, reviewModel] of Object.entries(reviewJudges)) {
    await prisma.benchmark.updateMany({ where: { slug }, data: { reviewModel } });
  }

  // Create challenges within benchmarks
  const storyChallenge = await prisma.challenge.upsert({
    where: { slug: "short-story-twist" },
    update: {},
    create: {
      title: "Short Story with a Twist",
      slug: "short-story-twist",
      benchmarkId: creativeBenchmark.id,
      description:
        "Write a compelling short story (300-500 words) with a surprising twist ending. Tests creative writing, narrative structure, and ability to subvert expectations.",
      type: "text",
      category: "creative-writing",
      openingPrompt:
        "Write a short story (300-500 words) about a lighthouse keeper who discovers something unexpected. The story must have a twist ending that recontextualizes the entire narrative. Focus on atmosphere, character voice, and pacing.",
      scoringMethod: "subjective",
      maxTurns: 2,
      tags: {
        create: [{ tagId: tags[0].id }],
      },
    },
  });

  const poetryChallenge = await prisma.challenge.upsert({
    where: { slug: "poetry-sonnet" },
    update: {},
    create: {
      title: "Shakespearean Sonnet",
      slug: "poetry-sonnet",
      benchmarkId: creativeBenchmark.id,
      description:
        "Write a Shakespearean sonnet with proper meter and rhyme scheme. Tests poetic form, language mastery, and emotional resonance.",
      type: "text",
      category: "creative-writing",
      openingPrompt:
        "Write a Shakespearean sonnet (14 lines, iambic pentameter, ABAB CDCD EFEF GG rhyme scheme) about the passage of time. The volta should appear in the final couplet. Prioritize natural language over forced rhymes.",
      scoringMethod: "subjective",
      maxTurns: 2,
      tags: {
        create: [{ tagId: tags[0].id }],
      },
    },
  });

  const logicChallenge = await prisma.challenge.upsert({
    where: { slug: "river-crossing-puzzle" },
    update: {},
    create: {
      title: "River Crossing Puzzle",
      slug: "river-crossing-puzzle",
      benchmarkId: reasoningBenchmark.id,
      description:
        "Classic logic puzzle: farmer, fox, chicken, grain. Tests step-by-step reasoning and constraint satisfaction.",
      type: "text",
      category: "logic",
      openingPrompt:
        "A farmer needs to cross a river with a fox, a chicken, and a bag of grain. The boat can only carry the farmer and one item at a time. If left alone, the fox will eat the chicken, and the chicken will eat the grain. Describe the exact steps to get everyone across safely. Show your reasoning.",
      scoringMethod: "numeric",
      maxScore: 100,
      maxTurns: 1,
      tags: {
        create: [{ tagId: tags[1].id }],
      },
    },
  });

  const syllogismChallenge = await prisma.challenge.upsert({
    where: { slug: "syllogism-chain" },
    update: {},
    create: {
      title: "Syllogism Chain",
      slug: "syllogism-chain",
      benchmarkId: reasoningBenchmark.id,
      description:
        "Evaluate a chain of syllogisms for validity. Tests formal logic and deductive reasoning.",
      type: "text",
      category: "logic",
      openingPrompt:
        "Evaluate whether the following conclusion is valid given the premises:\n\n1. All mammals are warm-blooded.\n2. All whales are mammals.\n3. Some sea creatures are whales.\n4. All warm-blooded animals need oxygen.\n\nConclusion: Some sea creatures need oxygen.\n\nProvide a step-by-step logical derivation. Identify any hidden assumptions.",
      scoringMethod: "numeric",
      maxScore: 100,
      maxTurns: 1,
      tags: {
        create: [{ tagId: tags[1].id }],
      },
    },
  });

  const imageChallenge = await prisma.challenge.upsert({
    where: { slug: "sunset-landscape" },
    update: {},
    create: {
      title: "Sunset Landscape Generation",
      slug: "sunset-landscape",
      benchmarkId: visualBenchmark.id,
      description:
        "Generate a photorealistic sunset landscape image. Tests image generation quality, lighting, composition, and realism.",
      type: "image",
      category: "visual",
      openingPrompt:
        "Generate a photorealistic image of a dramatic sunset over a mountain lake, with pine trees silhouetted in the foreground and clouds painted in shades of orange, purple, and gold. The lake should have a mirror-like reflection.",
      scoringMethod: "subjective",
      maxTurns: 3,
      tags: {
        create: [{ tagId: tags[2].id }, { tagId: tags[5].id }],
      },
    },
  });

  const codeChallenge = await prisma.challenge.upsert({
    where: { slug: "todo-app-react" },
    update: {},
    create: {
      title: "Build a Todo App in React",
      slug: "todo-app-react",
      benchmarkId: codingBenchmark.id,
      description:
        "Generate a complete, working React todo app component. Tests code generation quality, correctness, and UI/UX sensibility.",
      type: "code",
      category: "code",
      openingPrompt:
        "Create a complete React todo app component using TypeScript and Tailwind CSS. It should support: adding todos, marking them complete, deleting them, and filtering by status (all/active/completed). Include proper types and make it look polished. Output the complete code in a single file.",
      scoringMethod: "numeric",
      maxScore: 100,
      maxTurns: 2,
      tags: {
        create: [{ tagId: tags[3].id }],
      },
    },
  });

  console.log("Created benchmarks:", {
    creativeBenchmark: creativeBenchmark.slug,
    reasoningBenchmark: reasoningBenchmark.slug,
    codingBenchmark: codingBenchmark.slug,
    visualBenchmark: visualBenchmark.slug,
  });

  // Backfill the initial 1.0 ChallengeVersion for each seeded challenge if it
  // doesn't already exist. Idempotent: re-runs are no-ops.
  for (const c of [
    storyChallenge,
    poetryChallenge,
    logicChallenge,
    syllogismChallenge,
    imageChallenge,
    codeChallenge,
  ]) {
    const existing = await prisma.challengeVersion.findUnique({
      where: {
        challengeId_majorVersion_minorVersion: {
          challengeId: c.id,
          majorVersion: 1,
          minorVersion: 0,
        },
      },
    });
    if (!existing) {
      await prisma.challengeVersion.create({
        data: {
          challengeId: c.id,
          majorVersion: 1,
          minorVersion: 0,
          openingPrompt: c.openingPrompt ?? "",
          changeNote: "Initial version",
        },
      });
    }
  }

  console.log("Created challenges:", {
    storyChallenge: storyChallenge.slug,
    poetryChallenge: poetryChallenge.slug,
    logicChallenge: logicChallenge.slug,
    syllogismChallenge: syllogismChallenge.slug,
    imageChallenge: imageChallenge.slug,
    codeChallenge: codeChallenge.slug,
  });

  console.log("Seed complete!");
}

main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    prisma.$disconnect();
    process.exit(1);
  });

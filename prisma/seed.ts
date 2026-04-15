import path from "node:path";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";

const dbPath = path.resolve(__dirname, "dev.db");
const adapter = new PrismaLibSql({ url: `file:${dbPath}` });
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

  // Create sample challenges
  const storyChallenge = await prisma.challenge.upsert({
    where: { slug: "short-story-twist" },
    update: {},
    create: {
      title: "Short Story with a Twist",
      slug: "short-story-twist",
      description:
        "Write a compelling short story (300-500 words) with a surprising twist ending. Tests creative writing, narrative structure, and ability to subvert expectations.",
      type: "text",
      category: "creative-writing",
      promptTemplate:
        "Write a short story (300-500 words) about a lighthouse keeper who discovers something unexpected. The story must have a twist ending that recontextualizes the entire narrative. Focus on atmosphere, character voice, and pacing.",
      scoringMethod: "subjective",
      maxAttempts: 2,
      retryPenaltyPct: 15,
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
      description:
        "Classic logic puzzle: farmer, fox, chicken, grain. Tests step-by-step reasoning and constraint satisfaction.",
      type: "text",
      category: "logic",
      promptTemplate:
        "A farmer needs to cross a river with a fox, a chicken, and a bag of grain. The boat can only carry the farmer and one item at a time. If left alone, the fox will eat the chicken, and the chicken will eat the grain. Describe the exact steps to get everyone across safely. Show your reasoning.",
      scoringMethod: "numeric",
      maxScore: 100,
      maxAttempts: 1,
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
      description:
        "Generate a photorealistic sunset landscape image. Tests image generation quality, lighting, composition, and realism.",
      type: "image",
      category: "visual",
      promptTemplate:
        "Generate a photorealistic image of a dramatic sunset over a mountain lake, with pine trees silhouetted in the foreground and clouds painted in shades of orange, purple, and gold. The lake should have a mirror-like reflection.",
      scoringMethod: "subjective",
      maxAttempts: 3,
      retryPenaltyPct: 10,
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
      description:
        "Generate a complete, working React todo app component. Tests code generation quality, correctness, and UI/UX sensibility.",
      type: "code",
      category: "code",
      promptTemplate:
        "Create a complete React todo app component using TypeScript and Tailwind CSS. It should support: adding todos, marking them complete, deleting them, and filtering by status (all/active/completed). Include proper types and make it look polished. Output the complete code in a single file.",
      scoringMethod: "numeric",
      maxScore: 100,
      maxAttempts: 2,
      retryPenaltyPct: 20,
      tags: {
        create: [{ tagId: tags[3].id }],
      },
    },
  });

  console.log("Created challenges:", {
    storyChallenge: storyChallenge.slug,
    logicChallenge: logicChallenge.slug,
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

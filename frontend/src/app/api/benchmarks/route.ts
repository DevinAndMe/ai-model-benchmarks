import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { readJson, badRequest, isUniqueViolation } from "@/lib/apiErrors";
import { slugify, uniqueSlug } from "@/lib/slug";

// GET /api/benchmarks — list all benchmarks with challenge count and top model per benchmark
export async function GET() {
  const benchmarks = await prisma.benchmark.findMany({
    include: {
      _count: { select: { challenges: true } },
      challenges: {
        include: {
          // ALL scored runs — the top model is the highest average across
          // every scored run, matching the homepage's math (it previously
          // averaged only the single best run per challenge, so the two
          // surfaces could disagree).
          runs: {
            where: { status: "completed", finalScore: { not: null } },
            select: { model: true, finalScore: true },
          },
        },
      },
    },
    // Same order as the homepage cards: sortOrder first, then A→Z.
    orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
  });

  // Compute top model per benchmark (highest average score across challenges)
  const result = benchmarks.map((b) => {
    // Collect all scored runs across challenges
    const modelScores: Record<string, number[]> = {};
    for (const challenge of b.challenges) {
      for (const run of challenge.runs) {
        if (run.finalScore !== null) {
          if (!modelScores[run.model]) modelScores[run.model] = [];
          modelScores[run.model].push(run.finalScore);
        }
      }
    }

    // Find model with highest average
    let topModel: { model: string; avgScore: number } | null = null;
    for (const [model, scores] of Object.entries(modelScores)) {
      const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
      if (!topModel || avg > topModel.avgScore) {
        topModel = { model, avgScore: Math.round(avg * 10) / 10 };
      }
    }

    return {
      id: b.id,
      title: b.title,
      slug: b.slug,
      description: b.description,
      color: b.color,
      createdAt: b.createdAt,
      updatedAt: b.updatedAt,
      _count: b._count,
      topModel,
    };
  });

  return NextResponse.json(result);
}

// POST /api/benchmarks — create a new benchmark
export async function POST(req: NextRequest) {
  const denied = adminGate();
  if (denied) return denied;

  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");

  if (typeof body.title !== "string" || !body.title.trim()) {
    return NextResponse.json({ error: "title is required" }, { status: 400 });
  }

  const slugTaken = async (candidate: string) =>
    (await prisma.benchmark.count({ where: { slug: candidate } })) > 0;

  // Same rule as challenges: an explicit slug clash is a 409, a title-derived
  // one just gets a "-2" suffix instead of a P2002 500.
  let slug: string;
  if (typeof body.slug === "string" && body.slug.trim()) {
    slug = slugify(body.slug);
    if (await slugTaken(slug)) {
      return NextResponse.json(
        { error: `Slug "${slug}" is already taken` },
        { status: 409 }
      );
    }
  } else {
    slug = await uniqueSlug(slugify(body.title), slugTaken);
  }

  try {
    const benchmark = await prisma.benchmark.create({
      data: {
        title: body.title,
        slug,
        description: body.description,
        color: body.color ?? null,
      },
    });

    return NextResponse.json(benchmark, { status: 201 });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return NextResponse.json(
        { error: `Slug "${slug}" is already taken — try a different title` },
        { status: 409 }
      );
    }
    throw err;
  }
}

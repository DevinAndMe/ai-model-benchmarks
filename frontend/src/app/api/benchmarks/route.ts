import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";

// GET /api/benchmarks — list all benchmarks with challenge count and top model per benchmark
export async function GET() {
  const benchmarks = await prisma.benchmark.findMany({
    include: {
      _count: { select: { challenges: true } },
      challenges: {
        include: {
          runs: {
            where: { status: "completed", finalScore: { not: null } },
            orderBy: { finalScore: "desc" },
            take: 1,
            select: { model: true, finalScore: true },
          },
        },
      },
    },
    orderBy: { title: "asc" },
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

  const body = await req.json();

  if (typeof body.title !== "string" || !body.title.trim()) {
    return NextResponse.json({ error: "title is required" }, { status: 400 });
  }

  const slug =
    body.slug ??
    body.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");

  const benchmark = await prisma.benchmark.create({
    data: {
      title: body.title,
      slug,
      description: body.description,
      color: body.color ?? null,
    },
  });

  return NextResponse.json(benchmark, { status: 201 });
}

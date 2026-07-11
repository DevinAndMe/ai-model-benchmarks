import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { isRecordNotFound, readJson, badRequest } from "@/lib/apiErrors";

type Params = { params: Promise<{ slug: string }> };

// GET /api/benchmarks/:slug — get benchmark with challenges and model scores
export async function GET(_req: NextRequest, { params }: Params) {
  const { slug } = await params;
  const benchmark = await prisma.benchmark.findUnique({
    where: { slug },
    include: {
      challenges: {
        include: {
          runs: {
            where: { status: "completed", finalScore: { not: null } },
            select: { model: true, finalScore: true, scoreLabel: true },
          },
        },
        orderBy: { title: "asc" },
      },
    },
  });

  if (!benchmark) {
    return NextResponse.json({ error: "Benchmark not found" }, { status: 404 });
  }

  return NextResponse.json(benchmark);
}

// PATCH /api/benchmarks/:slug — update a benchmark
export async function PATCH(req: NextRequest, { params }: Params) {
  const denied = adminGate();
  if (denied) return denied;

  const { slug } = await params;
  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");

  try {
    const benchmark = await prisma.benchmark.update({
      where: { slug },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.color !== undefined ? { color: body.color } : {}),
      },
    });
    return NextResponse.json(benchmark);
  } catch (err) {
    if (isRecordNotFound(err)) {
      return NextResponse.json({ error: "Benchmark not found" }, { status: 404 });
    }
    throw err;
  }
}

// DELETE /api/benchmarks/:slug
export async function DELETE(_req: NextRequest, { params }: Params) {
  const denied = adminGate();
  if (denied) return denied;

  const { slug } = await params;
  try {
    await prisma.benchmark.delete({ where: { slug } });
  } catch (err) {
    if (isRecordNotFound(err)) {
      return NextResponse.json({ error: "Benchmark not found" }, { status: 404 });
    }
    throw err;
  }
  return NextResponse.json({ ok: true });
}

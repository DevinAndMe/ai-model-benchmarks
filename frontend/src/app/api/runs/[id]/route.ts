import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { isRecordNotFound, readJson, badRequest } from "@/lib/apiErrors";
import { keptPrivateResponse, lockedChallengesTouched } from "@/lib/keepPrivate";

type Params = { params: Promise<{ id: string }> };

// GET /api/runs/:id — get full run detail
export async function GET(_req: NextRequest, { params }: Params) {
  const { id } = await params;
  const run = await prisma.run.findUnique({
    where: { id },
    include: {
      challenge: { select: { title: true, slug: true, type: true, scoringMethod: true } },
      turns: {
        include: { artifacts: true },
        orderBy: { turnNumber: "asc" },
      },
      artifacts: true,
      tags: { include: { tag: true } },
    },
  });

  if (!run) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  return NextResponse.json(run);
}

// PATCH /api/runs/:id — update score, notes, tags
export async function PATCH(req: NextRequest, { params }: Params) {
  const denied = adminGate();
  if (denied) return denied;

  const { id } = await params;
  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");

  if (
    body.visibility !== undefined &&
    body.visibility !== "public" &&
    body.visibility !== "private"
  ) {
    return NextResponse.json(
      { error: 'visibility must be "public" or "private"' },
      { status: 400 }
    );
  }

  if (body.visibility === "public") {
    const locked = await lockedChallengesTouched({ runIds: [id] });
    if (locked.length > 0) return keptPrivateResponse(locked);
  }

  const touchesScore =
    body.finalScore !== undefined ||
    body.scoreLabel !== undefined ||
    body.scoreNotes !== undefined;

  if (touchesScore) {
    const existing = await prisma.run.findUnique({
      where: { id },
      select: { status: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Run not found" }, { status: 404 });
    }
    if (existing.status === "failed") {
      return NextResponse.json(
        { error: "Cannot score a failed run" },
        { status: 400 }
      );
    }
  }

  const run = await prisma.run.update({
    where: { id },
    data: {
      ...(body.finalScore !== undefined ? { finalScore: body.finalScore } : {}),
      ...(body.scoreLabel !== undefined ? { scoreLabel: body.scoreLabel } : {}),
      ...(body.scoreNotes !== undefined ? { scoreNotes: body.scoreNotes } : {}),
      ...(body.visibility !== undefined ? { visibility: body.visibility } : {}),
    },
    include: {
      challenge: { select: { title: true, slug: true, type: true, scoringMethod: true } },
      turns: { include: { artifacts: true } },
      artifacts: true,
      tags: { include: { tag: true } },
    },
  });

  return NextResponse.json(run);
}

// DELETE /api/runs/:id
export async function DELETE(_req: NextRequest, { params }: Params) {
  const denied = adminGate();
  if (denied) return denied;

  const { id } = await params;
  try {
    await prisma.run.delete({ where: { id } });
  } catch (err) {
    if (isRecordNotFound(err)) {
      return NextResponse.json({ error: "Run not found" }, { status: 404 });
    }
    throw err;
  }
  return NextResponse.json({ ok: true });
}

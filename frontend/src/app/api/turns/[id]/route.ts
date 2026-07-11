import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { isRecordNotFound, readJson, badRequest } from "@/lib/apiErrors";

type Params = { params: Promise<{ id: string }> };

// PATCH /api/turns/:id — update per-turn metadata.
//
// Currently only rawScore is mutable from the UI: in sampler runs this is an
// optional 3-state flag (null = unmarked, ≥50 = good, <50 = bad) the scorer
// uses to mark individual generations. Pass `null` to clear.
export async function PATCH(req: NextRequest, { params }: Params) {
  const denied = adminGate();
  if (denied) return denied;

  const { id } = await params;
  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");

  const data: { rawScore?: number | null } = {};
  if (body.rawScore === null) {
    data.rawScore = null;
  } else if (typeof body.rawScore === "number") {
    data.rawScore = body.rawScore;
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "No mutable fields provided" }, { status: 400 });
  }

  let turn;
  try {
    turn = await prisma.turn.update({ where: { id }, data });
  } catch (err) {
    if (isRecordNotFound(err)) {
      return NextResponse.json({ error: "Turn not found" }, { status: 404 });
    }
    throw err;
  }

  return NextResponse.json(turn);
}

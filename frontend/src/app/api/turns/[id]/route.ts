import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";

type Params = { params: Promise<{ id: string }> };

// PATCH /api/turns/:id — update per-turn metadata.
//
// Currently only rawScore is mutable from the UI: in sampler runs this is an
// optional 3-state flag (null = unmarked, ≥50 = good, <50 = bad) the scorer
// uses to mark individual generations. Pass `null` to clear.
export async function PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const body = await req.json();

  const data: { rawScore?: number | null } = {};
  if (body.rawScore === null) {
    data.rawScore = null;
  } else if (typeof body.rawScore === "number") {
    data.rawScore = body.rawScore;
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "No mutable fields provided" }, { status: 400 });
  }

  const turn = await prisma.turn.update({
    where: { id },
    data,
  });

  return NextResponse.json(turn);
}

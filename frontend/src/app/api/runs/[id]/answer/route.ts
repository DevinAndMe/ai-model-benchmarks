import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";

type Params = { params: Promise<{ id: string }> };

// GET /api/runs/:id/answer — one run's turns as the round page renders them,
// fetched when a visitor opens that entrant. Pages that list many runs (a
// round, compare) send only the summary up front: a coding round's answers are
// ~100 KB of HTML each, and nobody opens all twenty-four.
//
// Public on purpose. The public database holds only what db:publish-snapshot
// let through, and this returns the same fields the run page already shows,
// minus rawResponse and messages.
export async function GET(_req: NextRequest, { params }: Params) {
  const { id } = await params;
  const run = await prisma.run.findUnique({
    where: { id },
    select: {
      id: true,
      turns: {
        select: {
          id: true,
          turnNumber: true,
          userMessage: true,
          response: true,
          inputTokens: true,
          outputTokens: true,
          durationMs: true,
          rawScore: true,
          artifacts: {
            select: {
              id: true,
              type: true,
              label: true,
              url: true,
              content: true,
              mimeType: true,
              metadata: true,
            },
          },
        },
        orderBy: { turnNumber: "asc" },
      },
      // Run-level attachments only (input frames, manual uploads); generated
      // media is already under its turn.
      artifacts: {
        where: { turnId: null },
        select: {
          id: true,
          type: true,
          label: true,
          url: true,
          content: true,
          mimeType: true,
          metadata: true,
        },
      },
    },
  });
  if (!run) return NextResponse.json({ error: "Run not found" }, { status: 404 });

  return NextResponse.json(run, {
    // The data only changes on a publish, so let the CDN answer repeat opens
    // instead of the database.
    headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" },
  });
}

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { readJson, badRequest } from "@/lib/apiErrors";

// POST /api/publish — bulk publish/unpublish curation.
// Body: { visibility: "public" | "private", runIds?: string[], challengeIds?: string[] }
//
// Companion to the /publish admin screen. Setting visibility here only marks
// rows; nothing reaches the public site until the next `pnpm db:publish-snapshot`,
// which copies only public rows (see scripts/publish-snapshot.mjs).
export async function POST(req: NextRequest) {
  const denied = adminGate();
  if (denied) return denied;

  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");
  const { visibility } = body as { visibility?: string };
  if (visibility !== "public" && visibility !== "private") {
    return NextResponse.json(
      { error: 'visibility must be "public" or "private"' },
      { status: 400 }
    );
  }

  const asIdList = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0) : [];
  const runIds = asIdList(body.runIds);
  const challengeIds = asIdList(body.challengeIds);

  if (runIds.length === 0 && challengeIds.length === 0) {
    return NextResponse.json(
      { error: "Provide runIds and/or challengeIds" },
      { status: 400 }
    );
  }

  const [runs, challenges] = await prisma.$transaction([
    prisma.run.updateMany({ where: { id: { in: runIds } }, data: { visibility } }),
    prisma.challenge.updateMany({ where: { id: { in: challengeIds } }, data: { visibility } }),
  ]);

  return NextResponse.json({
    visibility,
    updatedRuns: runs.count,
    updatedChallenges: challenges.count,
  });
}

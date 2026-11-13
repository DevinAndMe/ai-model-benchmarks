import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { readJson, badRequest } from "@/lib/apiErrors";
import { keptPrivateResponse, lockedChallengesTouched } from "@/lib/keepPrivate";

// POST /api/publish — bulk publish/unpublish curation.
// Body, one of:
//   { visibility: "public" | "private", runIds?: string[], challengeIds?: string[] }
//   { keepPrivate: boolean, challengeIds: string[] }
//
// Companion to the /publish admin screen. Setting visibility here only marks
// rows; nothing reaches the public site until the next `pnpm db:publish-snapshot`,
// which copies only public rows (see scripts/publish-snapshot.mjs).
//
// Making anything public under a keepPrivate challenge is refused with a 409,
// the whole request with it: a bulk publish that silently skipped the locked
// rows would report success for something it did not do.

// Prisma 7 caps a SQLite query at 999 bound parameters (P2029). An updateMany
// over every run in the database is ~1,750 ids, so it goes in slices.
const ID_SLICE = 500;
function slices(ids: string[]): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += ID_SLICE) out.push(ids.slice(i, i + ID_SLICE));
  return out;
}

export async function POST(req: NextRequest) {
  const denied = adminGate();
  if (denied) return denied;

  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");

  const asIdList = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0) : [];
  const runIds = asIdList(body.runIds);
  const challengeIds = asIdList(body.challengeIds);

  // ── Lock / unlock ──────────────────────────────────────────────────────────
  if (body.keepPrivate !== undefined) {
    if (typeof body.keepPrivate !== "boolean") return badRequest("keepPrivate must be true or false");
    if (challengeIds.length === 0 || runIds.length > 0) {
      return badRequest("keepPrivate applies to challengeIds only");
    }
    // Locking also sets the challenge private, so turning the lock off later
    // does not by itself put anything on the site: that stays a second,
    // deliberate step.
    const updated = await prisma.challenge.updateMany({
      where: { id: { in: challengeIds } },
      data: body.keepPrivate
        ? { keepPrivate: true, visibility: "private" }
        : { keepPrivate: false },
    });
    return NextResponse.json({ keepPrivate: body.keepPrivate, updatedChallenges: updated.count });
  }

  // ── Visibility ─────────────────────────────────────────────────────────────
  const { visibility } = body as { visibility?: string };
  if (visibility !== "public" && visibility !== "private") {
    return NextResponse.json(
      { error: 'visibility must be "public" or "private"' },
      { status: 400 }
    );
  }

  if (runIds.length === 0 && challengeIds.length === 0) {
    return NextResponse.json(
      { error: "Provide runIds and/or challengeIds" },
      { status: 400 }
    );
  }

  if (visibility === "public") {
    const locked = await lockedChallengesTouched({ runIds, challengeIds });
    if (locked.length > 0) return keptPrivateResponse(locked);
  }

  const results = await prisma.$transaction([
    ...slices(runIds).map((ids) =>
      prisma.run.updateMany({ where: { id: { in: ids } }, data: { visibility } })
    ),
    ...slices(challengeIds).map((ids) =>
      prisma.challenge.updateMany({ where: { id: { in: ids } }, data: { visibility } })
    ),
  ]);
  const runSlices = slices(runIds).length;
  const sum = (rs: { count: number }[]) => rs.reduce((n, r) => n + r.count, 0);

  return NextResponse.json({
    visibility,
    updatedRuns: sum(results.slice(0, runSlices)),
    updatedChallenges: sum(results.slice(runSlices)),
  });
}

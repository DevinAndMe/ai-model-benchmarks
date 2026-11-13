import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

// Challenge.keepPrivate: a challenge that never publishes, whatever its own or
// its runs' visibility says. See the schema comment for the three places it is
// enforced; this file is the API half.

/**
 * Slugs of keepPrivate challenges that making these rows public would touch: a
 * listed challenge that is locked, or a listed run whose challenge is. Empty
 * means nothing is locked.
 *
 * Starts from the locked challenges (a handful) rather than from `runIds`,
 * which can be every run in the database: a 1,750-id IN list is past Prisma's
 * 999-parameter cap for SQLite and fails with P2029.
 */
export async function lockedChallengesTouched({
  runIds = [],
  challengeIds = [],
}: {
  runIds?: string[];
  challengeIds?: string[];
}): Promise<string[]> {
  const locked = await prisma.challenge.findMany({
    where: { keepPrivate: true },
    select: { id: true, slug: true },
  });
  if (locked.length === 0) return [];

  const lockedIds = new Set(locked.map((c) => c.id));
  const hit = new Set(challengeIds.filter((id) => lockedIds.has(id)));

  if (runIds.length > 0) {
    const wanted = new Set(runIds);
    const lockedRuns = await prisma.run.findMany({
      where: { challengeId: { in: [...lockedIds] } },
      select: { id: true, challengeId: true },
    });
    for (const r of lockedRuns) if (wanted.has(r.id)) hit.add(r.challengeId);
  }

  return locked.filter((c) => hit.has(c.id)).map((c) => c.slug);
}

/** The 409 every route returns when a request would publish a locked challenge. */
export function keptPrivateResponse(slugs: string[]) {
  return NextResponse.json(
    {
      error: `Kept private permanently: ${slugs.join(", ")}. Nothing in ${
        slugs.length === 1 ? "this challenge" : "these challenges"
      } can be made public until "Keep private permanently" is turned off on /publish.`,
      keepPrivate: slugs,
    },
    { status: 409 }
  );
}

import { parseRoundSlug } from "@/lib/urls";

// Resolving a round URL segment (lib/urls.ts roundSlug) to one arena session.
// Shared by the round page and its link-preview card.

/** The Run.arenaSessionId filter for a round URL segment, or null if it names nothing. */
export function roundSessionFilter(raw: string): string | { startsWith: string } | null {
  const ref = parseRoundSlug(raw);
  if (!ref) return null;
  return "session" in ref ? ref.session : { startsWith: ref.prefix };
}

/**
 * The runs of the one session a prefix matched. Six hex digits have never
 * collided within a challenge; if they ever do, the round with the most
 * answers wins.
 */
export function pickSession<T extends { arenaSessionId: string | null; createdAt: Date }>(
  runs: T[]
): { session: string; runs: T[]; startedAt: Date } | null {
  if (runs.length === 0) return null;
  const counts = new Map<string, number>();
  for (const r of runs) if (r.arenaSessionId) counts.set(r.arenaSessionId, (counts.get(r.arenaSessionId) ?? 0) + 1);
  if (counts.size === 0) return null;
  const session = [...counts].sort((a, b) => b[1] - a[1])[0][0];
  const mine = runs.filter((r) => r.arenaSessionId === session);
  const startedAt = mine.reduce((d, r) => (r.createdAt < d ? r.createdAt : d), mine[0].createdAt);
  return { session, runs: mine, startedAt };
}

import { prisma } from "@/lib/db";

// "Recent Arena Lineups" on the home page: the fan-outs worth going back to,
// most recently *changed* first.
//
// ─── Why the sort key is not `max(createdAt)` ──────────────────────────────
//
// A round is rarely finished the day it starts. The usual pattern is: fan a
// challenge out to eight models, then over the next days keep adding columns to
// that same `arenaSessionId` as new models land. So "recent" has to mean "a new
// column joined this round recently", not "this round was created recently" —
// otherwise a round still actively being filled sinks below a dead one that was
// started an hour later.
//
// It also must not mean "any run touched this round recently", which is what
// `max(createdAt)` gives: retrying a failed column writes a *second* Run for a
// model that was already in the lineup, and re-running yesterday's failures is
// not the round changing. Hence per model, `addedAt` = the FIRST run for it, and
// per session, `lastAddedAt` = the newest of those — the moment the newest
// column actually joined.

export type ArenaLineupCard = {
  sessionId: string;
  /** Straight back into the arena with this round's columns restored. */
  href: string;
  challengeTitle: string;
  benchmarkTitle: string;
  benchmarkColor: string | null;
  /** Preformatted server-side: the card is a client component, and letting it
      format a Date would hand the server and the browser two different
      locales to disagree over. */
  lastAddedLabel: string;
  /** The initial fan-out — only set when it landed on an earlier day than the
      newest column, i.e. when this round really did grow over time. */
  startedLabel: string | null;
  /** Newest-added first, so the columns that just joined lead the card. */
  models: string[];
  done: number;
  failed: number;
  queued: number;
  frameUrl: string | null;
  clipKind: "video" | "audio" | null;
};

/**
 * Sessions to pull before ranking. `lastAddedAt` is always <= `max(createdAt)`,
 * so ordering by the latter in SQL is a safe over-fetch: it can only rank a
 * session too high (a retry with no new column), never hide one that belongs.
 * A wide enough shortlist absorbs that.
 */
const CANDIDATE_SESSIONS = 24;

const dateOnly = (d: Date) =>
  d.toLocaleDateString(undefined, { dateStyle: "medium" });
const dateAndTime = (d: Date) =>
  d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** How many rounds either page loads; the section itself shows 3 up front. */
export const RECENT_LINEUPS = 12;

export async function loadRecentArenaLineups(
  take: number,
  /** Set on a benchmark page: only rounds run on that benchmark's challenges. */
  benchmarkSlug?: string
): Promise<ArenaLineupCard[]> {
  const candidates = await prisma.run.groupBy({
    by: ["arenaSessionId"],
    where: {
      arenaSessionId: { not: null },
      ...(benchmarkSlug ? { challenge: { benchmark: { slug: benchmarkSlug } } } : {}),
    },
    _max: { createdAt: true },
    orderBy: { _max: { createdAt: "desc" } },
    take: CANDIDATE_SESSIONS,
  });

  const sessionIds = candidates
    .map((c) => c.arenaSessionId)
    .filter((id): id is string => Boolean(id));
  if (sessionIds.length === 0) return [];

  // Oldest first, so the first run seen for a model IS that model's addedAt and
  // the last one seen carries its current status (a retry supersedes the
  // failure it repaired).
  const runs = await prisma.run.findMany({
    // No benchmark filter needed: a session id belongs to one challenge, so the
    // shortlist above already scoped it.
    where: { arenaSessionId: { in: sessionIds } },
    orderBy: { createdAt: "asc" },
    select: {
      model: true,
      status: true,
      createdAt: true,
      arenaSessionId: true,
      challenge: {
        select: {
          title: true,
          slug: true,
          benchmark: { select: { slug: true, title: true, color: true } },
        },
      },
      artifacts: {
        where: { type: { in: ["image", "video", "audio"] } },
        select: { type: true, url: true, metadata: true },
      },
    },
  });

  type Session = {
    id: string;
    challenge: (typeof runs)[number]["challenge"];
    startedAt: Date;
    models: Map<string, { addedAt: Date; status: string }>;
    frameUrl: string | null;
    clipKind: "video" | "audio" | null;
  };
  const sessions = new Map<string, Session>();

  for (const r of runs) {
    const sid = r.arenaSessionId!;
    let s = sessions.get(sid);
    if (!s) {
      s = {
        id: sid,
        challenge: r.challenge,
        startedAt: r.createdAt,
        models: new Map(),
        frameUrl: null,
        clipKind: null,
      };
      sessions.set(sid, s);
    }

    const existing = s.models.get(r.model);
    if (existing) existing.status = r.status;
    else s.models.set(r.model, { addedAt: r.createdAt, status: r.status });

    if (!s.frameUrl && !s.clipKind) {
      const input = r.artifacts.find((a) => {
        if (!a.url) return false;
        try {
          return JSON.parse(a.metadata ?? "{}").role === "input";
        } catch {
          return false;
        }
      });
      if (input?.url) {
        if (input.type === "image") s.frameUrl = input.url;
        else s.clipKind = input.type === "audio" ? "audio" : "video";
      }
    }
  }

  const cards = [...sessions.values()].map((s) => {
    const entries = [...s.models.entries()];
    const lastAddedAt = entries.reduce(
      (latest, [, m]) => (m.addedAt > latest ? m.addedAt : latest),
      s.startedAt
    );

    let done = 0;
    let failed = 0;
    let queued = 0;
    for (const [, m] of entries) {
      if (m.status === "completed") done++;
      else if (m.status === "queued") queued++;
      else failed++;
    }

    // Stable sort + insertion-ordered entries means the columns of one fan-out
    // keep the order they were launched in, and only the days separate.
    const models = entries
      .slice()
      .sort((a, b) => b[1].addedAt.getTime() - a[1].addedAt.getTime())
      .map(([model]) => model);

    const grewOverTime = dateOnly(s.startedAt) !== dateOnly(lastAddedAt);

    return {
      card: {
        sessionId: s.id,
        href:
          `/benchmarks/${s.challenge.benchmark.slug}/challenges/${s.challenge.slug}` +
          `/arena?session=${encodeURIComponent(s.id)}`,
        challengeTitle: s.challenge.title,
        benchmarkTitle: s.challenge.benchmark.title,
        benchmarkColor: s.challenge.benchmark.color,
        lastAddedLabel: dateAndTime(lastAddedAt),
        startedLabel: grewOverTime ? dateOnly(s.startedAt) : null,
        models,
        done,
        failed,
        queued,
        frameUrl: s.frameUrl,
        clipKind: s.clipKind,
      } satisfies ArenaLineupCard,
      lastAddedAt,
    };
  });

  return cards
    .sort((a, b) => b.lastAddedAt.getTime() - a.lastAddedAt.getTime())
    .slice(0, take)
    .map((c) => c.card);
}

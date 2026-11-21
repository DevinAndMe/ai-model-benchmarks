import { prisma } from "@/lib/db";
import { formatDay } from "@/lib/models";
import { arenaSessionPath } from "@/lib/urls";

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

// ─── ...and why a model page ranks the same rounds differently ─────────────
//
// On /models/<id> the question is not "which round changed last" but "what did
// we last put in front of THIS model". So when the loader is filtered to one
// model, a round is dated and ranked by when that model's own column joined: a
// round that kept growing around it for another week has not thereby become a
// more recent thing to have asked it.

export type ArenaLineupCard = {
  sessionId: string;
  /** Straight back into the arena with this round's columns restored. */
  href: string;
  challengeTitle: string;
  benchmarkTitle: string;
  benchmarkColor: string | null;
  /** When the newest column joined — or, filtered to one model, when THAT
      model joined. Preformatted server-side: the card is a client component,
      and letting it format a Date would hand the server and the browser two
      different locales to disagree over. */
  lastAddedLabel: string;
  /** The same moment for a narrow tile: the time alone if it was today, else
      month, day and time. */
  lastAddedShort: string;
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
 *
 * Filtered to one model the same holds: `max(createdAt)` is then taken over
 * that model's runs alone, and the rank key is the FIRST of them, so the
 * shortlist key still dominates the key it is standing in for.
 */
const CANDIDATE_SESSIONS = 24;

const dateOnly = (d: Date) =>
  d.toLocaleDateString(undefined, { dateStyle: "medium" });
const dateAndTime = (d: Date) =>
  d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const shortDateAndTime = (d: Date) =>
  dateOnly(d) === dateOnly(new Date())
    ? d.toLocaleTimeString(undefined, { timeStyle: "short" })
    : d.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });

/** How many rounds a page loads at least; the section itself shows 3 up front. */
export const RECENT_LINEUPS = 12;

/** The home page lists every round with an arena run in this many hours. */
export const RECENT_LINEUP_HOURS = 12;

export type LineupFilter = {
  /** Every round with a run this recent is returned, even past `take`, which
      then only sets how far older rounds fill a quiet day. A retry counts here:
      it makes the round worth finding, though it does not change its rank. */
  withinHours?: number;
  /** Set on a benchmark page: only rounds run on that benchmark's challenges. */
  benchmarkSlug?: string;
  /** Set on a model page: only rounds this model was a column in — and, per the
      note above, dated and ranked by when it joined them. */
  model?: string;
  /** The public site: labels are the UTC day alone, like the round pages. Its
      pages are cached for a day and rendered in UTC, so a time of day would be
      a UTC clock reading with no zone on it. */
  datesOnly?: boolean;
};

export async function loadRecentArenaLineups(
  take: number,
  filter: LineupFilter = {}
): Promise<ArenaLineupCard[]> {
  const { benchmarkSlug, model: forModel, withinHours, datesOnly } = filter;

  const scope = {
    arenaSessionId: { not: null },
    ...(benchmarkSlug ? { challenge: { benchmark: { slug: benchmarkSlug } } } : {}),
    ...(forModel ? { model: forModel } : {}),
  };

  const inWindow = new Set(
    withinHours
      ? (
          await prisma.run.groupBy({
            by: ["arenaSessionId"],
            where: {
              ...scope,
              createdAt: { gte: new Date(Date.now() - withinHours * 3_600_000) },
            },
          })
        ).map((r) => r.arenaSessionId)
      : []
  );

  // Rounds in the window lead this ordering by definition, so widening the
  // shortlist by their count keeps the over-fetch margin described above.
  const candidates = await prisma.run.groupBy({
    by: ["arenaSessionId"],
    where: scope,
    _max: { createdAt: true },
    orderBy: { _max: { createdAt: "desc" } },
    take: CANDIDATE_SESSIONS + inWindow.size,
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

    // The date this round is shown and sorted by. The fallback never fires:
    // the shortlist selected these sessions on exactly this model.
    const datedAt = forModel
      ? (s.models.get(forModel)?.addedAt ?? lastAddedAt)
      : lastAddedAt;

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

    // Against `datedAt`, not `lastAddedAt`: the hint exists to say the shown
    // date is not the round's start, so it has to compare the shown date.
    const grewOverTime = datesOnly
      ? formatDay(s.startedAt) !== formatDay(datedAt)
      : dateOnly(s.startedAt) !== dateOnly(datedAt);

    return {
      card: {
        sessionId: s.id,
        href: arenaSessionPath(s.challenge.benchmark.slug, s.challenge.slug, s.id),
        challengeTitle: s.challenge.title,
        benchmarkTitle: s.challenge.benchmark.title,
        benchmarkColor: s.challenge.benchmark.color,
        lastAddedLabel: datesOnly ? formatDay(datedAt) : dateAndTime(datedAt),
        lastAddedShort: datesOnly ? formatDay(datedAt) : shortDateAndTime(datedAt),
        startedLabel: grewOverTime ? (datesOnly ? formatDay(s.startedAt) : dateOnly(s.startedAt)) : null,
        models,
        done,
        failed,
        queued,
        frameUrl: s.frameUrl,
        clipKind: s.clipKind,
      } satisfies ArenaLineupCard,
      rankAt: datedAt,
    };
  });

  // A round in the window can rank below an older one, when its only recent run
  // is a retry, so it is kept by membership instead of by position.
  let olderSlots = Math.max(0, take - inWindow.size);
  return cards
    .sort((a, b) => b.rankAt.getTime() - a.rankAt.getTime())
    .filter((c) => inWindow.has(c.card.sessionId) || olderSlots-- > 0)
    .map((c) => c.card);
}

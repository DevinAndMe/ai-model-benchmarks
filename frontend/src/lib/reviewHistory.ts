import { prisma } from "@/lib/db";

// Cross-round review — letting one Round Review cover entrants from more than
// one fan-out of the same challenge.
// Design: docs/design/20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md §12.
//
// The problem it solves is a scheduling one. A challenge gets run, then a month
// later three interesting models exist that did not exist then, and they get run
// again. Two fan-outs, two reviews, and no screen anywhere that ranks all nine
// answers against each other — even though every one of them answered the
// identical prompt.
//
// The whole feature rests on one question: **is this earlier run an answer to
// the same question?** Get that wrong and the deck confidently ranks answers to
// two different tasks, which is worse than having no cross-round feature at all.
// Two conditions have to hold, and both are checked rather than assumed:
//
//   1. **Same challenge version.** Runs snapshot the ChallengeVersion they
//      answered, precisely because the live prompt drifts. A run against v1.2 is
//      not comparable to one against v2.0 even though the challenge row is the
//      same, so the version id has to match exactly.
//
//   2. **Same input media.** On a vision or clip challenge the prompt is barely
//      half the question — the frame is the rest. Two fan-outs of `ad-teardown`
//      on two different clips share a prompt and a version and are completely
//      incomparable. So the set of input artifact URLs must match too, which
//      also means re-running the *same* frame later works fine, and that is the
//      case worth supporting.
//
// Everything else here is bookkeeping around those two rules.

/**
 * Hard ceiling on entrants in one review, however many rounds are pulled in.
 *
 * Two independent limits meet at roughly the same number, which is why this is
 * one constant rather than two:
 *
 *   • **Cost and truncation.** The judge reads every answer in full. Each
 *     entrant is up to MAX_RESPONSE_CHARS, so twelve of them is already a
 *     six-figure-character prompt on the coding suite.
 *   • **The deck.** The speed/spend/token charts and the podium are laid out on
 *     a fixed 1920×1080 sheet. They step down to a compact scale past eight
 *     entrants and stay legible on a stream to about twelve; past that the rows
 *     are too thin to read across a room, which defeats the point of the deck.
 *
 * The current round is never trimmed to fit — only historic entrants are, newest
 * first. A cap that silently dropped a model the host had just run would be a
 * bug dressed as a limit.
 */
export const MAX_REVIEW_ENTRANTS = 12;

/** One run, resolved to everything a review needs from it. */
export type EntrantRun = {
  runId: string;
  model: string;
  response: string;
  /** Output images (image-generation challenges). */
  images: string[];
  arenaSessionId: string | null;
  createdAt: Date;
  /** True when this came from an earlier fan-out rather than the current one. */
  fromEarlierRound: boolean;
};

/** What a run needs loaded to become an entrant. Shared by both queries below. */
const RUN_INCLUDE = {
  turns: { orderBy: { turnNumber: "desc" as const }, take: 1 },
  artifacts: true,
};

type LoadedRun = {
  id: string;
  model: string;
  createdAt: Date;
  arenaSessionId: string | null;
  challengeVersionId: string | null;
  turns: { response: string | null }[];
  artifacts: { type: string; url: string | null; turnId: string | null; metadata: string | null }[];
};

/**
 * The input artifacts a run was given, as a stable comparison key.
 *
 * Sorted and joined rather than compared as a set because it is used as a plain
 * string equality test. An empty string means "prompt only", which is its own
 * perfectly valid key and matches other prompt-only runs.
 */
export function inputKeyOf(run: Pick<LoadedRun, "artifacts">): string {
  const urls: string[] = [];
  for (const a of run.artifacts) {
    if (!a.url) continue;
    let isInput = false;
    try {
      isInput = JSON.parse(a.metadata ?? "{}").role === "input";
    } catch {
      isInput = false;
    }
    if (isInput) urls.push(a.url);
  }
  return [...new Set(urls)].sort().join("|");
}

export function toEntrant(run: LoadedRun, fromEarlierRound: boolean): EntrantRun {
  return {
    runId: run.id,
    model: run.model,
    response: run.turns[0]?.response ?? "",
    images: run.artifacts
      .filter((a) => a.turnId && a.type === "image" && a.url)
      .map((a) => a.url as string),
    arenaSessionId: run.arenaSessionId,
    createdAt: run.createdAt,
    fromEarlierRound,
  };
}

/**
 * Earlier runs of this challenge that answered the same question as this round.
 *
 * Returns them newest first and **one per model** — a model that ran the same
 * challenge four times contributes its most recent answer, not four. Models
 * already in the current round are excluded here rather than at the call site,
 * because "this model is already in the round" is a fact about comparability and
 * belongs with the other two rules.
 *
 * No date filter: the window is applied in selectEntrants, so the panel can show
 * how much sits *outside* the chosen window without a second query.
 */
export async function findComparableRuns(opts: {
  challengeId: string;
  /** The fan-out being reviewed — its own runs are never "history". */
  arenaSessionId: string;
  /** Version ids the current round answered. `null` is a real value here. */
  versionIds: (string | null)[];
  /** Input artifact URL key of the current round (see inputKeyOf). */
  inputKey: string;
  /** Models already present in the current round. */
  exclude: Set<string>;
}): Promise<EntrantRun[]> {
  const concrete = opts.versionIds.filter((v): v is string => v != null);
  const allowsNull = opts.versionIds.some((v) => v == null);

  // A round whose runs carry no version snapshot at all cannot be matched on
  // version, and matching on the challenge alone would sweep in answers to a
  // prompt that has since been rewritten. Refuse rather than guess.
  if (concrete.length === 0 && !allowsNull) return [];

  const rows = await prisma.run.findMany({
    where: {
      challengeId: opts.challengeId,
      status: "completed",
      NOT: { arenaSessionId: opts.arenaSessionId },
      OR: [
        ...(concrete.length ? [{ challengeVersionId: { in: concrete } }] : []),
        ...(allowsNull ? [{ challengeVersionId: null }] : []),
      ],
    },
    orderBy: { createdAt: "desc" },
    include: RUN_INCLUDE,
  });

  const byModel = new Map<string, EntrantRun>();
  for (const run of rows) {
    if (opts.exclude.has(run.model)) continue;
    if (byModel.has(run.model)) continue; // ordered desc — first hit is newest
    if (inputKeyOf(run) !== opts.inputKey) continue;
    // An empty answer is a failure mode, not an entrant. Feeding one to a judge
    // invites a critique of a model that never spoke — the same reason a review
    // only ever considers completed runs.
    if (!(run.turns[0]?.response ?? "").trim()) continue;
    byModel.set(run.model, toEntrant(run, true));
  }

  return [...byModel.values()].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

export type EntrantSelection = {
  /** What the judge will read, in order. Current round first, then history. */
  entrants: EntrantRun[];
  /** Historic entrants that made the cut. */
  history: EntrantRun[];
  /** Comparable historic entrants that did NOT fit under the cap. */
  droppedForCap: number;
  /** Comparable historic entrants outside the chosen date window. */
  droppedForDate: number;
};

/**
 * Assemble the entrant list for one review.
 *
 * Order matters and is not cosmetic: the current round comes first, so the
 * blinding letters A, B, C… land on the models the host just watched arrive.
 * History follows, newest first. Nothing here is shuffled — the judge sees a
 * stable order, and the blind map records it either way.
 */
export function selectEntrants(
  current: EntrantRun[],
  comparable: EntrantRun[],
  opts: { since: Date | null; maxEntrants?: number }
): EntrantSelection {
  const cap = opts.maxEntrants ?? MAX_REVIEW_ENTRANTS;
  const since = opts.since;

  const inWindow = since ? comparable.filter((r) => r.createdAt >= since) : comparable;

  // The current round is never trimmed. If it alone exceeds the cap, the cap
  // yields — the host ran those models deliberately, and dropping one silently
  // would be indistinguishable from a bug.
  const room = Math.max(cap - current.length, 0);
  const history = inWindow.slice(0, room);

  return {
    entrants: [...current, ...history],
    history,
    droppedForCap: inWindow.length - history.length,
    droppedForDate: comparable.length - inWindow.length,
  };
}

/**
 * Turn a relative window ("the last 90 days") into the absolute cutoff stored on
 * the review row.
 *
 * Zero or a missing value means "no cutoff" — every comparable round, however
 * old. That is a deliberate option rather than an oversight: on a challenge that
 * has only ever been run twice, "all of it" is the right answer.
 */
export function sinceFromDays(days: number | null | undefined, now = new Date()): Date | null {
  if (!days || days <= 0) return null;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

// Public URL shapes, in one place so page links, the sitemap, canonical tags
// and link-preview images all agree. No server imports: client components use
// these too.
//
//   model  /models/openai/gpt-6-astra        (the OpenRouter id, slash kept)
//   round  /benchmarks/coding/challenges/escalator-reversal-disaster/rounds/2026-11-12-51fe81
//   video  /videos/gemini-4-carbon-can-it-handle-my-challenges
//
// Older forms still resolve and redirect: /models/openai%2Fgpt-6-astra, a round
// by its full arenaSessionId, a video by its YouTube id.

/** encodeURIComponent, but ":" stays readable (claude-3.7-sonnet:thinking). */
const segment = (s: string) => encodeURIComponent(s).replace(/%3A/gi, ":");

/** A catalog model's page. Pass the catalog id; strip `:free` first where the
 * free twin should land on the paid model's page. */
export function modelPath(id: string): string {
  return `/models/${id.split("/").map(segment).join("/")}`;
}

/** The catch-all params of /models/[...id] back to the catalog id. */
export function modelIdFromParams(parts: string[]): string {
  return parts.map((p) => decodeURIComponent(p)).join("/");
}

// ─── Rounds ────────────────────────────────────────────────────────────────
//
// A round is an arena fan-out (Run.arenaSessionId, a UUID). Its slug is the UTC
// day of its first completed answer plus the first 6 hex digits of the id. The
// date alone is not enough: 219 public rounds fall on 147 (challenge, day)
// pairs. Resolution uses only the hex part, so if the first answer is later
// unpublished and the date moves, the old link still finds the round and
// redirects to the new slug.

const ROUND_PREFIX = 6;

export function roundSlug(session: string, startedAt: Date | string): string {
  const day = (startedAt instanceof Date ? startedAt.toISOString() : String(startedAt)).slice(0, 10);
  return `${day}-${session.replace(/-/g, "").slice(0, ROUND_PREFIX).toLowerCase()}`;
}

/** What a round URL segment names: a full session id, or a hex prefix. */
export function parseRoundSlug(raw: string): { session: string } | { prefix: string } | null {
  const s = decodeURIComponent(raw).toLowerCase();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s)) return { session: s };
  const m = /^(?:\d{4}-\d{2}-\d{2}-)?([0-9a-f]{6,32})$/.exec(s);
  return m ? { prefix: m[1] } : null;
}

export type RoundRef = {
  benchmark: string;
  challenge: string;
  session: string;
  /** The round's first completed answer (any model). */
  startedAt: Date | string;
};

/** `fromVideo` makes the round page lead with that video and ring its models. */
export function roundPath(r: RoundRef, fromVideo?: string): string {
  const base = `/benchmarks/${r.benchmark}/challenges/${r.challenge}/rounds/${roundSlug(r.session, r.startedAt)}`;
  return fromVideo ? `${base}?v=${encodeURIComponent(fromVideo)}` : base;
}

/** A round opened in the arena: its answers in columns, side by side. Read-only
 * on the public site; noindex there, with the round page as its canonical. */
export function arenaSessionPath(benchmark: string, challenge: string, session: string): string {
  return `/benchmarks/${benchmark}/challenges/${challenge}/arena?session=${encodeURIComponent(session)}`;
}

// ─── Videos ────────────────────────────────────────────────────────────────

/** A video's page. The slug comes from scripts/build-video-index.py, which
 * keeps a slug once assigned even if the YouTube title changes. */
export function videoPath(v: { slug: string }): string {
  return `/videos/${v.slug}`;
}

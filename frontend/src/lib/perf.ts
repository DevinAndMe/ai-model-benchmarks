// ─── Where did the page go? ───────────────────────────────────────────────
//
// Navigation slowness in this app has never once been the database (measured
// 2026-09-10: 723 runs, and the 106MB dev.db is 81.6MB of Turn.rawResponse
// blobs that most pages never read). It has been payload size and the absence
// of any loading state. But "it feels slow" is not a number, and re-deriving
// the numbers cost most of a session, so the numbers now print themselves.
//
// Server timings land in the `pnpm dev` terminal. Client navigation timings
// land in the browser console — see NavProgress.tsx.
//
// Both are dev-only and silent in production.

const ON = process.env.NODE_ENV !== "production";

/** Slower than this and the line is highlighted rather than merely printed. */
const SLOW_MS = 400;

function fmt(ms: number) {
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${Math.round(ms)}ms`;
}

/**
 * Time one awaited thing — almost always a Prisma query — and print what it
 * cost. Returns whatever it was given, so it wraps a call in place:
 *
 *   const challenge = await timed("challenge+runs", () =>
 *     prisma.challenge.findUnique({ ... })
 *   );
 *
 * The label is yours; prefix it with the page so a busy terminal stays
 * readable. Nothing is timed in production — the callback is simply awaited.
 */
export async function timed<T>(label: string, fn: () => Promise<T>): Promise<T> {
  if (!ON) return fn();
  const t0 = performance.now();
  try {
    return await fn();
  } finally {
    const ms = performance.now() - t0;
    const mark = ms >= SLOW_MS ? "  <-- slow" : "";
    console.log(`[perf] ${label} ${fmt(ms)}${mark}`);
  }
}

/**
 * A page-level stopwatch for when one label is not enough. Call `.mark()` after
 * each phase and `.done()` at the end; you get the splits and the total on one
 * line, which is what you want when comparing two challenges with very
 * different run counts.
 *
 *   const t = track("challenge:" + cSlug);
 *   const challenge = await prisma.challenge.findUnique({ ... });
 *   t.mark("query");
 *   ...
 *   t.done({ runs: challenge.runs.length });
 */
export function track(label: string) {
  const t0 = performance.now();
  let last = t0;
  const splits: string[] = [];

  return {
    mark(name: string) {
      if (!ON) return;
      const now = performance.now();
      splits.push(`${name} ${fmt(now - last)}`);
      last = now;
    },
    /**
     * `facts` are printed as-is — put the sizes that explain the time here
     * (run counts, model counts, payload bytes), because those are the numbers
     * that tell you whether a page got slower or merely got bigger.
     */
    done(facts?: Record<string, string | number>) {
      if (!ON) return;
      const total = performance.now() - t0;
      const detail = splits.length ? `  [${splits.join(", ")}]` : "";
      const extra = facts
        ? "  " +
          Object.entries(facts)
            .map(([k, v]) => `${k}=${v}`)
            .join(" ")
        : "";
      const mark = total >= SLOW_MS ? "  <-- slow" : "";
      console.log(`[perf] ${label} ${fmt(total)}${detail}${extra}${mark}`);
    },
  };
}

/**
 * Rough byte size of anything about to be handed to a Client Component. The
 * arena's 1.8MB RSC payload was invisible until it was weighed, so weigh it:
 * a prop that grows with the lineup is the thing most likely to make a page
 * slow as the suite grows.
 */
export function weigh(label: string, value: unknown) {
  if (!ON) return;
  try {
    const bytes = JSON.stringify(value)?.length ?? 0;
    const kb = bytes / 1024;
    const mark = kb >= 512 ? "  <-- heavy prop" : "";
    console.log(`[perf] ${label} payload ~${kb.toFixed(0)}KB${mark}`);
  } catch {
    // Circular or otherwise unstringifiable: not worth failing a render over.
  }
}

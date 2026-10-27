// Models whose old columns a restored Arena round hides by default.
//
// The user rarely goes back to these results: stealth previews, research
// releases, tiny or special-purpose models. A low-priority column still shows
// when it ran within RECENT_DAYS (it is then the thing being looked at), and
// the pager's "Show low-priority models" checkbox brings the rest back.
//
// Matched by id prefix, so a new version of the same family is covered.
// The first five families are the user's (2026-10-27); the rest were added
// from the coding rounds and can be removed if they turn out to be wanted.

export const LOW_PRIORITY_PREFIXES = [
  "reflection/beam",
  "recursive/flint",
  "unbiased/pareto",
  "stealth/",
  "nvidia/nemotron",
  // Added from the coding rounds: a diffusion LLM, an 8B model, a free
  // experimental release, a small coding model and a translation model.
  "inception/mercury",
  "ibm-granite/",
  "xingchen-agi/xing",
  "poolside/laguna-xs",
  "tencent/hy-mt",
] as const;

/** A low-priority column that ran within this many days is still shown. */
export const RECENT_DAYS = 2;

export function isLowPriority(model: string): boolean {
  return LOW_PRIORITY_PREFIXES.some((p) => model.startsWith(p));
}

/**
 * The low-priority models to leave out of a restored round: those whose latest
 * run there is older than RECENT_DAYS and that were not asked for by name.
 */
export function lowPriorityToHide(
  latestByModel: Iterable<[string, Date]>,
  askedFor: Set<string>
): string[] {
  const cutoff = Date.now() - RECENT_DAYS * 24 * 60 * 60 * 1000;
  return [...latestByModel]
    .filter(([m, at]) => isLowPriority(m) && at.getTime() < cutoff && !askedFor.has(m))
    .map(([m]) => m);
}

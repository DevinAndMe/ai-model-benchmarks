import { prisma } from "@/lib/db";

// Focused Round Review — judge a handful of comparable models instead of every
// answer the challenge has collected.
//
// The problem it solves is cost and relevance. A coding round accumulates two
// dozen answers, each a large HTML file, and the judge reads every one in full.
// For a video about one model against its peers (Kimi K3.1 Pro against the
// current flagships), most of those answers are noise: free stealth previews,
// retired models, a 0.5 $/M model nobody would compare it with. The host picks
// the entrants; the suggestion below only pre-fills the picker.
//
// The suggestion ranks by catalog output price, which stands in for "strength".
// It is a rough proxy and deliberately a transparent one: every exclusion comes
// back with its reason, so the panel can say why a model was left out.

/** How many entrants the "strongest" suggestion fills. */
export const FOCUS_SIZE = 6;

/**
 * A model's older release is dropped from the suggestion once the same vendor
 * has a candidate this much newer. Opus 5 (07-24) against Opus 5.5 (09-22) is
 * 60 days; Opus 5.5 against Sonnet 5.5 (09-28) is 6 days and both stay.
 */
const GENERATION_GAP_DAYS = 45;

export type FocusCandidate = {
  model: string;
  /** Catalog completion price in $ per million tokens; null when not in the catalog. */
  outputPerM: number | null;
  /** OpenRouter release date; null when not in the catalog. */
  releasedAt: string | null;
  availableOnOpenRouter: boolean;
  /** Has an answer in the round being reviewed (as opposed to an earlier round). */
  inCurrentRound: boolean;
  /** When this model's answer was recorded. */
  answeredAt: string;
  /** Why the suggestion left it out, or null when it is eligible. */
  excludedBecause: string | null;
};

/**
 * The family a model belongs to, with version numbers and tier suffixes removed:
 * `moonshotai/kimi-k3.1-pro` and `moonshotai/kimi-k3` are both `moonshotai/kimi-k`,
 * so only the newer one is suggested. Sonnet and Opus stay distinct families.
 */
export function familyOf(model: string): string {
  const [vendor, rest = ""] = model.toLowerCase().split(":")[0].split("/");
  const name = rest
    .replace(/\d+(\.\d+)*[a-z]?/g, "")
    .replace(/-(pro|max|plus|preview|exp|\d{4})\b/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return `${vendor}/${name}`;
}

function daysBetween(a: string, b: string): number {
  return (new Date(a).getTime() - new Date(b).getTime()) / 86_400_000;
}

/**
 * Mark every candidate that should not be suggested, with the reason.
 * Order of the checks is the order of the reasons a host would want to read.
 */
export function classifyCandidates(candidates: FocusCandidate[]): FocusCandidate[] {
  const out = candidates.map((c) => {
    let excludedBecause: string | null = null;
    if (c.outputPerM === null) excludedBecause = "not in the OpenRouter catalog";
    else if (!c.availableOnOpenRouter) excludedBecause = "retired from OpenRouter";
    else if (c.model.startsWith("stealth/") || c.model.includes(":free") || c.outputPerM === 0)
      excludedBecause = "free or stealth model";
    return { ...c, excludedBecause };
  });

  const eligible = () => out.filter((c) => !c.excludedBecause);

  // Previous generation: the same vendor has an eligible model released well after.
  for (const c of eligible()) {
    const vendor = c.model.split("/")[0];
    const newer = eligible().find(
      (o) =>
        o.model !== c.model &&
        o.model.split("/")[0] === vendor &&
        c.releasedAt &&
        o.releasedAt &&
        daysBetween(o.releasedAt, c.releasedAt) >= GENERATION_GAP_DAYS
    );
    if (newer) c.excludedBecause = `older generation than ${newer.model}`;
  }

  // Same family: keep the newest release.
  for (const c of eligible()) {
    const sibling = eligible().find(
      (o) =>
        o.model !== c.model &&
        familyOf(o.model) === familyOf(c.model) &&
        (o.releasedAt ?? "") > (c.releasedAt ?? "")
    );
    if (sibling) c.excludedBecause = `superseded by ${sibling.model}`;
  }

  return out;
}

/**
 * The suggested entrants: the pinned model (the one the round was run for), then
 * the eligible models by output price, newest first on a tie, up to `size`.
 * The pinned model is included even when it would be excluded — a review about a
 * stealth model has to contain the stealth model.
 */
export function suggestFocus(
  classified: FocusCandidate[],
  opts: { size?: number; pinned?: string | null } = {}
): string[] {
  const size = opts.size ?? FOCUS_SIZE;
  const ranked = classified
    .filter((c) => !c.excludedBecause && c.model !== opts.pinned)
    .sort(
      (a, b) =>
        (b.outputPerM ?? 0) - (a.outputPerM ?? 0) ||
        (b.releasedAt ?? "").localeCompare(a.releasedAt ?? "")
    )
    .map((c) => c.model);
  const pinned = opts.pinned && classified.some((c) => c.model === opts.pinned) ? [opts.pinned] : [];
  return [...pinned, ...ranked].slice(0, size);
}

/** Catalog rows for the given models, as FocusCandidate fields. */
export async function catalogFacts(models: string[]) {
  const rows = await prisma.openRouterModel.findMany({
    where: { id: { in: models } },
    select: { id: true, pricing: true, openrouterCreatedAt: true, availableOnOpenRouter: true },
  });
  const facts = new Map<
    string,
    { outputPerM: number | null; releasedAt: string; availableOnOpenRouter: boolean }
  >();
  for (const r of rows) {
    let outputPerM: number | null = null;
    try {
      const completion = Number(JSON.parse(r.pricing ?? "{}").completion);
      outputPerM = Number.isFinite(completion) ? Math.round(completion * 1e6 * 1000) / 1000 : null;
    } catch {
      outputPerM = null;
    }
    facts.set(r.id, {
      outputPerM,
      releasedAt: r.openrouterCreatedAt.toISOString(),
      availableOnOpenRouter: r.availableOnOpenRouter,
    });
  }
  return facts;
}

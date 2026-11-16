// Shared (de)serialization and picker ranking for OpenRouterModel rows.
// JSON-typed columns are stored as strings in SQLite and parsed back into
// objects/arrays for clients.

export type SerializedModel = {
  id: string;
  canonicalSlug: string | null;
  name: string;
  description: string;
  group: string | null;
  contextLength: number | null;
  maxCompletionTokens: number | null;
  primaryModality: string | null;
  inputModalities: string[];
  outputModalities: string[];
  supportedParameters: string[];
  pricing: Record<string, unknown>;
  defaultParameters: Record<string, unknown> | null;
  openrouterCreatedAt: string;
  knowledgeCutoff: string | null;
  expirationDate: string | null;
  huggingFaceId: string | null;
  isModerated: boolean;
  availableOnOpenRouter: boolean;
  lastSeenAt: string | null;
  isManual: boolean;
  notes: string | null;
  fetchedAt: string;
  // Curator layer — ours, not OpenRouter's. See schema.prisma.
  curatorSummary: string | null;
  curatorNote: string | null;
  audioInVideo: AudioVerdict;
  audioStandalone: AudioVerdict;
  audioProbedAt: string | null;
  audioProbeDetail: string | null;
};

/** null = never probed, which is distinct from "no audio". */
export type AudioVerdict = "hears" | "deaf" | "unclear" | null;

const AUDIO_VERDICTS = new Set(["hears", "deaf", "unclear"]);

function asVerdict(v: string | null): AudioVerdict {
  return v && AUDIO_VERDICTS.has(v) ? (v as AudioVerdict) : null;
}

type RawModelRow = {
  id: string;
  canonicalSlug: string | null;
  name: string;
  description: string;
  group: string | null;
  contextLength: number | null;
  maxCompletionTokens: number | null;
  primaryModality: string | null;
  inputModalities: string;
  outputModalities: string;
  supportedParameters: string;
  pricing: string;
  defaultParameters: string | null;
  openrouterCreatedAt: Date;
  knowledgeCutoff: string | null;
  expirationDate: string | null;
  huggingFaceId: string | null;
  isModerated: boolean;
  availableOnOpenRouter: boolean;
  lastSeenAt: Date | null;
  isManual: boolean;
  notes: string | null;
  fetchedAt: Date;
  curatorSummary: string | null;
  curatorNote: string | null;
  audioInVideo: string | null;
  audioStandalone: string | null;
  audioProbedAt: Date | null;
  audioProbeDetail: string | null;
};

function safeParse<T>(s: string | null, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

export function serializeModel(m: RawModelRow): SerializedModel {
  return {
    id: m.id,
    canonicalSlug: m.canonicalSlug,
    name: m.name,
    description: m.description,
    group: m.group,
    contextLength: m.contextLength,
    maxCompletionTokens: m.maxCompletionTokens,
    primaryModality: m.primaryModality,
    inputModalities: safeParse<string[]>(m.inputModalities, []),
    outputModalities: safeParse<string[]>(m.outputModalities, []),
    supportedParameters: safeParse<string[]>(m.supportedParameters, []),
    pricing: safeParse<Record<string, unknown>>(m.pricing, {}),
    defaultParameters: safeParse<Record<string, unknown> | null>(m.defaultParameters, null),
    openrouterCreatedAt: m.openrouterCreatedAt.toISOString(),
    knowledgeCutoff: m.knowledgeCutoff,
    expirationDate: m.expirationDate,
    huggingFaceId: m.huggingFaceId,
    isModerated: m.isModerated,
    availableOnOpenRouter: m.availableOnOpenRouter,
    lastSeenAt: m.lastSeenAt ? m.lastSeenAt.toISOString() : null,
    isManual: m.isManual,
    notes: m.notes,
    fetchedAt: m.fetchedAt.toISOString(),
    curatorSummary: m.curatorSummary,
    curatorNote: m.curatorNote,
    audioInVideo: asVerdict(m.audioInVideo),
    audioStandalone: asVerdict(m.audioStandalone),
    audioProbedAt: m.audioProbedAt ? m.audioProbedAt.toISOString() : null,
    audioProbeDetail: m.audioProbeDetail,
  };
}

// ─── Audio-in-video, as the UI should state it ──────────────────────────────
//
// Deliberately conservative: catalog modalities are a PRIOR, never a verdict.
// `input_modalities` says which content parts an endpoint accepts, not what
// survives inside a clip, so nothing here claims a model hears or is deaf
// without a probe behind it. An untested model reads "not tested" — dull, but
// on a livestream an unlabelled model is far safer than a confident wrong one.
export type AudioClaim = {
  state: "hears" | "deaf" | "unclear" | "untested" | "no-audio-input";
  label: string;
  /** True when the model may narrate a soundtrack it never received. */
  hallucinationRisk: boolean;
  detail: string;
};

export function audioClaim(m: {
  audioInVideo: AudioVerdict;
  audioStandalone: AudioVerdict;
  inputModalities: string[];
}): AudioClaim {
  const acceptsAudio = m.inputModalities.includes("audio");

  if (m.audioInVideo === "hears") {
    return {
      state: "hears",
      label: "Hears clip audio",
      hallucinationRisk: false,
      detail: "Probed: repeated a codeword that was only ever spoken on the audio track.",
    };
  }
  if (m.audioInVideo === "deaf") {
    return {
      state: "deaf",
      label: "Cannot hear clip audio",
      hallucinationRisk: true,
      detail: acceptsAudio
        ? "Probed: missed a spoken codeword inside the clip although it accepts standalone audio — its video path drops the track. Any comment it makes on sound is invented."
        : "Probed: missed a spoken codeword inside the clip. Any comment it makes on sound is invented.",
    };
  }
  if (m.audioInVideo === "unclear") {
    return {
      state: "unclear",
      label: "Clip audio unreliable",
      hallucinationRisk: true,
      detail: "Probed: partially recovered the spoken codeword. Treat sound commentary as unverified.",
    };
  }
  // Unprobed. State the prior without dressing it as a finding.
  if (!acceptsAudio) {
    return {
      state: "no-audio-input",
      label: "No audio input listed",
      hallucinationRisk: true,
      detail:
        "Not probed. OpenRouter lists no audio input for this model, so it most likely cannot hear a clip — but that field describes accepted content parts, not clip handling. Run `pnpm probe-audio` to settle it.",
    };
  }
  return {
    state: "untested",
    label: "Clip audio not tested",
    hallucinationRisk: true,
    detail:
      "Not probed. OpenRouter lists audio input, but that does not mean audio survives inside a video clip. Run `pnpm probe-audio` to settle it.",
  };
}

// ─── Picker ranking ─────────────────────────────────────────────────────────
//
// The pickers want "the model you'd actually reach for" on top, and
// openrouterCreatedAt alone can't deliver that: it is the date OpenRouter
// *listed* the endpoint, so a late-listed variant of an old generation (e.g. a
// gemini-3.1 image variant added last week) outranks the newest generation
// (gemini-3.5). rankCatalog orders a result set like this instead:
//
//   1. Router aliases (~vendor/…-latest ids, group "Router") sink to the very
//      bottom. They hide which model actually answered — bad for recorded
//      benchmarks — but stay reachable for off-camera smoke tests (runs store
//      resolvedModel, so even alias runs remain interpretable).
//   2. Vendors form blocks, the most recently active vendor first (newest
//      openrouterCreatedAt among its models in this result set).
//   3. Within a vendor: parsed version number descending — gemini-3.5-flash
//      above the 3.1 variants above gemini-3-pro — so the latest generation
//      leads even when older variants were listed later.
//   4. Ties: openrouterCreatedAt desc, then name asc.

export function isRouterAlias(m: { id: string; group: string | null }): boolean {
  return m.id.startsWith("~") || m.group === "Router";
}

// First plausible version number in the model part of the id ("gemini-3.5-flash"
// → 3.5, "qwen3.7-plus" → 3.7, "minimax-m3" → 3). Skips size/context chunks
// ("70b", "8k") and date-like chunks ≥1000 ("exp-1206"). Heuristic by design —
// version-less ids sort after versioned ones, and ties fall back to listing date.
export function versionFromModelId(id: string): number | null {
  const tail = id.slice(id.indexOf("/") + 1);
  for (const m of tail.matchAll(/(\d+(?:\.\d+)?)([a-z])?/gi)) {
    if (m[2] && /[bkm]/i.test(m[2])) continue; // 70b, 128k, … — not a version
    const n = parseFloat(m[1]);
    if (n >= 1000) continue; // 1206, 20250219, … — date-ish, not a version
    return n;
  }
  return null;
}

type RankableModel = {
  id: string;
  name: string;
  group: string | null;
  openrouterCreatedAt: Date;
};

export function rankCatalog<T extends RankableModel>(rows: T[]): T[] {
  const vendorOf = (id: string) => (id.includes("/") ? id.slice(0, id.indexOf("/")) : id);
  // A vendor's recency = its newest listing in this result set (aliases don't
  // count — "~google" is its own vendor string and sinks anyway).
  const vendorRecency = new Map<string, number>();
  for (const r of rows) {
    if (isRouterAlias(r)) continue;
    const v = vendorOf(r.id);
    const t = r.openrouterCreatedAt.getTime();
    if (t > (vendorRecency.get(v) ?? -Infinity)) vendorRecency.set(v, t);
  }
  return [...rows].sort((a, b) => {
    const aliasDiff = Number(isRouterAlias(a)) - Number(isRouterAlias(b));
    if (aliasDiff !== 0) return aliasDiff;
    const va = vendorOf(a.id);
    const vb = vendorOf(b.id);
    if (va !== vb) {
      const recencyDiff =
        (vendorRecency.get(vb) ?? 0) - (vendorRecency.get(va) ?? 0);
      if (recencyDiff !== 0) return recencyDiff;
      return va.localeCompare(vb);
    }
    const na = versionFromModelId(a.id);
    const nb = versionFromModelId(b.id);
    if (na !== nb) {
      if (na == null) return 1;
      if (nb == null) return -1;
      return nb - na;
    }
    const createdDiff =
      b.openrouterCreatedAt.getTime() - a.openrouterCreatedAt.getTime();
    if (createdDiff !== 0) return createdDiff;
    return a.name.localeCompare(b.name);
  });
}

// Format an OpenRouter pricing entry as $/M tokens. OpenRouter returns string
// dollar-amounts-per-token (e.g. "0.0000025"). Returns null if unparseable or
// zero. OpenRouter prices its routers ("Auto Router") at -1, meaning the price
// is whatever the routed-to model costs: that reads "varies".
export function formatPricePerMillion(raw: unknown): string | null {
  const n = parsePrice(raw);
  if (n === null || n === 0) return null;
  if (n < 0) return "varies";
  const perMil = n * 1_000_000;
  if (perMil >= 100) return `$${perMil.toFixed(0)}`;
  if (perMil >= 10) return `$${perMil.toFixed(1)}`;
  if (perMil >= 1) return `$${perMil.toFixed(2)}`;
  return `$${perMil.toFixed(3)}`;
}

/** A pricing entry as a number, or null when it is missing or not numeric (e.g. `overrides`). */
export function parsePrice(raw: unknown): number | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const n = typeof raw === "string" ? parseFloat(raw) : raw;
  return Number.isFinite(n) ? n : null;
}

/** "$0.003" style, for prices charged per request or per search rather than per token. */
export function formatPricePerRequest(raw: unknown): string | null {
  const n = parsePrice(raw);
  if (n === null || n === 0) return null;
  if (n < 0) return "varies";
  return `$${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`;
}

/**
 * Pricing fields OpenRouter charges per request (or per search), not per token.
 * Everything else in `pricing` is a per-token price, apart from `overrides`
 * (a list of tiered prices) and `discount` (a fraction).
 */
export const PER_REQUEST_PRICE_FIELDS = new Set(["request", "web_search"]);

/** The site-wide date style, "Nov 12, 2026", in UTC so server and browser agree. */
export function formatDay(d: Date | string, month: "short" | "long" = "short"): string {
  return new Date(d).toLocaleDateString("en-US", { year: "numeric", month, day: "numeric", timeZone: "UTC" });
}

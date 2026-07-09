// Shared (de)serialization for OpenRouterModel rows. JSON-typed columns are
// stored as strings in SQLite and parsed back into objects/arrays for clients.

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
};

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
  };
}

// Format an OpenRouter pricing entry as $/M tokens. OpenRouter returns string
// dollar-amounts-per-token (e.g. "0.0000025"). Returns null if unparseable.
export function formatPricePerMillion(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const n = typeof raw === "string" ? parseFloat(raw) : typeof raw === "number" ? raw : NaN;
  if (!Number.isFinite(n) || n === 0) return null;
  const perMil = n * 1_000_000;
  if (perMil >= 100) return `$${perMil.toFixed(0)}`;
  if (perMil >= 10) return `$${perMil.toFixed(1)}`;
  if (perMil >= 1) return `$${perMil.toFixed(2)}`;
  return `$${perMil.toFixed(3)}`;
}

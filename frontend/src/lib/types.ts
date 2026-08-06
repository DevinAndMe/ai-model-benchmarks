// Shared types for API responses and component props

// "vision-image" = uploaded image(s) + text prompt → text (e.g. photo Q&A);
// "vision-frame" = a frame grabbed from a local video + text prompt → text
//   (e.g. car identification — the Arena's load-video/grab-frame flow). What
//   the model receives is a *still*: this is image evaluation whose image
//   happens to come out of a video, which is why it is no longer called
//   "vision-video";
// "vision-clip"  = a whole short video or audio clip + text prompt → text. The
//   model gets the moving picture (and, if it has audio input, the sound) —
//   not one still. Needs a video- or audio-input model; the frame-grab types
//   only need image input;
// "image" = image *generation*. Keep in sync with TYPES in the challenge
// new/edit pages and the type switch in ModelPickerModal / arenaCatalogQuery.
// Display strings live in CHALLENGE_TYPE_LABELS below — never render the raw
// value. Retired values are handled by normalizeChallengeType.
export type ChallengeType =
  | "text" | "vision-image" | "vision-frame" | "vision-clip"
  | "image" | "tts" | "video" | "code" | "other";

// Authoring order for the type dropdowns: input-only types, then generation.
export const CHALLENGE_TYPES: ChallengeType[] = [
  "text", "vision-image", "vision-frame", "vision-clip",
  "image", "tts", "video", "code", "other",
];

// Stored values that predate a rename, mapped to what they mean now. Kept
// rather than hard-migrated everywhere because a row in a DB that hasn't had
// the update applied (a stale branch, an un-resynced snapshot) should still
// bucket, filter and label sanely instead of falling through to "other".
//   "vision"       — pre-split, before image/video-frame were distinguished.
//   "vision-video" — the frame-grab type's name until 2026-08-05; it read as
//                    "the model watches a video", which it never did.
const RETIRED_TYPES: Record<string, ChallengeType> = {
  vision: "vision-frame",
  "vision-video": "vision-frame",
};

export function normalizeChallengeType(type: string): ChallengeType | null {
  if (type in RETIRED_TYPES) return RETIRED_TYPES[type];
  return (CHALLENGE_TYPES as string[]).includes(type) ? (type as ChallengeType) : null;
}

// What a type is called on screen. Deliberately plain English rather than the
// stored slug: "VIS·V" above a card title told you nothing, and "vision-video"
// told you something false. Each label says what the model is actually handed.
export const CHALLENGE_TYPE_LABELS: Record<ChallengeType, string> = {
  text: "Text",
  "vision-image": "Image",
  "vision-frame": "Video frame",
  "vision-clip": "Video clip",
  image: "Image gen",
  tts: "Speech",
  video: "Video gen",
  code: "Code",
  other: "Other",
};

// One-liners for tooltips and the type dropdowns — the labels are short enough
// to be ambiguous on their own ("Image" takes one, "Image gen" makes one).
export const CHALLENGE_TYPE_HINTS: Record<ChallengeType, string> = {
  text: "Prompt only, text answer.",
  "vision-image": "A still image plus the prompt; the model answers in text.",
  "vision-frame":
    "One frame grabbed from a video, sent as a still image. Image evaluation — the video never leaves your machine, so an image-input model is enough.",
  "vision-clip":
    "The whole short video or audio file, not a still. Needs a video- or audio-input model.",
  image: "Prompt only; the model generates an image.",
  tts: "Prompt only; the model generates speech.",
  video: "Prompt only; the model generates video.",
  code: "Prompt only, code answer.",
  other: "Anything that doesn't fit the buckets above.",
};

export function challengeTypeLabel(type: string): string {
  const canonical = normalizeChallengeType(type);
  return canonical ? CHALLENGE_TYPE_LABELS[canonical] : type;
}

export function challengeTypeHint(type: string): string | undefined {
  const canonical = normalizeChallengeType(type);
  return canonical ? CHALLENGE_TYPE_HINTS[canonical] : undefined;
}
export type ScoringMethod = "numeric" | "subjective";
export type RunStatus = "pending" | "running" | "completed" | "failed";
export type ArtifactType =
  | "image" | "video" | "audio" | "html" | "iframe" | "code" | "text" | "youtube" | "other";

// Benchmark summary (for lists)
export type BenchmarkSummary = {
  id: string;
  title: string;
  slug: string;
  description: string;
  color: string | null;
  createdAt: string;
  updatedAt: string;
  _count: { challenges: number };
};

export type ChallengeVersionSummary = {
  id: string;
  majorVersion: number;
  minorVersion: number;
  changeNote: string;
  createdAt: string;
};

// Full challenge with relations
export type ChallengeWithRuns = {
  id: string;
  benchmarkId: string;
  benchmark: { id: string; title: string; slug: string; color: string | null };
  title: string;
  slug: string;
  description: string;
  type: ChallengeType;
  category: string | null;
  openingPrompt: string;
  scoringMethod: ScoringMethod;
  maxScore: number;
  majorVersion: number;
  minorVersion: number;
  maxTurns: number;
  createdAt: string;
  updatedAt: string;
  runs: RunSummary[];
  versions?: ChallengeVersionSummary[];
  tags: { tag: { id: string; name: string; color: string | null } }[];
};

export type RunSummary = {
  id: string;
  model: string;
  status: RunStatus;
  finalScore: number | null;
  scoreLabel: string | null;
  durationMs: number | null;
  totalInputTokens: number;
  totalOutputTokens: number;
  challengeVersion: { majorVersion: number; minorVersion: number } | null;
  createdAt: string;
};

export type RunDetail = RunSummary & {
  challengeId: string;
  challenge: { title: string; slug: string; type: ChallengeType; scoringMethod: ScoringMethod };
  provider: string;
  startedAt: string | null;
  completedAt: string | null;
  totalCostUsd: number;
  scoreNotes: string | null;
  externalId: string | null;
  externalMeta: string | null;
  turns: TurnDetail[];
  artifacts: ArtifactDetail[];
  tags: { tag: { id: string; name: string; color: string | null } }[];
};

export type ChatRole = "system" | "user" | "assistant";
export type ChatMessage = { role: ChatRole; content: string };

export type TurnDetail = {
  id: string;
  turnNumber: number;
  userMessage: string;
  response: string;
  messages: string | null; // JSON-encoded ChatMessage[]
  inputTokens: number;
  outputTokens: number;
  durationMs: number | null;
  costUsd: number;
  rawScore: number | null;
  startedAt: string | null;
  completedAt: string | null;
  artifacts: ArtifactDetail[];
};

export type ArtifactDetail = {
  id: string;
  type: ArtifactType;
  label: string | null;
  url: string | null;
  content: string | null;
  mimeType: string | null;
  metadata: string | null;
};

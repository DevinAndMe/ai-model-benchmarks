// Shared types for API responses and component props

// "vision-image" = uploaded image(s) + text prompt → text (e.g. photo Q&A);
// "vision-video" = a frame grabbed from a local video + text prompt → text
//   (e.g. car identification — the Arena's load-video/grab-frame flow);
// "vision-clip"  = a whole short video or audio clip + text prompt → text. The
//   model gets the moving picture (and, if it has audio input, the sound) —
//   not one still. Needs a video- or audio-input model; the frame-grab types
//   only need image input;
// "image" = image *generation*. Keep in sync with TYPES in the challenge
// new/edit pages, the type switch in ModelPickerModal / arenaCatalogQuery,
// and typeIcons in ChallengeList. ("vision" is the retired pre-split value —
// old rows were migrated to "vision-video".)
export type ChallengeType =
  | "text" | "vision-image" | "vision-video" | "vision-clip"
  | "image" | "tts" | "video" | "code" | "other";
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

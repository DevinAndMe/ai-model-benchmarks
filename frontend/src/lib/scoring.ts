// Maps subjective labels to numeric scores
export const SUBJECTIVE_SCALE = {
  excellent: 95,
  "very good": 85,
  good: 70,
  mediocre: 50,
  bad: 30,
  "very bad": 10,
} as const;

export type SubjectiveLabel = keyof typeof SUBJECTIVE_SCALE;
export const SUBJECTIVE_LABELS = Object.keys(SUBJECTIVE_SCALE) as SubjectiveLabel[];

export function subjectiveToNumeric(label: SubjectiveLabel): number {
  return SUBJECTIVE_SCALE[label];
}

export function numericToSubjective(score: number): SubjectiveLabel {
  if (score >= 90) return "excellent";
  if (score >= 78) return "very good";
  if (score >= 60) return "good";
  if (score >= 40) return "mediocre";
  if (score >= 20) return "bad";
  return "very bad";
}

// Calculate final score with retry penalties — one penalty step per turn beyond the first.
export function calculateFinalScore(
  rawScore: number,
  turnNumber: number,
  retryPenaltyPct: number
): number {
  if (turnNumber <= 1) return rawScore;
  const penalty = (turnNumber - 1) * retryPenaltyPct;
  return Math.max(0, rawScore * (1 - penalty / 100));
}

// Color coding for scores
export function scoreColor(score: number): string {
  if (score >= 80) return "text-emerald-500";
  if (score >= 60) return "text-blue-500";
  if (score >= 40) return "text-amber-500";
  if (score >= 20) return "text-orange-500";
  return "text-red-500";
}

export function scoreBgColor(score: number): string {
  if (score >= 80) return "bg-emerald-500/10 border-emerald-500/30";
  if (score >= 60) return "bg-blue-500/10 border-blue-500/30";
  if (score >= 40) return "bg-amber-500/10 border-amber-500/30";
  if (score >= 20) return "bg-orange-500/10 border-orange-500/30";
  return "bg-red-500/10 border-red-500/30";
}

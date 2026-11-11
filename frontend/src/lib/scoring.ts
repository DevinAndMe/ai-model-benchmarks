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

/**
 * The first line of every score note written by `pnpm grade-apply` (the
 * grade-round skill). It is how an automated grade is told apart from a hand
 * grade: the Arena's grade window and the review deck both read it.
 */
export const AUTO_GRADE_PREFIX = "[Auto-graded by Claude Code from screenshots]";

export function isAutoGraded(scoreNotes: string | null | undefined): boolean {
  return (scoreNotes ?? "").startsWith(AUTO_GRADE_PREFIX);
}

/** Marks a hand grade that replaced an auto-grade; the grade window reads it. */
export const REPLACED_AUTO_MARKER = "Auto-grade it replaced";

/**
 * Notes for a grade set by hand on a run that may carry an auto-grade.
 *
 * Without this, picking a label on an auto-graded run kept the auto prefix, so
 * the pill still said AUTO and the next `pnpm grade-apply` replaced the hand
 * grade (it only leaves runs alone whose notes lack the prefix). The auto-grade's
 * findings are kept below the hand grade's own reason, with its "Why" line
 * renamed so the grade window does not show it as the reason for the new label.
 * A run that was already hand-graded keeps its note as written.
 */
export function handGradeNotes(
  previous: string | null | undefined,
  label: string,
  reason?: string | null
): string | null {
  const prev = (previous ?? "").trim();
  const why = reason?.trim() ? `Why ${label}: ${reason.trim()}` : null;
  if (!isAutoGraded(prev)) {
    // Keep the earlier reason, but under the label it now explains.
    if (!why) return prev.replace(/^Why [^:\n]+:/i, `Why ${label}:`) || null;
    // Replace an earlier hand "Why" line rather than stacking a second one.
    const rest = prev.replace(/^Why [^:\n]+:[^\n]*\n?/i, "").trim();
    return rest ? `${why}\n${rest}` : why;
  }
  const lines = prev.split("\n");
  const gradedOn = lines[0].slice(AUTO_GRADE_PREFIX.length).trim();
  const body = lines.slice(1).join("\n").trim();
  const autoLabel = body.match(/^Why ([^:\n]+):/im)?.[1]?.trim() ?? "unknown";
  const autoBody = body.replace(/^Why ([^:\n]+):/gim, "Its reason ($1):");
  const header = `${REPLACED_AUTO_MARKER}: ${autoLabel}${gradedOn ? `, ${gradedOn}` : ""}`;
  return [why ?? `Why ${label}: set by hand in the grade window.`, "", header, autoBody].join("\n").trim();
}

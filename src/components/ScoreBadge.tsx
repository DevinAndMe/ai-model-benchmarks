"use client";

import { scoreColor, scoreBgColor, numericToSubjective } from "@/lib/scoring";

export function ScoreBadge({
  score,
  label,
  size = "md",
}: {
  score: number | null;
  label?: string | null;
  size?: "sm" | "md" | "lg";
}) {
  if (score === null && !label) {
    return (
      <span className="text-zinc-500 italic text-sm">Unscored</span>
    );
  }

  const numScore = score ?? 0;
  const displayLabel = label ?? numericToSubjective(numScore);

  const sizeClasses = {
    sm: "text-xs px-2 py-0.5",
    md: "text-sm px-3 py-1",
    lg: "text-lg px-4 py-2 font-bold",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium ${scoreBgColor(numScore)} ${sizeClasses[size]}`}
    >
      <span className={`font-bold ${scoreColor(numScore)}`}>
        {score !== null ? Math.round(score) : "—"}
      </span>
      <span className="text-zinc-400 capitalize">{displayLabel}</span>
    </span>
  );
}

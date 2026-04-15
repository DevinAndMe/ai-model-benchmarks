"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SUBJECTIVE_LABELS, subjectiveToNumeric } from "@/lib/scoring";

export function ScoreForm({
  runId,
  scoringMethod,
  currentScore,
  currentLabel,
  currentNotes,
}: {
  runId: string;
  scoringMethod: "numeric" | "subjective";
  currentScore: number | null;
  currentLabel: string | null;
  currentNotes: string | null;
}) {
  const router = useRouter();
  const [score, setScore] = useState(currentScore ?? 50);
  const [label, setLabel] = useState(currentLabel ?? "good");
  const [notes, setNotes] = useState(currentNotes ?? "");
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    const finalScore =
      scoringMethod === "subjective"
        ? subjectiveToNumeric(label as keyof typeof import("@/lib/scoring").SUBJECTIVE_SCALE)
        : score;

    await fetch(`/api/runs/${runId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        finalScore,
        scoreLabel: scoringMethod === "subjective" ? label : null,
        scoreNotes: notes || null,
      }),
    });

    setSaving(false);
    router.refresh();
  }

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
      {scoringMethod === "numeric" ? (
        <div className="mb-3">
          <label className="block text-sm text-zinc-400 mb-1">
            Score (0-100): <span className="font-bold text-zinc-200">{score}</span>
          </label>
          <input
            type="range"
            min={0}
            max={100}
            value={score}
            onChange={(e) => setScore(Number(e.target.value))}
            className="w-full accent-blue-500"
          />
        </div>
      ) : (
        <div className="mb-3">
          <label className="block text-sm text-zinc-400 mb-2">Rating</label>
          <div className="flex flex-wrap gap-2">
            {SUBJECTIVE_LABELS.map((l) => (
              <button
                key={l}
                onClick={() => setLabel(l)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium capitalize transition-colors ${
                  label === l
                    ? "bg-blue-600 text-white"
                    : "bg-zinc-800 text-zinc-400 hover:bg-zinc-700"
                }`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mb-3">
        <label className="block text-sm text-zinc-400 mb-1">Notes</label>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          placeholder="Optional scoring notes..."
          className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
        />
      </div>

      <button
        onClick={handleSave}
        disabled={saving}
        className="rounded-md bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 transition-colors"
      >
        {saving ? "Saving..." : currentScore !== null ? "Update Score" : "Save Score"}
      </button>
    </div>
  );
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ThumbsUp, ThumbsDown, X } from "lucide-react";

// Optional 3-state flag on a sample: unmarked / good / bad.
// Maps to Turn.rawScore: null | 100 | 0. Skipping is the default.
//
// Rendered in two places for sampler runs — on each sample card in the turn
// list, and on each tile of the sample gallery — so it keeps its state on the
// server (router.refresh()) rather than in a parent, letting both views agree.
export function SampleFlagControl({
  turnId,
  rawScore,
  size = "md",
}: {
  turnId: string;
  rawScore: number | null;
  /** "sm" for the dense gallery tiles, "md" for the sample card header. */
  size?: "sm" | "md";
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [score, setScore] = useState<number | null>(rawScore);

  async function setFlag(next: number | null) {
    if (busy) return;
    setBusy(true);
    const prev = score;
    setScore(next);
    try {
      const res = await fetch(`/api/turns/${turnId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawScore: next }),
      });
      if (!res.ok) throw new Error("save failed");
      router.refresh();
    } catch {
      setScore(prev);
    } finally {
      setBusy(false);
    }
  }

  const isGood = score !== null && score >= 50;
  const isBad = score !== null && score < 50;
  const icon = size === "sm" ? "h-3 w-3" : "h-3.5 w-3.5";
  const pad = size === "sm" ? "p-0.5" : "p-1";

  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        title="Mark good"
        onClick={() => setFlag(isGood ? null : 100)}
        disabled={busy}
        className={`rounded ${pad} transition-colors ${
          isGood
            ? "bg-emerald-500/20 text-emerald-400"
            : "text-zinc-500 hover:text-emerald-400 hover:bg-emerald-500/10"
        }`}
      >
        <ThumbsUp className={icon} />
      </button>
      <button
        type="button"
        title="Mark off"
        onClick={() => setFlag(isBad ? null : 0)}
        disabled={busy}
        className={`rounded ${pad} transition-colors ${
          isBad
            ? "bg-red-500/20 text-red-400"
            : "text-zinc-500 hover:text-red-400 hover:bg-red-500/10"
        }`}
      >
        <ThumbsDown className={icon} />
      </button>
      {score !== null && (
        <button
          type="button"
          title="Clear"
          onClick={() => setFlag(null)}
          disabled={busy}
          className={`rounded ${pad} text-zinc-500 hover:text-zinc-300`}
        >
          <X className={icon} />
        </button>
      )}
    </div>
  );
}

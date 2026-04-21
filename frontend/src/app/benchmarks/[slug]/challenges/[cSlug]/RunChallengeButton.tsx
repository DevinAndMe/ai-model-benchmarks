"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Play } from "lucide-react";

export function RunChallengeButton({
  challengeId,
  benchmarkSlug,
}: {
  challengeId: string;
  benchmarkSlug: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [model, setModel] = useState("openai/gpt-4o");
  const [error, setError] = useState<string | null>(null);

  async function handleRun() {
    setRunning(true);
    setError(null);

    try {
      const res = await fetch("/api/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId, model }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error ?? "Run failed");
      }

      const run = await res.json();
      router.push(`/benchmarks/${benchmarkSlug}/runs/${run.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
      setRunning(false);
    }
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 transition-colors"
      >
        <Play className="h-4 w-4" />
        Run Challenge
      </button>
    );
  }

  return (
    <div className="rounded-lg border border-zinc-700 bg-zinc-900 p-4 w-80">
      <h3 className="text-sm font-semibold mb-3">Run Challenge</h3>

      {error && (
        <div className="rounded-md bg-red-500/10 border border-red-500/30 p-2 text-xs text-red-400 mb-3">
          {error}
        </div>
      )}

      <label className="block text-xs text-zinc-400 mb-1">Model</label>
      <input
        type="text"
        value={model}
        onChange={(e) => setModel(e.target.value)}
        placeholder="e.g. openai/gpt-4o"
        className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-sm text-zinc-100 mb-3 focus:border-blue-500 focus:outline-none"
      />

      <div className="flex gap-2">
        <button
          onClick={handleRun}
          disabled={running || !model}
          className="flex-1 rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 transition-colors"
        >
          {running ? "Running..." : "Execute"}
        </button>
        <button
          onClick={() => setOpen(false)}
          className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-400 hover:bg-zinc-800 transition-colors"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

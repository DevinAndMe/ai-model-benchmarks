"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type ChainMode = "single" | "chat" | "sampler";

// Server-side ceiling on one batch (MAX_BATCH in the resubmit route).
const MAX_BATCH = 12;
const BATCH_SIZE_KEY = "benchmarks.samplerBatchSize";

type BatchOutcome = { created: number; requested: number; failures: string[] };

export function ContinueChainButtons({
  runId,
  chainMode,
  turnsUsed,
  maxTurns,
}: {
  runId: string;
  chainMode: ChainMode;
  turnsUsed: number;
  maxTurns: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [followUp, setFollowUp] = useState("");
  const [showChatInput, setShowChatInput] = useState(false);
  const [batchSize, setBatchSize] = useState(4);
  const [lastBatch, setLastBatch] = useState<BatchOutcome | null>(null);
  const [elapsed, setElapsed] = useState(0);

  const exhausted = turnsUsed >= maxTurns;
  const remaining = Math.max(0, maxTurns - turnsUsed);
  // What the next press will actually fire, after the sample budget and the
  // server's per-batch ceiling have their say.
  const nextBatch = Math.min(batchSize, remaining, MAX_BATCH);

  // Remembered across runs — batch size is a habit ("four at a time"), not a
  // property of this particular run. Read after mount: no localStorage on the
  // server, and a mismatch would trip hydration.
  useEffect(() => {
    const stored = Number(localStorage.getItem(BATCH_SIZE_KEY));
    if (Number.isFinite(stored) && stored >= 1) setBatchSize(Math.min(stored, MAX_BATCH));
  }, []);

  // Batches are one long request with no streaming progress, so show the clock
  // ticking — an image batch can easily run half a minute.
  useEffect(() => {
    if (!busy) return;
    setElapsed(0);
    const started = Date.now();
    const t = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(t);
  }, [busy]);

  if (chainMode === "single") return null;

  function updateBatchSize(next: number) {
    const clamped = Math.max(1, Math.min(next, MAX_BATCH));
    setBatchSize(clamped);
    try {
      localStorage.setItem(BATCH_SIZE_KEY, String(clamped));
    } catch {
      /* private mode / blocked storage — the in-memory value still works */
    }
  }

  async function fire(endpoint: "refine" | "resubmit", body: object) {
    setBusy(true);
    setError(null);
    setLastBatch(null);
    try {
      const res = await fetch(`/api/runs/${runId}/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error ?? data.details ?? `${endpoint} failed`);
      }
      if (endpoint === "resubmit") {
        setLastBatch({
          created: data.created ?? 1,
          requested: data.requested ?? 1,
          failures: data.failures ?? [],
        });
      }
      setFollowUp("");
      setShowChatInput(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-zinc-200">
          {chainMode === "chat" ? "Continue chat" : "Sample more"}
        </h2>
        <span className="text-xs text-zinc-500">
          {turnsUsed} / {maxTurns} {chainMode === "sampler" ? "samples" : "turns"} used
        </span>
      </div>

      {error && (
        <div className="rounded-md bg-red-500/10 border border-red-500/30 p-2 text-xs text-red-400">
          {error}
        </div>
      )}

      {chainMode === "sampler" && lastBatch && !error && (
        <div
          className={`rounded-md border p-2 text-xs ${
            lastBatch.failures.length
              ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
              : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
          }`}
        >
          {lastBatch.created} of {lastBatch.requested} samples generated
          {lastBatch.failures.length > 0 && ` — ${lastBatch.failures[0]}`}
        </div>
      )}

      {chainMode === "chat" ? (
        showChatInput ? (
          <div className="space-y-2">
            <textarea
              value={followUp}
              onChange={(e) => setFollowUp(e.target.value)}
              rows={3}
              placeholder="Next user message…"
              className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
              disabled={busy}
            />
            <div className="flex gap-2">
              <button
                onClick={() => fire("refine", { refinementPrompt: followUp })}
                disabled={busy || exhausted || !followUp.trim()}
                className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 transition-colors"
              >
                {busy ? "Sending…" : "Send turn"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowChatInput(false);
                  setFollowUp("");
                }}
                disabled={busy}
                className="rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-700"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            onClick={() => setShowChatInput(true)}
            disabled={exhausted}
            className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 transition-colors"
          >
            Continue chat
          </button>
        )
      ) : exhausted ? null : (
        <div className="space-y-2">
          <div className="flex items-end gap-3">
            <label className="text-xs text-zinc-400">
              <span className="mb-1 block">Batch size</span>
              <input
                type="number"
                min={1}
                max={MAX_BATCH}
                value={batchSize}
                onChange={(e) => updateBatchSize(Number(e.target.value))}
                disabled={busy}
                className="w-20 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1.5 text-sm text-zinc-100 focus:border-purple-500 focus:outline-none disabled:opacity-50"
              />
            </label>
            <button
              onClick={() => fire("resubmit", { count: nextBatch })}
              disabled={busy}
              className="rounded-md bg-purple-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-purple-500 disabled:opacity-50 transition-colors"
            >
              {busy
                ? `Sampling… ${elapsed}s`
                : `Generate ${nextBatch} ${nextBatch === 1 ? "sample" : "samples"}`}
            </button>
          </div>
          <p className="text-xs text-zinc-500">
            {remaining} of {maxTurns} samples left. The batch runs in parallel and then
            stops — press again for the next one, so a bad prompt costs one batch instead
            of the whole budget.
          </p>
        </div>
      )}

      {exhausted && (
        <div className="text-xs text-amber-400">
          Cap reached. Edit the challenge to raise it if you need more {chainMode === "sampler" ? "samples" : "turns"}.
        </div>
      )}
    </div>
  );
}

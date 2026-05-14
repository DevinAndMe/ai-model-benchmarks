"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type ChainMode = "single" | "chat" | "sampler";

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

  const exhausted = turnsUsed >= maxTurns;

  if (chainMode === "single") return null;

  async function fire(endpoint: "refine" | "resubmit", body: object) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/runs/${runId}/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? data.details ?? `${endpoint} failed`);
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
          {chainMode === "chat" ? "Continue chat" : "Resubmit (sampler)"}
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
      ) : (
        <button
          onClick={() => fire("resubmit", {})}
          disabled={busy || exhausted}
          className="rounded-md bg-purple-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-purple-500 disabled:opacity-50 transition-colors"
        >
          {busy ? "Sampling…" : "Resubmit"}
        </button>
      )}

      {exhausted && (
        <div className="text-xs text-amber-400">
          Cap reached. Edit the challenge to raise it if you need more {chainMode === "sampler" ? "samples" : "turns"}.
        </div>
      )}
    </div>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Layers, Loader2 } from "lucide-react";
import { Markdown } from "@/components/Markdown";
import { SampleFlagControl } from "@/components/SampleFlagControl";

export type TakesTake = {
  id: string;
  turnNumber: number;
  response: string;
  outputTokens: number;
  durationMs: number | null;
  rawScore: number | null;
  finishReason: string | null;
};

export type TakesRun = {
  id: string;
  model: string;
  createdAt: string;
  versionLabel: string | null;
  reasoningEffort: string | null;
  costUsd: number;
  prompt: string;
  takes: TakesTake[];
};

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

// Default for drawing missing takes. Temperature is not recorded on a Run, so
// this cannot be read back from take 1 — it has to be typed to match whatever
// the Arena sent. See fillTakes in ArenaView, which passes its own value.
const DEFAULT_FILL_TEMPERATURE = 1;

function wordCount(text: string) {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

export function TakesView({
  benchmarkSlug,
  challengeSlug,
  challengeTitle,
  isSampler,
  maxTakes,
  versionLabel,
  runs,
  currentId,
}: {
  benchmarkSlug: string;
  challengeSlug: string;
  challengeTitle: string;
  isSampler: boolean;
  maxTakes: number;
  versionLabel: string;
  runs: TakesRun[];
  currentId: string | null;
}) {
  const router = useRouter();
  const base = `/benchmarks/${benchmarkSlug}/challenges/${challengeSlug}`;
  const index = runs.findIndex((r) => r.id === currentId);
  const run = index >= 0 ? runs[index] : null;

  const go = useCallback(
    (i: number) => {
      if (runs.length === 0) return;
      const next = runs[(i + runs.length) % runs.length];
      router.push(`${base}/takes?run=${next.id}`, { scroll: true });
    },
    [runs, router, base]
  );

  // ←/→ walk the models, so a recording can page through the lineup without
  // touching the mouse. Ignored while typing in a field.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA")) return;
      if (e.key === "ArrowLeft") go(index - 1);
      if (e.key === "ArrowRight") go(index + 1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, index]);

  const [showPrompt, setShowPrompt] = useState(false);
  const [fillTemp, setFillTemp] = useState(DEFAULT_FILL_TEMPERATURE);
  const [filling, setFilling] = useState(false);
  const [fillError, setFillError] = useState<string | null>(null);

  async function fillMissing() {
    if (!run) return;
    setFilling(true);
    setFillError(null);
    try {
      const res = await fetch(`/api/runs/${run.id}/resubmit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ count: maxTakes - run.takes.length, temperature: fillTemp }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setFillError(data.details ?? data.error ?? `HTTP ${res.status}`);
      else if (Array.isArray(data.failures) && data.failures.length > 0)
        setFillError(`${data.failures.length} take(s) failed: ${data.failures[0]}`);
      router.refresh();
    } catch (err) {
      setFillError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setFilling(false);
    }
  }

  const missing = run ? Math.max(0, maxTakes - run.takes.length) : 0;
  // Three takes read best as three columns; more than three wrap rather than
  // shrinking every column to a sliver.
  const cols = run ? Math.min(Math.max(run.takes.length, 1), 3) : 1;

  return (
    <div className="mx-auto max-w-[1800px] px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6">
        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sky-400">
          <Layers className="h-3.5 w-3.5" /> Takes · v{versionLabel}
        </p>
        <h1 className="mt-1 text-3xl font-bold text-white sm:text-4xl">
          <Link href={base} className="hover:text-sky-300" title="Open the challenge page">
            {challengeTitle}
          </Link>
        </h1>
        <p className="mt-1 text-sm text-zinc-400">
          Same prompt, {maxTakes} independent generations per model. ←/→ to change model.
        </p>
        {!isSampler && (
          <p className="mt-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-sm text-amber-200">
            This challenge is not a sampler, so its runs hold one answer each (or a chat).
            Set Chain mode to “sampler” to collect takes.
          </p>
        )}
      </div>

      {runs.length === 0 || !run ? (
        <div className="rounded-lg border border-dashed border-zinc-700 p-8 text-center text-zinc-500">
          No runs yet. Run the challenge in the{" "}
          <Link href={`${base}/arena`} className="text-sky-400 hover:text-sky-300">
            Arena
          </Link>{" "}
          — each column draws all {maxTakes} takes.
        </div>
      ) : (
        <>
          {/* Model navigator */}
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <button
              onClick={() => go(index - 1)}
              className="rounded-md border border-zinc-700 bg-zinc-900 p-2 text-zinc-300 hover:bg-zinc-800"
              title="Previous model (←)"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h2 className="truncate font-mono text-2xl font-semibold text-sky-200">{run.model}</h2>
              <p className="text-xs text-zinc-500">
                {index + 1} of {runs.length} · {new Date(run.createdAt).toLocaleString()}
                {run.versionLabel && ` · v${run.versionLabel}`}
                {run.reasoningEffort && ` · effort ${run.reasoningEffort}`}
                {run.costUsd > 0 && ` · $${run.costUsd.toFixed(4)}`}
                {" · "}
                <Link href={`/benchmarks/${benchmarkSlug}/runs/${run.id}`} className="text-zinc-400 hover:text-zinc-200">
                  run page
                </Link>
              </p>
            </div>
            <button
              onClick={() => go(index + 1)}
              className="rounded-md border border-zinc-700 bg-zinc-900 p-2 text-zinc-300 hover:bg-zinc-800"
              title="Next model (→)"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
            <select
              value={run.id}
              onChange={(e) => router.push(`${base}/takes?run=${e.target.value}`)}
              className="ml-auto max-w-xs rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-200"
            >
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.model} — {r.takes.length}/{maxTakes}
                  {r.versionLabel ? ` · v${r.versionLabel}` : ""} · {r.createdAt.slice(0, 10)}
                </option>
              ))}
            </select>
          </div>

          {/* The takes */}
          <div
            className="grid grid-cols-1 gap-4 lg:[grid-template-columns:var(--takes-cols)]"
            style={{ ["--takes-cols" as string]: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {run.takes.map((take, i) => {
              const words = wordCount(take.response);
              return (
                <section
                  key={take.id}
                  className="flex min-w-0 flex-col rounded-lg border border-zinc-800 bg-zinc-900/60"
                >
                  <header className="flex items-center justify-between gap-2 border-b border-zinc-800 px-4 py-2">
                    <span className="text-lg font-bold text-white">Take {LETTERS[i] ?? i + 1}</span>
                    <div className="flex items-center gap-3 text-xs text-zinc-500">
                      <span>{words} words</span>
                      {take.durationMs !== null && <span>{(take.durationMs / 1000).toFixed(1)}s</span>}
                      {take.finishReason === "length" && <span className="text-amber-400">⚠ cut off</span>}
                      {isSampler && <SampleFlagControl turnId={take.id} rawScore={take.rawScore} />}
                    </div>
                  </header>
                  <div className="px-5 py-4 text-[15px] leading-relaxed text-zinc-200">
                    {take.response.trim() ? (
                      <Markdown>{take.response}</Markdown>
                    ) : (
                      <p className="italic text-zinc-500">(empty answer)</p>
                    )}
                  </div>
                </section>
              );
            })}
          </div>

          {isSampler && missing > 0 && (
            <div className="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 text-sm">
              <span className="text-zinc-300">
                {run.takes.length} of {maxTakes} takes.
              </span>
              <label className="flex items-center gap-1.5 text-zinc-400">
                temperature
                <input
                  type="number"
                  step={0.1}
                  min={0}
                  max={2}
                  value={fillTemp}
                  onChange={(e) => setFillTemp(Number(e.target.value))}
                  className="w-16 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-zinc-200"
                />
              </label>
              <button
                onClick={fillMissing}
                disabled={filling}
                className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3 py-1.5 font-medium text-white hover:bg-sky-500 disabled:opacity-60"
              >
                {filling && <Loader2 className="h-4 w-4 animate-spin" />}
                Draw {missing} missing {missing === 1 ? "take" : "takes"}
              </button>
              <span className="text-xs text-zinc-500">
                Temperature is not stored on the run; set it to what take 1 was drawn at.
              </span>
              {fillError && <span className="w-full text-red-300">{fillError}</span>}
            </div>
          )}

          <div className="mt-6">
            <button
              onClick={() => setShowPrompt((v) => !v)}
              className="text-sm text-zinc-500 hover:text-zinc-300"
            >
              {showPrompt ? "Hide" : "Show"} the prompt
            </button>
            {showPrompt && (
              <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-zinc-800 bg-zinc-950 p-4 text-sm text-zinc-300">
                {run.prompt}
              </pre>
            )}
          </div>
        </>
      )}
    </div>
  );
}

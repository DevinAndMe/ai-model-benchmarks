"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Swords, RotateCcw, SkipForward, Trophy } from "lucide-react";
import { ModelBadge } from "@/components/ModelBadge";
import { Markdown } from "@/components/Markdown";
import { computeElo, type EloGame } from "@/lib/elo";

export type H2HRun = {
  id: string;
  model: string;
  createdAt: string;
  versionLabel: string | null;
  response: string;
  imageUrls: string[];
};

export type H2HVote = {
  id: string;
  winner: "A" | "B" | "tie";
  runAId: string;
  modelA: string;
  runBId: string;
  modelB: string;
};

// Pick a random pair of runs from two different models. Prefers the models
// with the fewest recorded games so the ranking converges evenly instead of
// re-grilling the same popular pair.
function pickPair(runs: H2HRun[], games: Map<string, number>): [H2HRun, H2HRun] | null {
  const byModel = new Map<string, H2HRun[]>();
  for (const r of runs) {
    const list = byModel.get(r.model) ?? [];
    list.push(r);
    byModel.set(r.model, list);
  }
  const models = Array.from(byModel.keys());
  if (models.length < 2) return null;

  // Sort models by games played (fewest first) with random tie-breaking, then
  // pair the least-played model with a random other model.
  const shuffled = [...models].sort(
    (a, b) => (games.get(a) ?? 0) - (games.get(b) ?? 0) || Math.random() - 0.5
  );
  const modelA = shuffled[0];
  const others = shuffled.slice(1);
  const modelB = others[Math.floor(Math.random() * others.length)];

  const pick = (list: H2HRun[]) => list[Math.floor(Math.random() * list.length)];
  const a = pick(byModel.get(modelA)!);
  const b = pick(byModel.get(modelB)!);
  // Randomize which side is A so position never correlates with a model.
  return Math.random() < 0.5 ? [a, b] : [b, a];
}

export function HeadToHeadView({
  benchmarkSlug,
  challengeId,
  challengeSlug,
  challengeTitle,
  runs,
  initialVotes,
}: {
  benchmarkSlug: string;
  challengeId: string;
  challengeSlug: string;
  challengeTitle: string;
  runs: H2HRun[];
  initialVotes: H2HVote[];
}) {
  const [votes, setVotes] = useState<H2HVote[]>(initialVotes);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The pair being judged. `revealed` = a vote was just cast; identities shown.
  // pickPair() uses Math.random(), so it must NOT run during the initial render:
  // that render happens on both the server and during client hydration, and the
  // two would pick different pairs, producing a hydration mismatch. Start null
  // and choose the first pair in an effect, after hydration (client only).
  const [pair, setPair] = useState<[H2HRun, H2HRun] | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [lastVoteId, setLastVoteId] = useState<string | null>(null);

  // Whether a match is even possible — computed deterministically so the server
  // and client agree on whether to show the empty state vs. the loading state.
  const canMatch = useMemo(
    () => new Set(runs.map((r) => r.model)).size >= 2,
    [runs]
  );

  // Pick the opening pair once we're mounted on the client.
  useEffect(() => {
    setPair(pickPair(runs, gamesPerModel(initialVotes)));
    // Mount-only; later pairs come from nextPair(). runs/initialVotes are stable
    // props for the life of this component.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const standings = useMemo(() => {
    const games: EloGame[] = votes.map((v) => ({
      modelA: v.modelA,
      modelB: v.modelB,
      winner: v.winner,
    }));
    return computeElo(games);
  }, [votes]);

  function nextPair() {
    setRevealed(false);
    setLastVoteId(null);
    setError(null);
    setPair(pickPair(runs, gamesPerModel(votes)));
  }

  async function vote(winner: "A" | "B" | "tie") {
    if (!pair || saving || revealed) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/headtohead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeId,
          runAId: pair[0].id,
          runBId: pair[1].id,
          winner,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
      setVotes((prev) => [
        ...prev,
        {
          id: data.id,
          winner,
          runAId: pair[0].id,
          modelA: pair[0].model,
          runBId: pair[1].id,
          modelB: pair[1].model,
        },
      ]);
      setLastVoteId(data.id);
      setRevealed(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Vote failed");
    } finally {
      setSaving(false);
    }
  }

  async function undoLast() {
    if (!lastVoteId || saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/headtohead", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voteId: lastVoteId }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error ?? `HTTP ${res.status}`);
      }
      setVotes((prev) => prev.filter((v) => v.id !== lastVoteId));
      setLastVoteId(null);
      setRevealed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Undo failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 lg:px-8 py-8">
      <div className="mb-6">
        <Link
          href={`/benchmarks/${benchmarkSlug}/challenges/${challengeSlug}`}
          className="text-sm text-zinc-500 hover:text-zinc-300"
        >
          ← {challengeTitle}
        </Link>
        <h1 className="text-3xl font-bold mt-1 flex items-center gap-2">
          <Swords className="h-7 w-7 text-blue-400" /> Head-to-head
        </h1>
        <p className="text-zinc-400 mt-1 text-sm max-w-3xl">
          Two answers, shown blind. Pick the better one (or call a tie) — identities are revealed
          after you vote, and the Elo table updates live. Votes are per run; ratings are per model.
        </p>
      </div>

      {error && (
        <div className="mb-4 rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {!canMatch ? (
        <div className="rounded-lg border border-dashed border-zinc-700 p-12 text-center text-zinc-500">
          Need completed runs from at least two different models to hold a match.
        </div>
      ) : !pair ? (
        <div className="rounded-lg border border-dashed border-zinc-700 p-12 text-center text-zinc-500">
          Picking a match…
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6">
          <div>
            {/* The two contenders */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
              {([0, 1] as const).map((i) => {
                const run = pair[i];
                const side = i === 0 ? "A" : "B";
                return (
                  <div
                    key={run.id}
                    className="rounded-lg border border-zinc-800 bg-zinc-900/50 overflow-hidden flex flex-col"
                  >
                    <div className="border-b border-zinc-800 bg-zinc-900 p-3 flex items-center justify-between">
                      <span className="text-sm font-bold text-zinc-200">Answer {side}</span>
                      {revealed ? (
                        <span className="flex items-center gap-2">
                          <ModelBadge model={run.model} />
                          {run.versionLabel && (
                            <span className="text-[10px] font-mono text-zinc-500">
                              v{run.versionLabel}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-xs text-zinc-600 italic">identity hidden</span>
                      )}
                    </div>
                    {run.imageUrls.length > 0 && (
                      <div className="p-3 border-b border-zinc-800 grid grid-cols-2 gap-2">
                        {run.imageUrls.map((url) => (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            key={url}
                            src={url}
                            alt={`Answer ${side} image`}
                            className="w-full rounded-md border border-zinc-800"
                          />
                        ))}
                      </div>
                    )}
                    <div className="p-3 text-sm text-zinc-200 max-h-[28rem] overflow-y-auto flex-1">
                      <Markdown>{run.response}</Markdown>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Vote controls */}
            {!revealed ? (
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  onClick={() => vote("A")}
                  disabled={saving}
                  className="rounded-md bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  A is better
                </button>
                <button
                  onClick={() => vote("tie")}
                  disabled={saving}
                  className="rounded-md border border-zinc-700 bg-zinc-800 px-6 py-2.5 text-sm font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
                >
                  Tie
                </button>
                <button
                  onClick={() => vote("B")}
                  disabled={saving}
                  className="rounded-md bg-purple-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-purple-500 disabled:opacity-50"
                >
                  B is better
                </button>
                <button
                  onClick={nextPair}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 px-4 py-2.5 text-sm text-zinc-400 hover:bg-zinc-800 disabled:opacity-50"
                  title="Skip this pair without voting"
                >
                  <SkipForward className="h-4 w-4" /> Skip
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  onClick={nextPair}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500"
                >
                  <SkipForward className="h-4 w-4" /> Next pair
                </button>
                <button
                  onClick={undoLast}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4" /> Undo vote
                </button>
              </div>
            )}
          </div>

          {/* Standings */}
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 h-fit">
            <h2 className="text-sm font-semibold mb-3 flex items-center gap-1.5">
              <Trophy className="h-4 w-4 text-amber-400" /> Elo standings
              <span className="ml-auto text-xs font-normal text-zinc-500">
                {votes.length} vote{votes.length === 1 ? "" : "s"}
              </span>
            </h2>
            {standings.length === 0 ? (
              <p className="text-xs text-zinc-600">No votes yet — standings appear here.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase text-zinc-500">
                    <th className="pb-2 pr-2 font-medium">#</th>
                    <th className="pb-2 pr-2 font-medium">Model</th>
                    <th className="pb-2 pr-2 font-medium text-right">Elo</th>
                    <th className="pb-2 font-medium text-right">W-L-T</th>
                  </tr>
                </thead>
                <tbody>
                  {standings.map((s, i) => (
                    <tr key={s.model} className="border-t border-zinc-800/60">
                      <td className="py-1.5 pr-2 text-zinc-500">{i + 1}</td>
                      <td className="py-1.5 pr-2">
                        <ModelBadge model={s.model} />
                      </td>
                      <td className="py-1.5 pr-2 text-right font-mono text-zinc-200">
                        {Math.round(s.rating)}
                      </td>
                      <td className="py-1.5 text-right font-mono text-xs text-zinc-500">
                        {s.wins}-{s.losses}-{s.ties}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function gamesPerModel(votes: H2HVote[]): Map<string, number> {
  const games = new Map<string, number>();
  for (const v of votes) {
    games.set(v.modelA, (games.get(v.modelA) ?? 0) + 1);
    games.set(v.modelB, (games.get(v.modelB) ?? 0) + 1);
  }
  return games;
}

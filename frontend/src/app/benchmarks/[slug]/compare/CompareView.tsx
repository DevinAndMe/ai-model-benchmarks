"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { ModelBadge } from "@/components/ModelBadge";
import { ScoreBadge } from "@/components/ScoreBadge";
import { ArtifactViewer } from "@/components/ArtifactViewer";
import { Zoomable } from "@/components/Zoomable";
import type { ArtifactDetail } from "@/lib/types";

type CompareRun = {
  id: string;
  model: string;
  challengeId: string;
  challenge: { title: string; slug: string } | null;
  finalScore: number | null;
  scoreLabel: string | null;
  durationMs: number | null;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  challengeVersion: { majorVersion: number; minorVersion: number } | null;
};

type AnswerArtifact = {
  id: string;
  type: string;
  label: string | null;
  url: string | null;
  content: string | null;
  mimeType: string | null;
  metadata: string | null;
};

/** GET /api/runs/:id/answer */
type RunAnswer = {
  turns: Array<{
    id: string;
    turnNumber: number;
    userMessage: string;
    response: string;
    durationMs: number | null;
    artifacts: AnswerArtifact[];
  }>;
  artifacts: AnswerArtifact[];
};

// One fetch per run per visit, shared by every view that shows it.
const answerCache = new Map<string, Promise<RunAnswer>>();
function fetchAnswer(id: string): Promise<RunAnswer> {
  let p = answerCache.get(id);
  if (!p) {
    p = fetch(`/api/runs/${id}/answer`).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<RunAnswer>;
    });
    p.catch(() => answerCache.delete(id));
    answerCache.set(id, p);
  }
  return p;
}

/**
 * A run's answer, fetched once its card is near the viewport (or at once when
 * `eager`). The page ships summaries only; see compare/page.tsx.
 */
function LazyRunBody({
  runId,
  eager = false,
  children,
}: {
  runId: string;
  eager?: boolean;
  children: (answer: RunAnswer) => React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [answer, setAnswer] = useState<RunAnswer | null>(null);
  const [failed, setFailed] = useState(false);
  const [wanted, setWanted] = useState(eager);

  useEffect(() => {
    if (wanted || !ref.current) return;
    const el = ref.current;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setWanted(true);
          io.disconnect();
        }
      },
      { rootMargin: "600px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [wanted]);

  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    fetchAnswer(runId)
      .then((a) => !cancelled && setAnswer(a))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [wanted, runId]);

  return (
    <div ref={ref} className="flex-1 flex flex-col">
      {answer ? (
        children(answer)
      ) : failed ? (
        <p className="p-3 text-sm text-red-400">Could not load this answer.</p>
      ) : (
        <p className="flex items-center gap-2 p-3 text-xs text-zinc-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading the answer…
        </p>
      )}
    </div>
  );
}

type Challenge = {
  id: string;
  title: string;
  slug: string;
  type: string;
  chainMode: string;
};

type ViewMode = "side-by-side" | "overlay" | "table";

function versionLabel(run: CompareRun): string {
  return run.challengeVersion
    ? `v${run.challengeVersion.majorVersion}.${run.challengeVersion.minorVersion}`
    : "v?";
}

export function CompareView({
  challenges,
  initialRuns,
  initialChallenge,
  benchmarkSlug,
}: {
  challenges: Challenge[];
  initialRuns: CompareRun[];
  initialChallenge: string | null;
  benchmarkSlug: string;
}) {
  const router = useRouter();
  const [selectedChallenge, setSelectedChallenge] = useState(initialChallenge ?? "");
  const [runs] = useState(initialRuns);
  const [viewMode, setViewMode] = useState<ViewMode>("side-by-side");
  const [selectedRuns, setSelectedRuns] = useState<Set<string>>(
    new Set(initialRuns.map((r) => r.id))
  );

  function handleChallengeChange(slug: string) {
    setSelectedChallenge(slug);
    router.push(`/benchmarks/${benchmarkSlug}/compare?challenge=${slug}`);
  }

  function toggleRun(id: string) {
    setSelectedRuns((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const visibleRuns = runs.filter((r) => selectedRuns.has(r.id));
  const currentChainMode =
    challenges.find((c) => c.slug === selectedChallenge)?.chainMode ?? "single";

  // Comparing scores across different prompt versions — or different challenges
  // entirely (only reachable via a ?runs= URL) — isn't apples-to-apples. Warn
  // when the visible selection spans more than one of either.
  const versionKeys = Array.from(new Set(visibleRuns.map(versionLabel))).sort();
  const challengeKeys = new Set(visibleRuns.map((r) => r.challengeId));
  const challengeTitles = Array.from(
    new Set(visibleRuns.map((r) => r.challenge?.title ?? "Unknown challenge"))
  ).sort();
  const mixedVersions = versionKeys.length > 1;
  const mixedChallenges = challengeKeys.size > 1;

  return (
    <div>
      {/* Controls */}
      <div className="flex flex-wrap items-center gap-4 mb-6">
        <div>
          <label className="block text-xs text-zinc-500 mb-1">Challenge</label>
          <select
            value={selectedChallenge}
            onChange={(e) => handleChallengeChange(e.target.value)}
            className="rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none min-w-[200px]"
          >
            <option value="">Select a challenge...</option>
            {challenges.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.title} ({c.type})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs text-zinc-500 mb-1">View</label>
          <div className="flex rounded-md border border-zinc-700 overflow-hidden">
            {(["side-by-side", "overlay", "table"] as ViewMode[]).map((mode) => (
              <button
                key={mode}
                onClick={() => setViewMode(mode)}
                className={`px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                  viewMode === mode
                    ? "bg-zinc-700 text-white"
                    : "bg-zinc-800 text-zinc-400 hover:bg-zinc-750"
                }`}
              >
                {mode.replace("-", " ")}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Run selector chips */}
      {runs.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-6">
          {runs.map((run) => (
            <button
              key={run.id}
              onClick={() => toggleRun(run.id)}
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm transition-colors ${
                selectedRuns.has(run.id)
                  ? "border-blue-500/50 bg-blue-500/10 text-blue-300"
                  : "border-zinc-700 bg-zinc-800/50 text-zinc-500"
              }`}
            >
              <ModelBadge model={run.model} />
              {run.finalScore !== null && (
                <span className="text-xs">{Math.round(run.finalScore)}pts</span>
              )}
              <span className="text-[10px] font-mono text-zinc-500">
                {versionLabel(run)}
              </span>
            </button>
          ))}
        </div>
      )}

      {(mixedVersions || mixedChallenges) && (
        <div className="mb-6 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
          <div className="text-sm font-semibold text-amber-300 mb-0.5">
            {mixedChallenges
              ? "Comparing runs from different challenges"
              : "Comparing across prompt versions"}
          </div>
          <div className="text-xs text-amber-200/80">
            {mixedChallenges
              ? `The selected runs come from more than one challenge (${challengeTitles.join(", ")}), so their prompts differ — scores are not directly comparable. Deselect runs to compare like with like.`
              : `The selected runs span multiple prompt versions (${versionKeys.join(", ")}). Scores from different versions may not be directly comparable.`}
          </div>
        </div>
      )}

      {!selectedChallenge && (
        <div className="rounded-lg border border-dashed border-zinc-700 p-12 text-center text-zinc-500">
          Select a challenge to compare model results
        </div>
      )}

      {selectedChallenge && runs.length === 0 && (
        <div className="rounded-lg border border-dashed border-zinc-700 p-12 text-center text-zinc-500">
          No completed runs for this challenge yet
        </div>
      )}

      {visibleRuns.length > 0 && viewMode === "side-by-side" && (
        <SideBySideView runs={visibleRuns} chainMode={currentChainMode} />
      )}
      {visibleRuns.length > 0 && viewMode === "overlay" && (
        <OverlayView runs={visibleRuns} chainMode={currentChainMode} />
      )}
      {visibleRuns.length > 0 && viewMode === "table" && (
        <TableView runs={visibleRuns} />
      )}
    </div>
  );
}

function SideBySideView({ runs, chainMode }: { runs: CompareRun[]; chainMode: string }) {
  return (
    <div
      className="grid gap-4"
      style={{ gridTemplateColumns: `repeat(${Math.min(runs.length, 4)}, 1fr)` }}
    >
      {runs.map((run) => (
        <Zoomable key={run.id} label={run.model} className="min-w-0 h-full">
        <div
          className="rounded-lg border border-zinc-800 bg-zinc-900/50 overflow-hidden flex flex-col h-full"
        >
          <div className="border-b border-zinc-800 p-3 bg-zinc-900">
            <div className="flex items-center justify-between mb-1">
              <ModelBadge model={run.model} />
              <ScoreBadge score={run.finalScore} label={run.scoreLabel} size="sm" />
            </div>
            <div className="flex items-center gap-3 text-xs text-zinc-500">
              {run.durationMs && <span>{(run.durationMs / 1000).toFixed(1)}s</span>}
              <span>
                {(run.totalInputTokens + run.totalOutputTokens).toLocaleString()} tokens
              </span>
              <span>{run.challengeVersion ? `v${run.challengeVersion.majorVersion}.${run.challengeVersion.minorVersion}` : "v?"}</span>
            </div>
          </div>

          <LazyRunBody runId={run.id}>
            {(answer) => (
              <>
                {answer.artifacts.length > 0 && (
                  <div className="p-3 border-b border-zinc-800">
                    {answer.artifacts.map((a) => (
                      <ArtifactViewer key={a.id} artifact={a as ArtifactDetail} />
                    ))}
                  </div>
                )}

                {answer.turns.map((turn) =>
                  turn.artifacts.length > 0 ? (
                    <div key={turn.id} className="p-3 border-b border-zinc-800">
                      <span className="text-xs text-zinc-500 mb-1 block">
                        Turn #{turn.turnNumber}
                      </span>
                      {turn.artifacts.map((a) => (
                        <ArtifactViewer key={a.id} artifact={a as ArtifactDetail} />
                      ))}
                    </div>
                  ) : null
                )}

                {answer.turns.length > 0 && (
                  <div className="p-3 flex-1">
                    <TranscriptBlock turns={answer.turns} chainMode={chainMode} />
                  </div>
                )}
              </>
            )}
          </LazyRunBody>
        </div>
        </Zoomable>
      ))}
    </div>
  );
}

function TranscriptBlock({
  turns,
  chainMode,
}: {
  turns: RunAnswer["turns"];
  chainMode: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const multiTurn = turns.length > 1;
  const lastTurn = turns[turns.length - 1];
  const isSampler = chainMode === "sampler";
  const unit = isSampler ? "sample" : "turn";

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs text-zinc-500 uppercase">
          {multiTurn && !expanded
            ? isSampler
              ? `Latest sample (#${lastTurn.turnNumber})`
              : `Final response (turn ${lastTurn.turnNumber})`
            : "Response"}
        </span>
        {multiTurn && (
          <button
            type="button"
            onClick={() => setExpanded((x) => !x)}
            className="text-xs text-blue-400 hover:text-blue-300"
          >
            {expanded
              ? "Collapse"
              : `Show ${isSampler ? "all" : "full transcript"} (${turns.length} ${unit}s)`}
          </button>
        )}
      </div>
      {!expanded ? (
        <div className="text-sm text-zinc-300 whitespace-pre-wrap max-h-96 overflow-y-auto">
          {lastTurn.response}
        </div>
      ) : (
        <div className="space-y-2 max-h-[32rem] overflow-y-auto">
          {turns.map((turn) => (
            <div key={turn.id} className="space-y-1">
              <div className="text-[10px] uppercase text-zinc-500">
                {isSampler ? "Sample" : "Turn"} {turn.turnNumber}
              </div>
              <div className="rounded bg-blue-500/10 border border-blue-500/20 px-2 py-1.5 text-xs text-zinc-100 whitespace-pre-wrap">
                <span className="text-[10px] uppercase text-zinc-500 block mb-0.5">user</span>
                {turn.userMessage}
              </div>
              <div className="rounded bg-zinc-800/70 border border-zinc-700 px-2 py-1.5 text-xs text-zinc-200 whitespace-pre-wrap">
                <span className="text-[10px] uppercase text-zinc-500 block mb-0.5">assistant</span>
                {turn.response}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function OverlayView({ runs, chainMode }: { runs: CompareRun[]; chainMode: string }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const run = runs[activeIndex];

  return (
    <div>
      <div className="flex gap-2 mb-4">
        {runs.map((r, i) => (
          <button
            key={r.id}
            onClick={() => setActiveIndex(i)}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              i === activeIndex
                ? "bg-zinc-700 text-white"
                : "bg-zinc-800 text-zinc-400 hover:bg-zinc-750"
            }`}
          >
            <ModelBadge model={r.model} />
            <ScoreBadge score={r.finalScore} size="sm" />
          </button>
        ))}
      </div>

      {run && (
        <Zoomable label={run.model}>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
          <div className="flex items-center gap-3 mb-4">
            <ModelBadge model={run.model} />
            <ScoreBadge score={run.finalScore} label={run.scoreLabel} />
            <span className="text-sm text-zinc-500">
              {run.durationMs ? `${(run.durationMs / 1000).toFixed(1)}s` : ""} |{" "}
              {(run.totalInputTokens + run.totalOutputTokens).toLocaleString()} tokens
            </span>
          </div>

          <LazyRunBody key={run.id} runId={run.id} eager>
            {(answer) => (
              <>
                {[...answer.artifacts, ...answer.turns.flatMap((t) => t.artifacts)].map((a) => (
                  <div key={a.id} className="mb-4">
                    <ArtifactViewer artifact={a as ArtifactDetail} />
                  </div>
                ))}

                {answer.turns.length > 0 && (
                  <TranscriptBlock turns={answer.turns} chainMode={chainMode} />
                )}
              </>
            )}
          </LazyRunBody>
        </div>
        </Zoomable>
      )}
    </div>
  );
}

function TableView({ runs }: { runs: CompareRun[] }) {
  return (
    <Zoomable label="Comparison table">
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-zinc-800 text-left text-zinc-400">
            <th className="pb-3 pr-4 font-medium">Model</th>
            <th className="pb-3 pr-4 font-medium">Score</th>
            <th className="pb-3 pr-4 font-medium">Duration</th>
            <th className="pb-3 pr-4 font-medium">Input Tokens</th>
            <th className="pb-3 pr-4 font-medium">Output Tokens</th>
            <th className="pb-3 pr-4 font-medium">Total Tokens</th>
            <th className="pb-3 pr-4 font-medium">Cost</th>
            <th className="pb-3 font-medium">Version</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr key={run.id} className="border-b border-zinc-800/50">
              <td className="py-3 pr-4">
                <ModelBadge model={run.model} />
              </td>
              <td className="py-3 pr-4">
                <ScoreBadge score={run.finalScore} label={run.scoreLabel} size="sm" />
              </td>
              <td className="py-3 pr-4 text-zinc-400">
                {run.durationMs ? `${(run.durationMs / 1000).toFixed(1)}s` : "\u2014"}
              </td>
              <td className="py-3 pr-4 text-zinc-400">
                {run.totalInputTokens.toLocaleString()}
              </td>
              <td className="py-3 pr-4 text-zinc-400">
                {run.totalOutputTokens.toLocaleString()}
              </td>
              <td className="py-3 pr-4 text-zinc-400">
                {(run.totalInputTokens + run.totalOutputTokens).toLocaleString()}
              </td>
              <td className="py-3 pr-4 text-zinc-400">
                ${run.totalCostUsd.toFixed(4)}
              </td>
              <td className="py-3 text-zinc-400">
                {run.challengeVersion
                  ? `v${run.challengeVersion.majorVersion}.${run.challengeVersion.minorVersion}`
                  : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </Zoomable>
  );
}

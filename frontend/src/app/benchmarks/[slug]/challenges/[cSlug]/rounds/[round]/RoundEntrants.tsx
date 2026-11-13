"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, ExternalLink, Loader2 } from "lucide-react";
import { ModelBadge } from "@/components/ModelBadge";
import { ScoreBadge } from "@/components/ScoreBadge";
import { TurnsSection } from "@/app/benchmarks/[slug]/runs/[id]/TurnsSection";

export type RoundEntrant = {
  id: string;
  model: string;
  finalScore: number | null;
  scoreLabel: string | null;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  durationMs: number | null;
  finishReason: string | null;
  reasoningEffort: string | null;
  turns: number;
  /** Up to four generated images, straight from S3. */
  images: string[];
};

type Answer = {
  turns: Array<{
    id: string;
    turnNumber: number;
    userMessage: string;
    response: string;
    inputTokens: number;
    outputTokens: number;
    durationMs: number | null;
    rawScore: number | null;
    artifacts: Array<{
      id: string;
      type: string;
      label: string | null;
      url: string | null;
      content: string | null;
      mimeType: string | null;
      metadata: string | null;
    }>;
  }>;
};

// Each entrant is a summary row; its answer is fetched the first time the row
// is opened and kept for the rest of the visit.
export function RoundEntrants({
  entrants,
  highlightModels = [],
  benchmarkSlug,
  chainMode,
}: {
  entrants: RoundEntrant[];
  /** Models of the video the visitor came from; their rows are ringed. */
  highlightModels?: string[];
  benchmarkSlug: string;
  chainMode: "single" | "chat" | "sampler";
}) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [answers, setAnswers] = useState<Map<string, Answer | "error">>(new Map());

  async function load(id: string) {
    if (answers.has(id)) return;
    try {
      const res = await fetch(`/api/runs/${id}/answer`);
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as Answer;
      setAnswers((prev) => new Map(prev).set(id, data));
    } catch {
      setAnswers((prev) => new Map(prev).set(id, "error"));
    }
  }

  function toggle(id: string) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else {
        next.add(id);
        void load(id);
      }
      return next;
    });
  }

  const anyScored = entrants.some((e) => e.finalScore !== null);

  return (
    <section>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">Answers</h2>
        <p className="text-xs text-zinc-500">
          {anyScored ? "Sorted by score, then cost." : "Sorted by cost."} Open a row to load its answer.
        </p>
      </div>
      <ul className="divide-y divide-zinc-800 rounded-lg border border-zinc-800 bg-zinc-900/40">
        {entrants.map((e) => {
          const isOpen = open.has(e.id);
          const answer = answers.get(e.id);
          return (
            <li key={e.id}>
              <button
                onClick={() => toggle(e.id)}
                aria-expanded={isOpen}
                className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-zinc-800/40"
              >
                {isOpen ? (
                  <ChevronDown className="h-4 w-4 shrink-0 text-zinc-500" />
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-zinc-500" />
                )}
                <ModelBadge model={e.model} highlighted={highlightModels.includes(e.model.replace(/:free$/, ""))} />
                {e.finalScore !== null && <ScoreBadge score={e.finalScore} label={e.scoreLabel} size="sm" />}
                {e.reasoningEffort && (
                  <span className="font-mono text-[11px] text-violet-300/80">effort {e.reasoningEffort}</span>
                )}
                <span className="ml-auto flex flex-wrap items-center gap-x-3 text-[11px] text-zinc-500 tabular-nums">
                  <span title="Billed on the day it ran">${e.costUsd.toFixed(4)}</span>
                  <span>{e.outputTokens.toLocaleString("en-US")} out</span>
                  {e.durationMs !== null && <span>{(e.durationMs / 1000).toFixed(1)}s</span>}
                  {e.finishReason && e.finishReason !== "stop" && (
                    <span className="text-amber-400/80" title="finish_reason">
                      {e.finishReason}
                    </span>
                  )}
                  {e.turns > 1 && <span>{e.turns} turns</span>}
                </span>
              </button>

              {e.images.length > 0 && !isOpen && (
                <div className="flex gap-2 px-11 pb-3">
                  {e.images.map((src) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={src}
                      src={src}
                      alt={`${e.model} output`}
                      loading="lazy"
                      className="h-24 w-24 rounded border border-zinc-800 object-cover"
                    />
                  ))}
                </div>
              )}

              {isOpen && (
                <div className="border-t border-zinc-800/60 px-4 py-4">
                  {answer === undefined && (
                    <p className="flex items-center gap-2 text-sm text-zinc-500">
                      <Loader2 className="h-4 w-4 animate-spin" /> Loading the answer…
                    </p>
                  )}
                  {answer === "error" && (
                    <p className="text-sm text-red-400">Could not load this answer.</p>
                  )}
                  {answer && answer !== "error" && (
                    <TurnsSection turns={answer.turns} chainMode={chainMode} />
                  )}
                  <Link
                    href={`/benchmarks/${benchmarkSlug}/runs/${e.id}`}
                    className="mt-3 inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300"
                  >
                    Full run page <ExternalLink className="h-3 w-3" />
                  </Link>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

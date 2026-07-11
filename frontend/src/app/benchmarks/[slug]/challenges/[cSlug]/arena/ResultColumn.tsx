"use client";

import Link from "next/link";
import {
  Loader2,
  ExternalLink,
  AlertTriangle,
  CheckCircle2,
  Maximize2,
  Zap,
  HelpCircle,
} from "lucide-react";
import { ModelBadge } from "@/components/ModelBadge";
import { Markdown } from "@/components/Markdown";
import { TokenPill, BlindBadge } from "./ArenaBits";
import type { RunResult } from "./arenaShared";

// One model's live column in the fan-out grid.
//
// - `displayName` set → blind mode: neutral identity pill; everything that
//   could identify the model (provider, resolved id, cost, links) is hidden
//   until the parent reveals.
// - `telemetry` → live elapsed timer while running, tokens/sec when done, and
//   the ⚡ fastest badge (speed-only framing — deliberately NOT a crown/trophy,
//   which would read as "best answer").
// - `covered` → reveal-paced replay: the whole column is a "?" placeholder
//   until clicked.
export function ResultColumn({
  model,
  result,
  runHref,
  onExpand,
  onImageClick,
  displayName = null,
  telemetry = false,
  nowTick = 0,
  isFastest = false,
  covered = false,
  onReveal,
}: {
  model: string;
  result: RunResult;
  runHref?: string;
  onExpand: () => void;
  onImageClick?: (url: string) => void;
  displayName?: string | null;
  telemetry?: boolean;
  nowTick?: number;
  isFastest?: boolean;
  covered?: boolean;
  onReveal?: () => void;
}) {
  const blind = displayName !== null;

  if (covered) {
    return (
      <button
        onClick={onReveal}
        className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-zinc-600 bg-zinc-900/70 text-zinc-500 hover:border-blue-500/50 hover:text-zinc-300 transition-colors"
        title="Click to reveal this answer"
      >
        <HelpCircle className="h-10 w-10" />
        <span className="text-sm font-medium">Click to reveal</span>
      </button>
    );
  }

  const canExpand = result.status === "done";
  const elapsedSec =
    result.status === "running" && result.startedAt && nowTick > result.startedAt
      ? (nowTick - result.startedAt) / 1000
      : null;
  const tokensPerSec =
    result.status === "done" && result.usage && result.durationMs && result.durationMs > 0
      ? result.usage.outputTokens / (result.durationMs / 1000)
      : null;

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 overflow-hidden flex flex-col">
      <div className="border-b border-zinc-800 bg-zinc-900 p-3">
        <div className="flex items-center justify-between gap-2 mb-1">
          {blind ? <BlindBadge label={displayName} /> : <ModelBadge model={model} />}
          <div className="flex items-center gap-1.5">
            {telemetry && isFastest && result.status === "done" && (
              <span
                className="inline-flex items-center gap-0.5 rounded border border-sky-500/40 bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300"
                title="Quickest answer in this batch — speed only, says nothing about quality"
              >
                <Zap className="h-3 w-3" /> fastest
              </span>
            )}
            {result.status === "running" && (
              <Loader2 className="h-4 w-4 animate-spin text-zinc-500" />
            )}
            {result.status === "done" && <CheckCircle2 className="h-4 w-4 text-emerald-500" />}
            {result.status === "error" && <AlertTriangle className="h-4 w-4 text-red-500" />}
            {canExpand && (
              <button
                onClick={onExpand}
                title="View large"
                className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        {result.status === "done" && (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-zinc-500">
              {result.durationMs != null && <span>{(result.durationMs / 1000).toFixed(1)}s</span>}
              {telemetry && tokensPerSec !== null && (
                <span className="text-sky-400/90">{tokensPerSec.toFixed(1)} tok/s</span>
              )}
              {!blind && typeof result.costUsd === "number" && (
                <span className="text-emerald-400/90">${result.costUsd.toFixed(4)}</span>
              )}
              {!blind && result.provider && <span>via {result.provider}</span>}
              {result.finishReason === "length" && (
                <span className="text-amber-400">⚠ truncated</span>
              )}
              {!blind && runHref && (
                <Link
                  href={runHref}
                  title="This result is already persisted — opens the run detail page"
                  className="text-emerald-500/90 hover:text-emerald-400"
                >
                  saved ✓
                </Link>
              )}
              {!blind && result.openrouterId && (
                <a
                  href="https://openrouter.ai/activity"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 text-blue-400 hover:text-blue-300"
                  title={`generation ${result.openrouterId}`}
                >
                  verify <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            {result.usage && (
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                <TokenPill label="in" value={result.usage.inputTokens} />
                <TokenPill label="out" value={result.usage.outputTokens} />
                {result.usage.reasoningTokens > 0 && (
                  <TokenPill label="reasoning" value={result.usage.reasoningTokens} accent="violet" />
                )}
                {result.usage.cachedInputTokens > 0 && (
                  <TokenPill label="cached" value={result.usage.cachedInputTokens} accent="sky" />
                )}
                <TokenPill label="total" value={result.usage.totalTokens} accent="zinc" />
              </div>
            )}
          </>
        )}
        {!blind && result.resolved && result.resolved !== model && (
          <div className="text-[10px] text-zinc-600 font-mono mt-0.5">→ {result.resolved}</div>
        )}
      </div>

      <div className="p-3 flex-1 min-h-[120px]">
        {result.status === "running" && !result.text && (
          <div className="flex h-full flex-col items-center justify-center gap-1 text-xs text-zinc-600">
            <span>thinking…</span>
            {telemetry && elapsedSec !== null && (
              <span className="font-mono text-zinc-500">{elapsedSec.toFixed(1)}s</span>
            )}
          </div>
        )}
        {result.status === "running" && result.text && (
          <div className="text-sm text-zinc-200 max-h-[32rem] overflow-y-auto">
            {telemetry && elapsedSec !== null && (
              <div className="mb-1 font-mono text-[10px] text-zinc-500">
                streaming… {elapsedSec.toFixed(1)}s
              </div>
            )}
            <Markdown>{result.text}</Markdown>
            <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-zinc-400 align-text-bottom" />
          </div>
        )}
        {result.status === "error" && (
          <div className="space-y-1.5">
            <div className="text-xs text-red-300 whitespace-pre-wrap">{result.error}</div>
            {result.errorDetail && result.errorDetail !== result.error && (
              <div className="rounded bg-zinc-950/60 border border-zinc-800 p-1.5 font-mono text-[10px] text-zinc-500 whitespace-pre-wrap">
                {result.errorDetail}
              </div>
            )}
          </div>
        )}
        {result.status === "done" && (
          <div className="max-h-[32rem] overflow-y-auto">
            {result.images && result.images.length > 0 && (
              <div className={`grid gap-2 mb-2 ${result.images.length > 1 ? "grid-cols-2" : ""}`}>
                {result.images.map((url) => (
                  <button
                    key={url}
                    type="button"
                    onClick={() => onImageClick?.(url)}
                    className="block w-full cursor-zoom-in"
                    title="Click to enlarge"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={url}
                      alt={`${blind ? displayName : model} output`}
                      className="w-full rounded-md border border-zinc-800 transition hover:border-zinc-600"
                    />
                  </button>
                ))}
              </div>
            )}
            {result.audio && result.audio.length > 0 && (
              <div className="space-y-2 mb-2">
                {result.audio.map((url) => (
                  <audio key={url} src={url} controls className="w-full" />
                ))}
              </div>
            )}
            {result.text && (
              <button
                onClick={onExpand}
                title="Click to view large"
                className="block w-full cursor-zoom-in text-left text-sm text-zinc-200"
              >
                <Markdown>{result.text}</Markdown>
              </button>
            )}
            {!result.text && (!result.images || result.images.length === 0) &&
              (!result.audio || result.audio.length === 0) && (
                <span className="text-xs text-zinc-600">(no output returned)</span>
              )}
          </div>
        )}
      </div>
    </div>
  );
}

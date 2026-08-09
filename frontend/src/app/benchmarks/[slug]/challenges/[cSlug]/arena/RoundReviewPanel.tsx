"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Sparkles, Loader2, AlertTriangle, Quote, Trophy, Lock, Eye, EyeOff } from "lucide-react";
import { unblindProse } from "@/lib/roundReview";

// The Round Review panel — the Arena's own meta-evaluation surface.
// Design: 20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md
//
// Two rules this component enforces on screen, both from that doc:
//
//   • The ranking is hidden until every finished column carries a score. The
//     pointers are navigation and land immediately; the ranking is a prediction
//     to be revealed *after* you've committed, so reading it can't anchor you.
//     This is the same reasoning that removed retryPenaltyPct — see
//     ABOUT_SCORING_AND_COMPARING_MODELS.md.
//   • A quote the server couldn't find in the response it was attributed to is
//     shown as a *finding*, not hidden. A judge that fabricates is news.

type Highlight = { entrant: string; quote: string; why: string };
type Faceplant = { entrant: string; what: string; quote: string };
type RankEntry = { entrant: string; note: string };

type Sections = {
  howItWent?: string;
  blindSpot?: string;
  lookAtThis?: Highlight[];
  faceplants?: Faceplant[];
  ranking?: RankEntry[];
};

type QuoteCheck = { where: string; entrant: string; found: boolean; unknownEntrant: boolean };

export type SessionReview = {
  id: string;
  status: string;
  judgeModel: string;
  errorMessage: string | null;
  evidenceMode: string;
  hookLine: string | null;
  sections: string | null;
  slides: string | null;
  blindMap: string | null;
  quoteChecks: string | null;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  rawResponse: string | null;
  createdAt: string;
};

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** Short display name for a model id — the vendor prefix is noise in a chip. */
function shortModel(id: string): string {
  const slash = id.indexOf("/");
  return slash === -1 ? id : id.slice(slash + 1);
}

export function RoundReviewPanel({
  challengeSlug,
  arenaSessionId,
  doneCount,
  allScored,
  running,
  autoReview: autoReviewInitial,
  judgeModelHint,
}: {
  challengeSlug: string;
  arenaSessionId: string | null;
  doneCount: number;
  /** Every finished column has a score — gates the ranking reveal. */
  allScored: boolean;
  /** A fan-out is in flight; nothing to review yet. */
  running: boolean;
  autoReview: boolean;
  /** Resolved judge for this challenge, for display only. */
  judgeModelHint: string;
}) {
  const [review, setReview] = useState<SessionReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoReview, setAutoReview] = useState(autoReviewInitial);
  const [revealed, setRevealed] = useState(false);

  // One auto-fire per fan-out. Keyed by session id so a retry that keeps the
  // same batch doesn't trigger a second paid call, but a fresh "Run on all"
  // does.
  const autoFiredFor = useRef<string | null>(null);

  const runReview = useCallback(async () => {
    if (!arenaSessionId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ arenaSessionId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.details ?? data.error ?? `HTTP ${res.status}`);
        setReview(data?.id ? data : null);
        return;
      }
      setReview(data);
      setRevealed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  }, [arenaSessionId]);

  // Load any existing review when the session changes (restored sessions).
  useEffect(() => {
    if (!arenaSessionId) {
      setReview(null);
      return;
    }
    let cancelled = false;
    fetch(`/api/reviews?arenaSessionId=${encodeURIComponent(arenaSessionId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled) setReview(data ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [arenaSessionId]);

  // Auto-fire once the board settles, if armed. Deliberately not tied to the
  // "Run on all" click: a round isn't reviewable until the last column lands,
  // and retries change what there is to review.
  useEffect(() => {
    if (!autoReview || running || busy) return;
    if (!arenaSessionId || doneCount < 2) return;
    if (autoFiredFor.current === arenaSessionId) return;
    autoFiredFor.current = arenaSessionId;
    void runReview();
  }, [autoReview, running, busy, arenaSessionId, doneCount, runReview]);

  async function toggleAuto(next: boolean) {
    setAutoReview(next);
    try {
      await fetch(`/api/challenges/${challengeSlug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoReview: next }),
      });
    } catch {
      setAutoReview(!next); // put the box back if it didn't stick
    }
  }

  const sections = safeParse<Sections>(review?.sections ?? null, {});
  const blindMap = safeParse<Record<string, string>>(review?.blindMap ?? null, {});
  const checks = safeParse<QuoteCheck[]>(review?.quoteChecks ?? null, []);
  const badQuotes = checks.filter((c) => !c.found);

  const nameFor = (entrant: string) =>
    blindMap[entrant] ? shortModel(blindMap[entrant]) : `Entrant ${entrant}`;
  // The judge writes blind, so its sentences say "Entrant B". Nobody watching
  // knows what B is — the columns are labelled with model names.
  const prose = (text: string) => unblindProse(text, blindMap, shortModel);

  const canReview = Boolean(arenaSessionId) && doneCount >= 2 && !running;

  return (
    <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold flex items-center gap-1.5">
          <Sparkles className="h-4 w-4 text-violet-400" /> Round review
        </h2>
        {review?.status === "completed" && (
          <span className="text-[11px] text-emerald-400/80">
            ${review.costUsd.toFixed(4)}
          </span>
        )}
      </div>

      <button
        onClick={runReview}
        disabled={!canReview || busy}
        title={
          canReview
            ? `Send this round to ${judgeModelHint}`
            : "Needs at least two finished columns"
        }
        className="w-full inline-flex items-center justify-center gap-2 rounded-md border border-violet-500/40 bg-violet-500/10 px-4 py-2 text-sm font-medium text-violet-200 hover:bg-violet-500/20 disabled:opacity-40 transition-colors"
      >
        {busy ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" /> The judge is reading…
          </>
        ) : (
          <>
            <Sparkles className="h-4 w-4" /> {review ? "Review again" : "Review this round"}
          </>
        )}
      </button>

      <label className="flex items-center gap-2 text-[11px] text-zinc-400 cursor-pointer">
        <input
          type="checkbox"
          checked={autoReview}
          onChange={(e) => toggleAuto(e.target.checked)}
          className="h-3.5 w-3.5 rounded border-zinc-600 bg-zinc-800"
        />
        Review automatically when a fan-out finishes
      </label>
      <p className="text-[11px] text-zinc-600 -mt-1">
        Judge: <span className="text-zinc-500">{shortModel(judgeModelHint)}</span>. Off by
        default — a judge reading every answer costs real tokens per round.
      </p>

      {error && (
        <p className="text-[11px] text-red-400 flex items-start gap-1.5">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" /> {error}
        </p>
      )}

      {review?.status === "failed" && !error && (
        <p className="text-[11px] text-amber-400/90">
          {review.errorMessage ?? "The review failed."}
        </p>
      )}

      {review?.status === "completed" && (
        <div className="space-y-3 pt-1">
          {review.hookLine && (
            <p className="text-sm font-semibold text-zinc-100 leading-snug">
              “{review.hookLine}”
            </p>
          )}

          {sections.howItWent && (
            <p className="text-xs text-zinc-300 leading-relaxed">{prose(sections.howItWent)}</p>
          )}

          {/* How much this ranking is worth. A judge that never saw the clip
              cannot tell a careful observer from a confident fabricator — which
              is precisely what a perception challenge measures — so it says so
              here rather than leaving the ranking to look authoritative. */}
          {review.evidenceMode === "input-withheld" && (
            <p className="flex items-start gap-1.5 rounded border border-amber-900/40 bg-amber-950/20 p-2 text-[11px] text-amber-300/90">
              <EyeOff className="h-3.5 w-3.5 shrink-0 mt-px" />
              <span>
                The judge never saw the input — {shortModel(review.judgeModel)} can&apos;t
                take it. It was told to rank only on what the text settles, and it cannot
                tell a real observation from an invented one. Pick a judge that accepts
                this input to fix that.
              </span>
            </p>
          )}
          {review.evidenceMode === "input-seen" && (
            <p className="flex items-start gap-1.5 text-[11px] text-emerald-400/80">
              <Eye className="h-3.5 w-3.5 shrink-0 mt-px" />
              The judge was shown the same input the models were, so it could check their
              claims against it.
            </p>
          )}

          {sections.blindSpot && (
            <p className="text-[11px] text-amber-400/80 leading-relaxed">
              Couldn&apos;t judge: {prose(sections.blindSpot)}
            </p>
          )}

          {/* Pointers — navigation, so they land immediately. */}
          {sections.lookAtThis && sections.lookAtThis.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                Look at this
              </h3>
              {sections.lookAtThis.map((h, i) => (
                <div key={i} className="rounded border border-zinc-800 bg-zinc-950/60 p-2">
                  <div className="text-[11px] font-medium text-blue-300">{nameFor(h.entrant)}</div>
                  <p className="mt-1 flex gap-1.5 text-xs text-zinc-300 italic">
                    <Quote className="h-3 w-3 shrink-0 mt-0.5 text-zinc-600" />
                    <span className="line-clamp-4">{h.quote}</span>
                  </p>
                  <p className="mt-1 text-[11px] text-zinc-500">{prose(h.why)}</p>
                </div>
              ))}
            </div>
          )}

          {sections.faceplants && sections.faceplants.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-red-400/80">
                Faceplants
              </h3>
              {sections.faceplants.map((f, i) => (
                <div key={i} className="rounded border border-red-900/40 bg-red-950/20 p-2">
                  <div className="text-[11px] font-medium text-red-300">{nameFor(f.entrant)}</div>
                  <p className="mt-0.5 text-xs text-zinc-300">{prose(f.what)}</p>
                  {f.quote && (
                    <p className="mt-1 text-[11px] text-zinc-500 italic line-clamp-3">
                      “{f.quote}”
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* The ranking. Gated: reading a prediction before you've committed to
              your own score is exactly the anchoring the design forbids. */}
          <div className="rounded border border-zinc-800 bg-zinc-950/60 p-2">
            <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
              <Trophy className="h-3.5 w-3.5" /> The judge&apos;s ranking
            </h3>
            {!allScored ? (
              <p className="mt-1.5 flex items-start gap-1.5 text-[11px] text-zinc-500">
                <Lock className="h-3.5 w-3.5 shrink-0 mt-px" />
                Score every finished column first — then this unlocks. Reading it
                now would anchor your own call.
              </p>
            ) : !revealed ? (
              <button
                onClick={() => setRevealed(true)}
                className="mt-1.5 w-full rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700"
              >
                Reveal — you&apos;ve scored, let&apos;s see if it agrees
              </button>
            ) : (
              <ol className="mt-1.5 space-y-1">
                {(sections.ranking ?? []).map((r, i) => (
                  <li key={i} className="flex gap-2 text-xs">
                    <span className="text-zinc-600 tabular-nums">{i + 1}.</span>
                    <span className="min-w-0">
                      <span className="font-medium text-zinc-200">{nameFor(r.entrant)}</span>
                      {r.note && <span className="text-zinc-500"> — {prose(r.note)}</span>}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>

          {/* A fabricating judge is a finding, and a funny one. Surfaced rather
              than quietly swallowed by the server-side quote check. */}
          {badQuotes.length > 0 && (
            <p className="text-[11px] text-amber-400/90 flex items-start gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
              {badQuotes.length} quote{badQuotes.length === 1 ? "" : "s"} couldn&apos;t be found
              in the answer {badQuotes.length === 1 ? "it was" : "they were"} attributed to, and
              {badQuotes.length === 1 ? " was" : " were"} dropped.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

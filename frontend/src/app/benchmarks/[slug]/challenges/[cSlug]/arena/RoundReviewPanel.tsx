"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Sparkles,
  Loader2,
  AlertTriangle,
  Quote,
  Trophy,
  Lock,
  Eye,
  EyeOff,
  X,
  Gavel,
  PencilLine,
  Presentation,
  FileText,
  Scissors,
  History,
  Hourglass,
  Filter,
  Zap,
  ExternalLink,
} from "lucide-react";
import { unblindProse, safeParseJson } from "@/lib/roundReview";
import {
  NONE_WARNING,
  REASONING_EFFORTS,
  formatReasoningEffort,
  isReasoningEffort,
  type ReasoningEffort,
} from "@/lib/reasoningEffort";

// The Round Review panel — the Arena's own meta-evaluation surface.
// Design: docs/design/20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md
//
// The surface is split in two, and the split is the point. The sidebar keeps
// only what you touch *before* a review exists — fire it, arm it, choose who
// judges. Everything the judge said lives in a full-screen modal, because this
// dashboard is read off a 1080p stream and an 11px paragraph in a 420px rail is
// not something a viewer can read. Nothing here is sized for the operator's
// monitor; it is sized for the television.
//
// Three rules this component enforces on screen, all from that doc:
//
//   • The ranking is hidden until every finished column carries a score. The
//     pointers are navigation and land immediately; the ranking is a prediction
//     to be revealed *after* you've committed, so reading it can't anchor you.
//     This is the same reasoning that removed retryPenaltyPct — see
//     docs/ABOUT_SCORING_AND_COMPARING_MODELS.md.
//   • A quote the server couldn't find in the response it was attributed to is
//     shown as a *finding*, not hidden. A judge that fabricates is news.
//   • The judge named on screen is the model that actually judged, read off the
//     review row — never the configured default. Those two were allowed to
//     disagree once (the panel said Opus while Gemini had done the work) and it
//     is the kind of caption that makes a whole channel look sloppy.

type Highlight = { entrant: string; quote: string; why: string };
type Faceplant = { entrant: string; what: string; quote: string };
type Defect = { entrant: string; what: string; quote: string };
type RankEntry = { entrant: string; note: string };

type Sections = {
  howItWent?: string;
  blindSpot?: string;
  lookAtThis?: Highlight[];
  faceplants?: Faceplant[];
  /** The full error tally, uncapped and one entry per entrant per defect. */
  defects?: Defect[];
  ranking?: RankEntry[];
};

type QuoteCheck = { where: string; entrant: string; found: boolean; unknownEntrant: boolean };

export type SessionReview = {
  id: string;
  status: string;
  judgeModel: string;
  /**
   * The effort the judge was actually sent, or null for "no reasoning field went
   * out — the provider's default applied". Recorded per review, not read back
   * off the challenge, because the config may have changed since and the
   * completion never echoes an effort back to check it against.
   */
  judgeReasoningEffort: string | null;
  errorMessage: string | null;
  evidenceMode: string;
  hookLine: string | null;
  sections: string | null;
  slides: string | null;
  blindMap: string | null;
  quoteChecks: string | null;
  /**
   * Set when the judge's reply was cut off and the app rebuilt it (see
   * salvageReviewPayload). A recovered review renders like any other, so this is
   * the only warning that the deck may be missing its ending — it must never be
   * hidden behind a click.
   */
  recoveryNote: string | null;
  /** The human's correction. The one field here no model writes. */
  operatorNote: string | null;
  /** Entrants pulled in from earlier fan-outs of this challenge (§12). */
  historyCount: number;
  /** The cutoff those were taken from, ISO. Null when there was none. */
  historySince: string | null;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  rawResponse: string | null;
  createdAt: string;
  /**
   * The OpenRouter batch this review's judge call went to, or null when it was
   * answered synchronously. Non-null with status "queued" means it is still out
   * there; non-null with "completed" means the deck was produced at half price.
   */
  batchId: string | null;
  /** One sentence on why it went to the endpoint it did. */
  transportNote: string | null;
  /**
   * Only on a GET of a still-queued review: how far along its batch is
   * ("in_progress · 0/1 done"). Not a column — it is read live from OpenRouter
   * and would be stale the moment it were stored.
   */
  queuedDetail?: string;
};

/** One row of the judge picker — all it needs is an id and something to read. */
export type JudgeOption = { id: string; name: string };

const RUN_NOW_KEY = "arena-review-run-now";

/** One earlier answer this challenge could bring into a review. */
type HistoryRun = {
  runId: string;
  model: string;
  arenaSessionId: string | null;
  createdAt: string;
};

/** One model the focused review could include. Mirrors FocusCandidate in lib/reviewFocus.ts. */
type FocusCandidateView = {
  model: string;
  outputPerM: number | null;
  releasedAt: string | null;
  inCurrentRound: boolean;
  excludedBecause: string | null;
};

type HistoryPreview = {
  maxEntrants: number;
  currentCount: number;
  available: HistoryRun[];
  focus?: {
    size: number;
    pinned: string | null;
    candidates: FocusCandidateView[];
    suggested: string[];
  };
};

/**
 * The windows offered for "how far back should this reach".
 *
 * Relative rather than a date picker, because the question the host is actually
 * asking is "is this recent enough to still be interesting" — and on a rewatch
 * in a year, "the last 90 days" is the sentence they meant, not "since 14
 * August". The absolute cutoff it resolves to is what gets stored on the review,
 * so the record is unambiguous even though the control is not.
 */
const HISTORY_WINDOWS: { days: number; label: string }[] = [
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 3 months" },
  { days: 180, label: "Last 6 months" },
  { days: 365, label: "Last year" },
  { days: 0, label: "No cutoff — everything" },
];

const DEFAULT_HISTORY_DAYS = 90;

/**
 * How often an open panel re-checks a review that is queued on the batch
 * endpoint.
 *
 * Thirty seconds against a 24-hour completion window — deliberately unhurried.
 * Each poll is a live call to OpenRouter for the batch's state, so a tight
 * interval buys nothing but traffic; the answer is not expected in this sitting,
 * and the panel says so.
 */
const QUEUED_POLL_MS = 30_000;

/** Short display name for a model id — the vendor prefix is noise in a chip. */
function shortModel(id: string): string {
  const slash = id.indexOf("/");
  return slash === -1 ? id : id.slice(slash + 1);
}

/** Vendor half of a model id, title-cased enough to say out loud. */
function vendorOf(id: string): string {
  const slash = id.indexOf("/");
  if (slash === -1) return "";
  const raw = id.slice(0, slash).replace(/^~/, "");
  const pretty: Record<string, string> = {
    "openai": "OpenAI",
    "anthropic": "Anthropic",
    "google": "Google",
    "meta": "Meta",
    "z-ai": "Z.ai",
    "bytedance-seed": "ByteDance",
    "x-ai": "xAI",
  };
  return pretty[raw] ?? raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** "Google gemini-3.6-flash" — the form a host reads off the screen. */
function fullName(id: string): string {
  const vendor = vendorOf(id);
  return vendor ? `${vendor} ${shortModel(id)}` : shortModel(id);
}

/**
 * The opening line of the modal: what this thing actually is.
 *
 * A viewer arriving mid-segment sees a ranking with no idea who produced it or
 * what they were given, which makes it look like the dashboard's own verdict.
 * It is not — it is one more model's opinion, and saying so in one sentence is
 * the difference between a second data point and an apparent authority.
 */
function introSentence(
  judge: string,
  entrantCount: number,
  evidenceMode: string,
  inputNoun: string,
  historyCount: number
): string {
  const who = fullName(judge);
  // A cross-round review has to say so in the same breath as the count, because
  // the count is the thing a viewer will otherwise reconcile against the columns
  // on screen and find doesn't match. The comparability rules are stated too:
  // "from earlier rounds" invites the obvious objection, and the answer to it
  // ("same prompt, same input, enforced") is short enough to give up front.
  const answers =
    historyCount > 0
      ? `all ${entrantCount} answers — ${entrantCount - historyCount} from the round just run and ${historyCount} from earlier rounds of the identical prompt and input`
      : `all ${entrantCount} answers`;

  if (evidenceMode === "input-seen") {
    return `In this round review, ${who} was shown the same ${inputNoun} the entrants were, plus the prompt they were given and ${answers}. It checked their claims against it and came up with its own ranking — with the model names hidden, so it only ever saw “Entrant A”, “Entrant B” and so on.`;
  }
  if (evidenceMode === "input-withheld") {
    return `In this round review, ${who} read the prompt the entrants were given and ${answers} — but it could not be shown the ${inputNoun} itself, because it does not accept that kind of file. It ranked them on what the words alone can settle, with the model names hidden.`;
  }
  return `In this round review, ${who} read the prompt the entrants were given and ${answers}, evaluated them and came up with its own ranking — with the model names hidden, so it only ever saw “Entrant A”, “Entrant B” and so on.`;
}

export function RoundReviewPanel({
  challengeSlug,
  challengeTitle,
  arenaSessionId,
  doneCount,
  allScored,
  running,
  autoReview: autoReviewInitial,
  judgeModel: judgeModelInitial,
  judgeEffort: judgeEffortInitial,
  judgeOptions,
  inputNoun,
}: {
  challengeSlug: string;
  challengeTitle: string;
  arenaSessionId: string | null;
  doneCount: number;
  /** Every finished column has a score — gates the ranking reveal. */
  allScored: boolean;
  /** A fan-out is in flight; nothing to review yet. */
  running: boolean;
  autoReview: boolean;
  /** Resolved judge for this challenge — who *will* judge if you fire now. */
  judgeModel: string;
  /**
   * Challenge.reviewReasoningEffort — how hard the judge is asked to think, or
   * null for the provider's own default (what every review before this used).
   * Separate from the entrants' effort on purpose: the judge is the instrument.
   */
  judgeEffort: string | null;
  /** Models that can both accept this challenge's input and write a review. */
  judgeOptions: JudgeOption[];
  /** What the entrants were shown ("clip", "frame", …), for the intro line. */
  inputNoun: string;
}) {
  const [review, setReview] = useState<SessionReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoReview, setAutoReview] = useState(autoReviewInitial);
  const [judgeModel, setJudgeModel] = useState(judgeModelInitial);
  const [judgeEffort, setJudgeEffort] = useState<ReasoningEffort | null>(
    isReasoningEffort(judgeEffortInitial) ? judgeEffortInitial : null
  );
  const [open, setOpen] = useState(false);

  // Cross-round review (§12). A UI preference rather than a property of the
  // challenge, so it lives in localStorage next to the rest of the Arena's
  // per-challenge setup and not in the database — unlike autoReview, which is
  // about what a round *costs* and therefore travels with the challenge.
  const [includeHistory, setIncludeHistory] = useState(false);
  const [historyDays, setHistoryDays] = useState(DEFAULT_HISTORY_DAYS);
  const [history, setHistory] = useState<HistoryPreview | null>(null);
  const historyKey = `arena-review-history:${challengeSlug}`;

  // Focused review: judge only the models picked here (lib/reviewFocus.ts).
  // Same storage reasoning as the history toggle above.
  // Sync on demand. Batch is the default for anything over the sync ceiling,
  // and a batched deck can take hours; a round being recorded can't wait.
  const [runNow, setRunNow] = useState(false);
  useEffect(() => {
    try {
      setRunNow(localStorage.getItem(RUN_NOW_KEY) === "1");
    } catch {}
  }, []);
  function toggleRunNow(next: boolean) {
    setRunNow(next);
    try {
      localStorage.setItem(RUN_NOW_KEY, next ? "1" : "0");
    } catch {}
  }
  const [focusOn, setFocusOn] = useState(false);
  const [focusModels, setFocusModels] = useState<string[]>([]);
  const focusKey = `arena-review-focus:${challengeSlug}`;

  useEffect(() => {
    try {
      const raw = localStorage.getItem(focusKey);
      if (!raw) return;
      const saved = JSON.parse(raw) as { on?: boolean; models?: string[] };
      if (typeof saved.on === "boolean") setFocusOn(saved.on);
      if (Array.isArray(saved.models)) {
        setFocusModels(saved.models.filter((m) => typeof m === "string"));
      }
    } catch {
      // A corrupt preference is not worth a broken panel.
    }
  }, [focusKey]);

  useEffect(() => {
    try {
      localStorage.setItem(focusKey, JSON.stringify({ on: focusOn, models: focusModels }));
    } catch {
      // Private mode / quota. The setting just won't persist.
    }
  }, [focusKey, focusOn, focusModels]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(historyKey);
      if (!raw) return;
      const saved = JSON.parse(raw) as { on?: boolean; days?: number };
      if (typeof saved.on === "boolean") setIncludeHistory(saved.on);
      if (typeof saved.days === "number") setHistoryDays(saved.days);
    } catch {
      // A corrupt preference is not worth a broken panel.
    }
  }, [historyKey]);

  useEffect(() => {
    try {
      localStorage.setItem(historyKey, JSON.stringify({ on: includeHistory, days: historyDays }));
    } catch {
      // Private mode / quota. The setting just won't persist.
    }
  }, [historyKey, includeHistory, historyDays]);

  // What this round could reach, with no date filter applied — the window is
  // applied below, client-side, so moving the dropdown updates the count with no
  // round trip. Re-fetched as columns land, because the current round's own
  // models are what get excluded from it.
  useEffect(() => {
    if (!arenaSessionId || doneCount === 0) {
      setHistory(null);
      return;
    }
    let cancelled = false;
    fetch(`/api/reviews/history?arenaSessionId=${encodeURIComponent(arenaSessionId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: HistoryPreview | null) => {
        if (!cancelled) setHistory(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [arenaSessionId, doneCount]);

  // Only models that can be judged in this round count toward the selection — a
  // saved pick may name a model this round never ran.
  const focusCandidates = useMemo(() => history?.focus?.candidates ?? [], [history]);
  const focusPicked = useMemo(
    () => focusModels.filter((m) => focusCandidates.some((c) => c.model === m)),
    [focusModels, focusCandidates]
  );
  const focusActive = focusOn && focusPicked.length > 0;

  function toggleFocus(next: boolean) {
    setFocusOn(next);
    if (next && focusPicked.length === 0 && history?.focus) setFocusModels(history.focus.suggested);
  }

  // How many earlier answers the current settings would actually bring in.
  // Mirrors selectEntrants() on the server: window first, then whatever room is
  // left under the cap — the current round is never trimmed to make space.
  const historyPlan = useMemo(() => {
    if (!history) return { available: 0, inWindow: 0, adding: 0, total: doneCount, room: 0 };
    const cutoff = historyDays > 0 ? Date.now() - historyDays * 24 * 60 * 60 * 1000 : null;
    const inWindow = cutoff
      ? history.available.filter((r) => new Date(r.createdAt).getTime() >= cutoff)
      : history.available;
    const room = Math.max(history.maxEntrants - history.currentCount, 0);
    const adding = includeHistory ? Math.min(inWindow.length, room) : 0;
    return {
      available: history.available.length,
      inWindow: inWindow.length,
      adding,
      total: history.currentCount + adding,
      room,
    };
  }, [history, historyDays, includeHistory, doneCount]);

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
        body: JSON.stringify({
          arenaSessionId,
          includeHistory,
          historyDays,
          ...(focusActive ? { focusModels: focusPicked } : {}),
          ...(runNow ? { transport: "sync" } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.details ?? data.error ?? `HTTP ${res.status}`);
        setReview(data?.id ? data : null);
        return;
      }
      setReview(data);
      // Land straight in the big view — the review is the thing you came for,
      // and on camera the extra click is dead air.
      if (data?.status === "completed") setOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  }, [arenaSessionId, includeHistory, historyDays, focusActive, focusPicked, runNow]);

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

  // A queued review is one waiting on the OpenRouter Batch API — half price, up
  // to 24 hours. Poll it, slowly.
  //
  // Slowly is the point: the completion window is a day, so a tight poll would
  // be thousands of pointless round trips to watch a number that changes once.
  // Every GET here asks OpenRouter for the batch's state, so the interval is a
  // real cost, not just a render. Nothing is lost if the tab is closed instead —
  // the answer keeps waiting, and `pnpm batch-poll` or simply reopening the
  // round collects it.
  useEffect(() => {
    if (review?.status !== "queued") return;
    const id = setInterval(() => {
      fetch(`/api/reviews?arenaSessionId=${encodeURIComponent(arenaSessionId ?? "")}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data: SessionReview | null) => {
          if (!data) return;
          setReview(data);
          // Land straight in the big view when it finally arrives, the same way
          // a synchronous review does.
          if (data.status === "completed") setOpen(true);
        })
        .catch(() => {});
    }, QUEUED_POLL_MS);
    return () => clearInterval(id);
  }, [review?.status, arenaSessionId]);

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

  async function patchChallenge(patch: Record<string, unknown>) {
    await fetch(`/api/challenges/${challengeSlug}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
  }

  async function toggleAuto(next: boolean) {
    setAutoReview(next);
    try {
      await patchChallenge({ autoReview: next });
    } catch {
      setAutoReview(!next); // put the box back if it didn't stick
    }
  }

  async function pickJudge(next: string) {
    const previous = judgeModel;
    setJudgeModel(next);
    try {
      await patchChallenge({ reviewModel: next });
    } catch {
      setJudgeModel(previous);
    }
  }

  // Persisted to the challenge like the judge above, rather than kept as a
  // per-firing override: how hard the judge thinks is a property of how this
  // challenge is measured, and a review re-fired next week should be read the
  // same way as the one on screen. The route still accepts a one-off override in
  // its body; nothing in this panel sends one.
  async function pickJudgeEffort(next: ReasoningEffort | null) {
    const previous = judgeEffort;
    setJudgeEffort(next);
    try {
      await patchChallenge({ reviewReasoningEffort: next });
    } catch {
      setJudgeEffort(previous);
    }
  }

  const canReview = Boolean(arenaSessionId) && doneCount >= 2 && !running;
  const completed = review?.status === "completed" ? review : null;

  // How many answers the review on file covered, and how many of the current
  // round's columns it missed.
  //
  // The blind map is the entrant list — one letter per answer the judge read —
  // so subtracting the historic ones leaves what it saw of *this* round. Any
  // column that finished later (a retry, or a model added to the round after the
  // fact) is one the deck does not know about, and presenting it as complete is
  // exactly the sort of quietly-wrong caption this panel is careful about.
  const reviewEntrantCount = completed
    ? Object.keys(safeParseJson<Record<string, string>>(completed.blindMap, {})).length
    : 0;
  const staleBy = completed ? Math.max(doneCount - (reviewEntrantCount - completed.historyCount), 0) : 0;

  // Can the model that will judge next actually take this challenge's input?
  // judgeOptions is already filtered to models that can, so absence is the
  // answer — and this is the exact trap the feature shipped with: the fallback
  // constant was a text-and-image judge on a video challenge, so every review
  // fired from this button would have come back blind without saying why.
  const judgeCanSeeInput =
    judgeOptions.length === 0 || judgeOptions.some((o) => o.id === judgeModel);

  // The judge that actually did the work vs. the one configured for the next
  // run. Usually identical; when they differ the modal names the real one and
  // this line explains the mismatch rather than letting the caption lie.
  const judgeChanged = completed != null && completed.judgeModel !== judgeModel;

  return (
    <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold flex items-center gap-1.5">
          <Sparkles className="h-4 w-4 text-violet-400" /> Round review
        </h2>
        {completed && (
          <span className="text-[11px] text-emerald-400/80">${completed.costUsd.toFixed(4)}</span>
        )}
      </div>

      {/* The headline control once a review exists. Big, obvious, and the only
          place the judge's actual words are shown — see the modal below. */}
      {completed && (
        <button
          onClick={() => setOpen(true)}
          className="w-full inline-flex items-center justify-center gap-2 rounded-md border border-violet-400/50 bg-violet-500/20 px-4 py-3 text-sm font-semibold text-violet-100 hover:bg-violet-500/30 transition-colors"
        >
          <Sparkles className="h-4 w-4" /> View AI round review
        </button>
      )}

      <button
        onClick={runReview}
        disabled={!canReview || busy || review?.status === "queued"}
        title={
          canReview
            ? `Send this round to ${judgeModel}`
            : "Needs at least two finished columns"
        }
        className={`w-full inline-flex items-center justify-center gap-2 rounded-md border px-4 py-2 text-sm font-medium transition-colors disabled:opacity-40 ${
          completed
            ? "border-zinc-700 bg-zinc-800/60 text-zinc-300 hover:bg-zinc-800"
            : "border-violet-500/40 bg-violet-500/10 text-violet-200 hover:bg-violet-500/20"
        }`}
      >
        {busy ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" /> The judge is reading…
          </>
        ) : review?.status === "queued" ? (
          <>
            <Hourglass className="h-4 w-4" /> Queued for the batch endpoint
          </>
        ) : (
          <>
            <Sparkles className="h-4 w-4" /> {completed ? "Review again" : "Review this round"}
          </>
        )}
      </button>

      {/* Judge selection. Writes Challenge.reviewModel, which is metadata and
          deliberately does not bump the challenge version — it isn't the
          opening prompt and it doesn't change what was asked (doc §3.1). */}
      <div className="space-y-1">
        <label className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
          <Gavel className="h-3.5 w-3.5" /> Judge
        </label>
        <select
          value={judgeModel}
          onChange={(e) => pickJudge(e.target.value)}
          className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-200"
        >
          {/* The configured judge always appears, even when it can't take this
              input — otherwise selecting it elsewhere would silently vanish
              here and the box would misreport who is about to judge. */}
          {!judgeOptions.some((o) => o.id === judgeModel) && (
            <option value={judgeModel}>{shortModel(judgeModel)} — cannot see the input</option>
          )}
          {judgeOptions.map((o) => (
            <option key={o.id} value={o.id}>
              {shortModel(o.id)}
            </option>
          ))}
        </select>
        {!judgeCanSeeInput && (
          <p className="flex items-start gap-1.5 text-[11px] text-amber-400/90">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
            This judge can&apos;t open the {inputNoun}. It would rank on descriptions
            alone — which rewards whichever entrant invented the most.
          </p>
        )}

        {/* The judge's own effort, independent of the entrants'. This one is
            worth raising more often than theirs: the entrants' rung is part of
            what is being measured, while the judge is the instrument — and it is
            reading every answer in the round, with no cheap retry if it does the
            job carelessly. */}
        <div className="flex items-center gap-2 pt-1">
          <span className="text-[11px] text-zinc-500 shrink-0">Effort</span>
          <select
            value={judgeEffort ?? ""}
            onChange={(e) =>
              pickJudgeEffort(isReasoningEffort(e.target.value) ? e.target.value : null)
            }
            className="flex-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-200"
          >
            <option value="">default</option>
            {REASONING_EFFORTS.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </div>
        {judgeEffort === "none" && (
          <p className="flex items-start gap-1.5 text-[11px] text-amber-400/90">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
            {NONE_WARNING}
          </p>
        )}
        {judgeEffort !== null && judgeEffort !== "none" && (
          <p className="text-[11px] text-zinc-600">
            The judge&apos;s thinking is billed against this challenge&apos;s review
            budget and spent first — a truncated deck is the failure that costs a
            segment.
          </p>
        )}
      </div>

      {/* Focused review. A coding round collects two dozen large answers and the
          judge reads all of them; a video about one model against its peers
          needs six. The suggestion ranks by catalog output price and drops free,
          stealth, retired and superseded models, and every exclusion says why. */}
      <div className="space-y-1.5 rounded border border-zinc-800 bg-zinc-950/40 p-2.5">
        <label
          className={`flex items-start gap-2 text-[11px] ${
            focusCandidates.length > 0 ? "cursor-pointer text-zinc-300" : "text-zinc-600"
          }`}
        >
          <input
            type="checkbox"
            checked={focusOn}
            disabled={focusCandidates.length === 0}
            onChange={(e) => toggleFocus(e.target.checked)}
            className="mt-px h-3.5 w-3.5 rounded border-zinc-600 bg-zinc-800 disabled:opacity-40"
          />
          <span className="flex items-center gap-1.5">
            <Filter className="h-3.5 w-3.5 shrink-0" />
            Judge only selected models
          </span>
        </label>
        {focusOn && history?.focus && (
          <FocusPicker
            focus={history.focus}
            picked={focusPicked}
            active={focusActive}
            setModels={setFocusModels}
          />
        )}
      </div>

      {/* Earlier rounds of this same challenge (§12).
          Offered only when there is something to offer — and the empty case
          still says so rather than hiding, because "why is this challenge not
          offering history" has exactly two answers (nothing else has been run,
          or what was run answered a different prompt or a different frame) and
          both are worth knowing before a recording. */}
      <div className="space-y-1.5 rounded border border-zinc-800 bg-zinc-950/40 p-2.5">
        <label
          className={`flex items-start gap-2 text-[11px] ${
            historyPlan.available > 0 ? "cursor-pointer text-zinc-300" : "text-zinc-600"
          }`}
        >
          <input
            type="checkbox"
            checked={includeHistory}
            disabled={historyPlan.available === 0}
            onChange={(e) => setIncludeHistory(e.target.checked)}
            className="mt-px h-3.5 w-3.5 rounded border-zinc-600 bg-zinc-800 disabled:opacity-40"
          />
          <span className="flex items-center gap-1.5">
            <History className="h-3.5 w-3.5 shrink-0" />
            Also judge earlier rounds of this challenge
          </span>
        </label>

        {historyPlan.available === 0 ? (
          <p className="text-[11px] leading-snug text-zinc-600">
            Nothing comparable on record. An earlier answer only counts when it used the same
            challenge version and the same input — a different prompt or a different{" "}
            {inputNoun} is a different question.
          </p>
        ) : (
          <>
            <select
              value={historyDays}
              disabled={!includeHistory}
              onChange={(e) => setHistoryDays(Number(e.target.value))}
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-200 disabled:opacity-40"
            >
              {HISTORY_WINDOWS.map((w) => (
                <option key={w.days} value={w.days}>
                  {w.label}
                </option>
              ))}
            </select>
            <p className="text-[11px] leading-snug text-zinc-500">
              {historyPlan.available} earlier answer{historyPlan.available === 1 ? "" : "s"} on
              record
              {historyPlan.inWindow !== historyPlan.available && (
                <>
                  , {historyPlan.inWindow} inside this window
                </>
              )}
              .{" "}
              {includeHistory ? (
                historyPlan.adding > 0 ? (
                  <span className="text-zinc-300">
                    The judge will read {historyPlan.total} answers.
                  </span>
                ) : (
                  <span className="text-amber-400/90">
                    {historyPlan.room === 0
                      ? "This round already fills the entrant cap, so none will be added."
                      : "None fall inside this window."}
                  </span>
                )
              ) : null}
              {includeHistory && historyPlan.inWindow > historyPlan.adding && historyPlan.room > 0 && (
                <span className="text-amber-400/90">
                  {" "}
                  {historyPlan.inWindow - historyPlan.adding} left out — a deck holds{" "}
                  {history?.maxEntrants ?? 12} entrants.
                </span>
              )}
            </p>
          </>
        )}
      </div>

      <label className="flex items-center gap-2 text-[11px] text-zinc-400 cursor-pointer">
        <input
          type="checkbox"
          checked={runNow}
          onChange={(e) => toggleRunNow(e.target.checked)}
          className="h-3.5 w-3.5 rounded border-zinc-600 bg-zinc-800"
        />
        <Zap className="h-3.5 w-3.5 shrink-0" />
        Run now at full price (skip the batch endpoint)
      </label>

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
        Off by default — a judge reading every answer costs real tokens per round.
      </p>

      {judgeChanged && (
        <p className="text-[11px] text-zinc-500">
          The review below was made by{" "}
          <span className="text-zinc-400">{shortModel(completed.judgeModel)}</span>. Re-run to
          use {shortModel(judgeModel)}.
        </p>
      )}

      {/* Same argument as judgeChanged above, for the other half of the judge's
          configuration: the deck on screen was written under terms that may no
          longer be the ones the button would use, and a review is re-read weeks
          later in an edit. Only shown when they actually differ. */}
      {completed && (completed.judgeReasoningEffort ?? null) !== judgeEffort && (
        <p className="text-[11px] text-zinc-500">
          It was judged at{" "}
          <span className="text-zinc-400">
            {formatReasoningEffort(completed.judgeReasoningEffort)}
          </span>{" "}
          effort; a re-run would use {formatReasoningEffort(judgeEffort)}.
        </p>
      )}

      {error && (
        <p className="text-[11px] text-red-400 flex items-start gap-1.5">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" /> {error}
        </p>
      )}

      {/* A queued review is not a hang and must not read like one. It says what
          it is waiting for, what it bought by waiting, and — crucially — that
          closing the tab is safe, because the natural reaction to "up to 24
          hours" is to sit and watch it. */}
      {review?.status === "queued" && (
        <div className="space-y-1 rounded border border-sky-700/40 bg-sky-950/20 px-2 py-1.5 text-[11px] leading-snug text-sky-200/90">
          <p className="flex items-start gap-1.5">
            <Hourglass className="mt-px h-3.5 w-3.5 shrink-0" />
            <span>
              Queued on the batch endpoint at half price. It answers within 24 hours.
            </span>
          </p>
          {review.transportNote && (
            <p className="pl-5 text-sky-300/60">Batched because {review.transportNote}.</p>
          )}
          <p className="pl-5 text-sky-300/60">
            {review.queuedDetail ?? "waiting"} — you can close this tab; the answer keeps
            waiting, and it lands next time this round is opened (or on{" "}
            <code className="text-sky-300/80">pnpm batch-poll</code>).
          </p>
        </div>
      )}

      {review?.status === "failed" && !error && (
        <p className="text-[11px] text-amber-400/90">
          {review.errorMessage ?? "The review failed."}
        </p>
      )}

      {/* The judge's words, verbatim, whenever we have them and couldn't build a
          deck out of them. A failed review is still a paid-for model reply about
          this round, and it used to be unreachable from anywhere in the UI — the
          only way to read it was a SQL query, mid-recording. Now it is one click,
          and it is usually readable enough to present from directly. */}
      {review?.status === "failed" && review.rawResponse && (
        <RawReplyButton review={review} />
      )}

      {/* A rebuilt review says so before it is opened. */}
      {completed?.recoveryNote && (
        <p className="flex items-start gap-1.5 rounded border border-amber-700/40 bg-amber-950/20 px-2 py-1.5 text-[11px] leading-snug text-amber-300/90">
          <Scissors className="mt-px h-3.5 w-3.5 shrink-0" /> Rebuilt from a cut-off
          reply — the deck may be missing its ending.
        </p>
      )}

      {/* What the review on file actually covered. Both lines below exist for
          the same reason: a review is a snapshot, the board underneath it keeps
          moving, and the rail must never imply that the deck you are about to
          present includes the column that landed after it. */}
      {completed && completed.historyCount > 0 && (
        <p className="flex items-start gap-1.5 text-[11px] leading-snug text-zinc-500">
          <History className="mt-px h-3.5 w-3.5 shrink-0" />
          Covers {reviewEntrantCount} answers, {completed.historyCount} from earlier rounds
          {completed.historySince
            ? ` back to ${new Date(completed.historySince).toLocaleDateString()}`
            : " with no cutoff"}
          .
        </p>
      )}

      {completed && staleBy > 0 && (
        <p className="flex items-start gap-1.5 rounded border border-amber-700/40 bg-amber-950/20 px-2 py-1.5 text-[11px] leading-snug text-amber-300/90">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
          {staleBy} column{staleBy === 1 ? "" : "s"} finished after this review ran. Review
          again to include {staleBy === 1 ? "it" : "them"}.
        </p>
      )}

      {/* A one-line taste of the verdict, so the rail still says whether there
          is anything worth opening. Everything else is behind the button. */}
      {completed?.hookLine && (
        <p className="border-l-2 border-violet-500/40 pl-2 text-xs italic text-zinc-400 leading-snug">
          “{completed.hookLine}”
        </p>
      )}

      {arenaSessionId && (
        <PastReviews
          arenaSessionId={arenaSessionId}
          refreshKey={`${review?.id ?? ""}:${review?.status ?? ""}`}
          shownId={completed?.id ?? null}
        />
      )}

      {open && completed && (
        <RoundReviewModal
          review={completed}
          challengeTitle={challengeTitle}
          allScored={allScored}
          inputNoun={inputNoun}
          onReviewChange={setReview}
          onClose={() => setOpen(false)}
        />
      )}
    </section>
  );
}

// ─── Every review this round has had ────────────────────────────────────────

type PastReview = {
  id: string;
  createdAt: string;
  status: string;
  judgeModel: string;
  judgeReasoningEffort: string | null;
  costUsd: number;
  historyCount: number;
  hookLine: string | null;
  models: string[];
};

/**
 * The rail shows the newest review only. Focused reviews and re-runs leave
 * several per round, each judging a different set of models, so this lists all
 * of them with when they ran, who judged, which models they covered, and a link
 * to the deck.
 */
function PastReviews({
  arenaSessionId,
  refreshKey,
  shownId,
}: {
  arenaSessionId: string;
  refreshKey: string;
  shownId: string | null;
}) {
  const [rows, setRows] = useState<PastReview[] | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/reviews?arenaSessionId=${encodeURIComponent(arenaSessionId)}&all=1`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: PastReview[] | null) => {
        if (!cancelled) setRows(Array.isArray(data) ? data : null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [arenaSessionId, refreshKey]);

  if (!rows || rows.length === 0) return null;

  return (
    <div className="space-y-1.5 rounded border border-zinc-800 bg-zinc-950/40 p-2.5">
      <button
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center gap-1.5 text-[11px] text-zinc-400 hover:text-zinc-200"
      >
        <History className="h-3.5 w-3.5 shrink-0" />
        Past reviews ({rows.length})
        <span className="ml-auto text-zinc-600">{expanded ? "hide" : "show"}</span>
      </button>
      {expanded && (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.id} className="space-y-0.5 border-t border-zinc-800/80 pt-1.5 text-[11px] leading-snug">
              <div className="flex items-center gap-2">
                <span className="text-zinc-300">
                  {new Date(r.createdAt).toLocaleString(undefined, {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </span>
                <span
                  className={
                    r.status === "completed"
                      ? "text-emerald-400/80"
                      : r.status === "queued"
                        ? "text-sky-300/80"
                        : "text-amber-400/90"
                  }
                >
                  {r.status}
                </span>
                {r.id === shownId && <span className="text-violet-300/80">shown above</span>}
                <span className="ml-auto text-zinc-500">${r.costUsd.toFixed(4)}</span>
              </div>
              <div className="text-zinc-500">
                Judge {shortModel(r.judgeModel)}
                {r.judgeReasoningEffort ? ` (${r.judgeReasoningEffort})` : ""}
                {r.historyCount > 0 ? ` · ${r.historyCount} from earlier rounds` : ""}
              </div>
              <div className="text-zinc-400">
                {r.models.length} models: {r.models.map(shortModel).join(", ")}
              </div>
              {r.status === "completed" && (
                <a
                  href={`/review/${r.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-violet-300 hover:text-violet-200"
                >
                  <ExternalLink className="h-3 w-3" /> Open deck
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ─── The judge's reply, verbatim ────────────────────────────────────────────

/**
 * Rail button + modal for reading exactly what the judge sent.
 *
 * Phase one of "don't lose a segment to a formatting failure". When a reply can't
 * be turned into a deck, the words are still there and are still worth reading
 * aloud — and until this existed the only way to see them was to open the
 * database. It is offered on a rebuilt review too: "what exactly got cut off" is
 * a fair question to answer on camera.
 *
 * Rendered as-is in a monospace block rather than pretty-printed. This is the
 * evidence: if the judge wrapped its JSON in prose or fenced it against
 * instructions, that must be visible here, not tidied away.
 */
function FocusPicker({
  focus,
  picked,
  active,
  setModels,
}: {
  focus: NonNullable<HistoryPreview["focus"]>;
  picked: string[];
  active: boolean;
  setModels: (update: (prev: string[]) => string[]) => void;
}) {
  const sorted = [...focus.candidates].sort(
    (a, b) => (b.outputPerM ?? -1) - (a.outputPerM ?? -1)
  );
  return (
    <>
      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={() => setModels(() => focus.suggested)}
          className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-zinc-800"
        >
          Strongest {focus.size}
        </button>
        <button
          type="button"
          onClick={() => setModels(() => [])}
          className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-400 hover:bg-zinc-800"
        >
          Clear
        </button>
      </div>
      <ul className="max-h-56 space-y-0.5 overflow-y-auto pr-1">
        {sorted.map((c) => {
          const on = picked.includes(c.model);
          return (
            <li key={c.model}>
              <label className="flex cursor-pointer items-start gap-2 text-[11px]">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) =>
                    setModels((prev) =>
                      e.target.checked
                        ? [...prev.filter((m) => m !== c.model), c.model]
                        : prev.filter((m) => m !== c.model)
                    )
                  }
                  className="mt-px h-3.5 w-3.5 rounded border-zinc-600 bg-zinc-800"
                />
                <span className={on ? "text-zinc-200" : "text-zinc-500"}>
                  {shortModel(c.model)}
                  <span className="text-zinc-600">
                    {" "}
                    · {c.outputPerM === null ? "no price" : `$${c.outputPerM}/M out`}
                    {c.inCurrentRound ? "" : " · earlier round"}
                    {c.model === focus.pinned ? " · newest in round" : ""}
                  </span>
                  {c.excludedBecause && (
                    <span className="block text-zinc-600">{c.excludedBecause}</span>
                  )}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <p className="text-[11px] leading-snug text-zinc-500">
        {active ? (
          <span className="text-zinc-300">
            The judge will read {picked.length} answer{picked.length === 1 ? "" : "s"}.
          </span>
        ) : (
          <span className="text-amber-400/90">
            Nothing picked, so the review would read every answer.
          </span>
        )}{" "}
        A model missing from this round is judged on its newest answer to the same version in an
        earlier round. The history setting below does not apply.
      </p>
    </>
  );
}

function RawReplyButton({
  review,
  label = "Show the judge's raw reply",
}: {
  review: SessionReview;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const raw = review.rawResponse ?? "";

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(raw);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked — the text is on screen and selectable anyway */
    }
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800/60 px-3 py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
      >
        <FileText className="h-3.5 w-3.5" /> {label}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[60] flex flex-col bg-black/90 p-4 sm:p-8"
          onClick={() => setOpen(false)}
        >
          <div
            className="mx-auto flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between gap-4 border-b border-zinc-800 bg-zinc-900/60 px-6 py-4">
              <div className="min-w-0">
                <h3 className="text-lg font-semibold text-zinc-100">
                  {shortModel(review.judgeModel)} — reply as sent
                </h3>
                <p className="text-xs text-zinc-500">
                  {raw.length.toLocaleString()} characters ·{" "}
                  {review.outputTokens.toLocaleString()} output tokens · $
                  {review.costUsd.toFixed(4)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  onClick={copy}
                  className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
                >
                  {copied ? "Copied" : "Copy"}
                </button>
                <button
                  onClick={() => setOpen(false)}
                  title="Close (Esc)"
                  className="rounded-md p-2 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            {review.errorMessage && (
              <p className="shrink-0 border-b border-amber-900/40 bg-amber-950/20 px-6 py-3 text-sm leading-relaxed text-amber-300/90">
                {review.errorMessage}
              </p>
            )}
            <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words px-6 py-5 font-mono text-[13px] leading-relaxed text-zinc-200">
              {raw || "(the judge returned nothing at all)"}
            </pre>
          </div>
        </div>
      )}
    </>
  );
}

// ─── The big view ───────────────────────────────────────────────────────────

/**
 * Full-screen, TV-legible round review.
 *
 * Everything here is sized for someone watching a 1080p stream on a television
 * across a room, not for the operator's monitor: body copy at 18–20px, the hook
 * line at display size, and generous gutters so a camera crop doesn't clip the
 * text. If a value looks too large while you're building it, it is probably
 * right.
 */
/**
 * The host's note.
 *
 * Sits above the judge's own words, which is the whole design: a viewer must
 * meet a correction before the claim it corrects, and a note underneath a wrong
 * ranking is a footnote nobody reads on a stream.
 *
 * It exists because the judge is wrong on screen sometimes and this publishes.
 * The first live ad-teardown round reported that an entrant "invented an
 * on-screen disclaimer that never appeared" — the entrant had actually heard
 * the line as voiceover and misplaced it on screen, which is the same finding
 * under a materially harsher description. Without this box the only options
 * were to delete the review or let it stand.
 *
 * Called a *note* rather than a *correction* throughout the UI, though
 * correcting the judge is what it is mostly for: it is equally the place for an
 * aside or a piece of context the judge had no way to know, and a box labelled
 * "correction" quietly discourages using it for those. The column is
 * `operatorNote`, which was already named for the broader job.
 */
function OperatorNote({
  review,
  onReviewChange,
}: {
  review: SessionReview;
  onReviewChange: (next: SessionReview) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(review.operatorNote ?? "");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const note = review.operatorNote?.trim();

  async function save() {
    setSaving(true);
    setFailed(null);
    try {
      const res = await fetch("/api/reviews", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: review.id, operatorNote: draft }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFailed(data.error ?? `HTTP ${res.status}`);
        return;
      }
      onReviewChange(data);
      setEditing(false);
    } catch (e) {
      setFailed(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <div className="mb-8 rounded-lg border-2 border-sky-700/60 bg-sky-950/30 px-6 py-5">
        <div className="mb-3 flex items-center gap-2 text-base font-semibold text-sky-300">
          <PencilLine className="h-5 w-5" /> Your note
        </div>
        <p className="mb-3 text-sm text-zinc-400">
          Where the judge got it wrong — a bad ranking, a misread quote, a fault that
          isn&apos;t the model&apos;s — or any context it had no way to know. This publishes
          with the review, shows above it here, and appears on the deck&apos;s title slide.
        </p>
        <textarea
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={5}
          placeholder="The judge marked Entrant C down for saying it heard no audio, but that model cannot receive audio at all — that was the correct answer."
          className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-4 py-3 text-lg leading-relaxed text-zinc-100 outline-none focus:border-sky-600"
        />
        {failed && <p className="mt-2 text-sm text-red-400">{failed}</p>}
        <div className="mt-3 flex items-center gap-3">
          <button
            onClick={save}
            disabled={saving}
            className="rounded-md bg-sky-700 px-4 py-2 text-base font-medium text-white hover:bg-sky-600 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save note"}
          </button>
          <button
            onClick={() => {
              setDraft(review.operatorNote ?? "");
              setEditing(false);
              setFailed(null);
            }}
            className="rounded-md px-3 py-2 text-base text-zinc-400 hover:text-zinc-100"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (!note) {
    return (
      <button
        onClick={() => setEditing(true)}
        className="mb-8 flex w-full items-center gap-3 rounded-lg border border-dashed border-zinc-700 px-6 py-4 text-left text-base text-zinc-500 hover:border-sky-700 hover:text-sky-300"
      >
        <PencilLine className="h-5 w-5 shrink-0" />
        Add a note — correct the judge, or add context it could not have. Publishes with the review.
      </button>
    );
  }

  return (
    <div className="mb-8 rounded-lg border-2 border-sky-700/60 bg-sky-950/30 px-6 py-5">
      <div className="mb-2 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-base font-semibold text-sky-300">
          <PencilLine className="h-5 w-5" /> Note from the human host
        </div>
        <button
          onClick={() => setEditing(true)}
          className="text-sm text-zinc-400 underline-offset-2 hover:text-sky-300 hover:underline"
        >
          Edit
        </button>
      </div>
      <p className="whitespace-pre-wrap text-xl leading-relaxed text-sky-50">{note}</p>
    </div>
  );
}

function RoundReviewModal({
  review,
  challengeTitle,
  allScored,
  inputNoun,
  onReviewChange,
  onClose,
}: {
  review: SessionReview;
  challengeTitle: string;
  allScored: boolean;
  inputNoun: string;
  onReviewChange: (next: SessionReview) => void;
  onClose: () => void;
}) {
  const [revealed, setRevealed] = useState(false);

  const sections = useMemo(
    () => safeParseJson<Sections>(review.sections, {}),
    [review.sections]
  );
  const blindMap = useMemo(
    () => safeParseJson<Record<string, string>>(review.blindMap, {}),
    [review.blindMap]
  );
  const checks = useMemo(
    () => safeParseJson<QuoteCheck[]>(review.quoteChecks, []),
    [review.quoteChecks]
  );
  const badQuotes = checks.filter((c) => !c.found);

  const nameFor = (entrant: string) =>
    blindMap[entrant] ? shortModel(blindMap[entrant]) : `Entrant ${entrant}`;
  // The judge writes blind, so its sentences say "Entrant B". Nobody watching
  // knows what B is — the columns are labelled with model names.
  const prose = (text: string) => unblindProse(text, blindMap, shortModel);

  useEffect(() => {
    // Plain and unguarded, which it could not be while the deck was a layer on
    // top of this modal: Escape then had to peel exactly one layer, so the deck
    // bound its own handler on the capture phase and called stopPropagation
    // while this one checked `!presenting`. Both halves were needed and either
    // one going missing dropped the host out of the segment. The deck lives on
    // its own route now and there is nothing left to coordinate with.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const entrantCount = Object.keys(blindMap).length;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/90 p-4 sm:p-8"
      onClick={onClose}
    >
      <div
        className="mx-auto flex h-full w-full max-w-[1600px] flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-zinc-800 bg-zinc-900/60 px-8 py-5">
          <div className="flex min-w-0 items-center gap-3">
            <Sparkles className="h-7 w-7 shrink-0 text-violet-400" />
            <div className="min-w-0">
              <h2 className="text-2xl font-semibold text-zinc-100">Round review</h2>
              <p className="truncate text-sm text-zinc-500">{challengeTitle}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-4">
            {/* The reason this feature exists in its phase-2 form: a scrolling
                wall of text is unreadable on a 1080p stream. One slide, one
                point, paged by hand.

                A link to its own route, opened in a new tab, rather than a
                layer over this modal. Three reasons, in order of how much they
                cost to learn: this modal's backdrop closes on click, so a deck
                nested in it read every "next" press as a click-outside; a light
                deck filling the viewport is a flash-bang on a dark stream; and
                a separate tab leaves the Arena's in-memory fan-out state
                completely untouched while the host presents, which matters most
                when a column is still streaming. */}
            <a
              href={`/review/${review.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 rounded-lg bg-violet-600 px-5 py-2.5 text-base font-medium text-white hover:bg-violet-500"
            >
              <Presentation className="h-5 w-5" /> Present
            </a>
            <div className="hidden text-right sm:block">
              <div className="flex items-center gap-1.5 text-base font-medium text-violet-200">
                <Gavel className="h-4 w-4" /> {shortModel(review.judgeModel)}
              </div>
              <div className="text-sm text-emerald-400/80">${review.costUsd.toFixed(4)}</div>
            </div>
            <button
              onClick={onClose}
              title="Close (Esc)"
              className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <X className="h-6 w-6" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-8 py-8 sm:px-12">
          {/* What this is. Deliberately the first thing on screen — see
              introSentence(). */}
          <p className="mb-8 rounded-lg border border-zinc-800 bg-zinc-900/40 px-6 py-4 text-lg leading-relaxed text-zinc-400">
            {introSentence(
              review.judgeModel,
              entrantCount,
              review.evidenceMode,
              inputNoun,
              review.historyCount
            )}
          </p>

          {/* A rebuilt review announces itself before anything it says is read.
              The deck it feeds is presented full-screen and paged by hand, so a
              host who doesn't know the ending is missing will page into a
              half-written slide on camera. Sits above the judge's words for the
              same reason the operator note does. */}
          {review.recoveryNote && (
            <div className="mb-8 rounded-lg border-2 border-amber-700/60 bg-amber-950/25 px-6 py-5">
              <div className="mb-2 flex items-center gap-2 text-base font-semibold text-amber-300">
                <Scissors className="h-5 w-5" /> This review was rebuilt from an
                unfinished reply
              </div>
              <p className="text-lg leading-relaxed text-amber-100/90">{review.recoveryNote}</p>
              <div className="mt-4 max-w-xs">
                <RawReplyButton review={review} label="Read the reply as sent" />
              </div>
            </div>
          )}

          {/* Above the judge's words on purpose — see OperatorNote(). */}
          <OperatorNote review={review} onReviewChange={onReviewChange} />

          {/* Deliberately NOT a headline.
              This is the judge's one-line summary, and the judge is a
              contestant whose claims are sometimes wrong. Set at display size
              in quotes it read as the dashboard's own verdict — which meant a
              judging error was the largest and most authoritative thing on the
              screen. Labelled, attributed and set at body scale, it reads as
              what it is: one model's summary, offered for checking. */}
          {review.hookLine && (
            <div className="mb-6 border-l-2 border-zinc-700 pl-5">
              <p className="mb-1 text-xs uppercase tracking-[0.15em] text-zinc-500">
                {shortModel(review.judgeModel)}&apos;s summary
              </p>
              <h3 className="text-xl font-medium leading-snug text-zinc-100 sm:text-2xl">
                {review.hookLine}
              </h3>
            </div>
          )}

          {sections.howItWent && (
            <p className="mb-6 max-w-5xl text-xl leading-relaxed text-zinc-200">
              {prose(sections.howItWent)}
            </p>
          )}

          {/* How much this ranking is worth. A judge that never saw the clip
              cannot tell a careful observer from a confident fabricator — which
              is precisely what a perception challenge measures — so it says so
              here rather than leaving the ranking to look authoritative. */}
          {review.evidenceMode === "input-withheld" && (
            <p className="mb-6 flex items-start gap-3 rounded-lg border border-amber-900/50 bg-amber-950/25 px-5 py-4 text-lg leading-relaxed text-amber-200/90">
              <EyeOff className="mt-1 h-6 w-6 shrink-0" />
              <span>
                The judge never saw the {inputNoun} — {shortModel(review.judgeModel)} can&apos;t
                take it. It was told to rank only on what the text settles, and it cannot tell a
                real observation from an invented one. Pick a judge that accepts this input to
                fix that.
              </span>
            </p>
          )}
          {review.evidenceMode === "input-seen" && (
            <p className="mb-6 flex items-start gap-3 text-lg text-emerald-400/90">
              <Eye className="mt-0.5 h-6 w-6 shrink-0" />
              The judge was shown the same {inputNoun} the models were, so it could check their
              claims against it.
            </p>
          )}

          {sections.blindSpot && (
            <p className="mb-8 max-w-5xl text-lg leading-relaxed text-amber-400/80">
              <span className="font-medium">Couldn&apos;t judge:</span>{" "}
              {prose(sections.blindSpot)}
            </p>
          )}

          {/* Pointers and failures side by side on a wide screen — they are read
              together ("look here, and look at what went wrong"), and stacking
              them pushes the second one off a 1080p frame.

              Both headings name the judge, and that is the §3.3 rule rather than
              a caption preference. A red-bordered panel headed "Errors found",
              carrying a model's name and a quote, is the most visually
              authoritative element on this screen — and every word in it is one
              contestant's claim about another. Unattributed it reads as the
              dashboard's own finding, which is precisely the failure the
              operatorNote box exists to clean up after. */}
          <div className="grid gap-8 xl:grid-cols-2">
            {sections.lookAtThis && sections.lookAtThis.length > 0 && (
              <div>
                <h4 className="mb-3 text-sm font-semibold uppercase tracking-widest text-zinc-500">
                  Observations · reported by {shortModel(review.judgeModel)}
                </h4>
                <div className="space-y-4">
                  {sections.lookAtThis.map((h, i) => (
                    <div
                      key={i}
                      className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-5"
                    >
                      <div className="text-base font-semibold text-blue-300">
                        {nameFor(h.entrant)}
                      </div>
                      <p className="mt-2 flex gap-3 text-lg italic leading-relaxed text-zinc-100">
                        <Quote className="mt-1.5 h-5 w-5 shrink-0 text-zinc-600" />
                        <span>{h.quote}</span>
                      </p>
                      <p className="mt-2 text-base leading-relaxed text-zinc-400">
                        {prose(h.why)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* The full tally, above the faceplants: this is the list that
                answers "which models got it wrong", and the faceplants below
                are the two or three worth stopping on. Numbered because the
                judge returns them most-serious-first and that order is a
                judgement worth showing. */}
            {sections.defects && sections.defects.length > 0 && (
              <div>
                <h4 className="mb-3 text-sm font-semibold uppercase tracking-widest text-amber-400/80">
                  Every defect found · {sections.defects.length} · reported by{" "}
                  {shortModel(review.judgeModel)}
                </h4>
                <ol className="space-y-3">
                  {sections.defects.map((d, i) => (
                    <li
                      key={i}
                      className="flex gap-4 rounded-lg border border-amber-900/40 bg-amber-950/15 p-4"
                    >
                      <span className="mt-0.5 shrink-0 text-base font-semibold tabular-nums text-amber-500/70">
                        {i + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="text-base font-semibold text-amber-300">
                          {nameFor(d.entrant)}
                        </div>
                        <p className="mt-1 text-lg leading-relaxed text-zinc-100">
                          {prose(d.what)}
                        </p>
                        {d.quote && (
                          <p className="mt-2 text-base italic leading-relaxed text-zinc-400">
                            “{d.quote}”
                          </p>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {sections.faceplants && sections.faceplants.length > 0 && (
              <div>
                <h4 className="mb-3 text-sm font-semibold uppercase tracking-widest text-red-400/80">
                  Worth stopping on · reported by {shortModel(review.judgeModel)}
                </h4>
                <div className="space-y-4">
                  {sections.faceplants.map((f, i) => (
                    <div key={i} className="rounded-lg border border-red-900/50 bg-red-950/25 p-5">
                      <div className="text-base font-semibold text-red-300">
                        {nameFor(f.entrant)}
                      </div>
                      <p className="mt-2 text-lg leading-relaxed text-zinc-100">
                        {prose(f.what)}
                      </p>
                      {f.quote && (
                        <p className="mt-2 text-base italic leading-relaxed text-zinc-400">
                          “{f.quote}”
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* The ranking. Gated: reading a prediction before you've committed to
              your own score is exactly the anchoring the design forbids. */}
          <div className="mt-8 rounded-lg border border-zinc-800 bg-zinc-900/40 p-6">
            <h4 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-zinc-500">
              <Trophy className="h-5 w-5" /> The judge&apos;s ranking
            </h4>
            {!allScored ? (
              <p className="mt-4 flex items-start gap-3 text-lg leading-relaxed text-zinc-400">
                <Lock className="mt-1 h-5 w-5 shrink-0" />
                Score every finished column first — then this unlocks. Reading it now would
                anchor your own call.
              </p>
            ) : !revealed ? (
              <button
                onClick={() => setRevealed(true)}
                className="mt-4 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-6 py-4 text-lg font-medium text-zinc-100 hover:bg-zinc-700"
              >
                Reveal — you&apos;ve scored, let&apos;s see if it agrees
              </button>
            ) : (
              <ol className="mt-4 space-y-3">
                {(sections.ranking ?? []).map((r, i) => (
                  <li key={i} className="flex gap-4 text-lg leading-relaxed">
                    <span className="w-8 shrink-0 text-right font-semibold tabular-nums text-zinc-600">
                      {i + 1}.
                    </span>
                    <span className="min-w-0">
                      <span className="font-semibold text-zinc-50">{nameFor(r.entrant)}</span>
                      {r.note && <span className="text-zinc-400"> — {prose(r.note)}</span>}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>

          {/* A fabricating judge is a finding in its own right. Surfaced rather
              than quietly swallowed by the server-side quote check. */}
          {badQuotes.length > 0 && (
            <p className="mt-6 flex items-start gap-3 text-lg leading-relaxed text-amber-400/90">
              <AlertTriangle className="mt-1 h-5 w-5 shrink-0" />
              {badQuotes.length} quote{badQuotes.length === 1 ? "" : "s"} couldn&apos;t be found
              in the answer {badQuotes.length === 1 ? "it was" : "they were"} attributed to, and
              {badQuotes.length === 1 ? " was" : " were"} dropped. The judge made
              {badQuotes.length === 1 ? " it" : " them"} up.
            </p>
          )}

          {/* Available on a clean review too, deliberately small: everything above
              is this reply after validation, quote-checking and un-blinding, and
              "what did it actually send?" should always be answerable without
              leaving the screen. */}
          {review.rawResponse && (
            <div className="mt-8 max-w-xs">
              <RawReplyButton review={review} label="Reply as sent" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { track, weigh } from "@/lib/perf";
import { isAdminMode } from "@/lib/adminMode";
import { ArenaView, type RestoredSession, type RunResult } from "./ArenaView";
import { lowPriorityToHide } from "@/lib/lowPriorityModels";
import { friendlyError, mediaFromTurnArtifacts } from "./arenaShared";
import { resolveJudgeModel } from "@/lib/roundReview";
import {
  errorFromRaw,
  parseRawResponse,
  reasoningFromRaw,
  refusalFromRaw,
  storedRunError,
  storedRunErrorStatus,
  usageFromRaw,
} from "@/lib/openrouter";

export const dynamic = "force-dynamic";

// The Arena is a record-the-video tool: grab a frame, fan it out to many models
// at once, watch the answers stream in side by side. Admin-only (it spends
// OpenRouter credits and writes runs), so it 404s on the public deploy.
export default async function ArenaPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; cSlug: string }>;
  searchParams: Promise<{
    session?: string;
    show?: string;
    page?: string;
    models?: string;
    focus?: string;
    lowpri?: string;
  }>;
}) {
  if (!isAdminMode()) notFound();

  const { slug: benchmarkSlug, cSlug } = await params;
  const {
    session,
    show: showParam,
    page: pageParam,
    models: modelsParam,
    focus: focusParam,
    lowpri: lowpriParam,
  } = await searchParams;
  const showLowPriority = lowpriParam === "1";
  const showLimit = parseShowLimit(showParam);
  const t = track(`arena:${cSlug}${session ? ` session=${session.slice(0, 8)}` : ""}`);
  const challenge = await prisma.challenge.findUnique({
    where: { slug: cSlug },
    select: {
      id: true,
      title: true,
      slug: true,
      type: true,
      scoringMethod: true,
      // Drives the arena's publish controls — a public run inside a private
      // challenge still never ships, so the arena has to be able to say so.
      visibility: true,
      // A keepPrivate challenge never publishes; the arena shows it locked.
      keepPrivate: true,
      openingPrompt: true,
      majorVersion: true,
      minorVersion: true,
      // How much room this challenge's task needs. Seeds the arena's Max tokens
      // field — see the prop comment on ArenaView.
      defaultMaxTokens: true,
      // How hard this challenge asks the models to think. Seeds the arena's
      // Effort control; null means "send nothing, take the provider's default".
      defaultReasoningEffort: true,
      // The judge's own rung — separate from the entrants' above, because the
      // judge is the instrument rather than one of the models being measured.
      reviewReasoningEffort: true,
      // Round Review config. reviewModel falls back to the benchmark's, then to
      // FALLBACK_JUDGE_MODEL — resolved here only so the panel can *name* the
      // judge; the route resolves it again authoritatively at call time.
      reviewModel: true,
      autoReview: true,
      // Sampler challenges collect maxTurns independent takes per column.
      chainMode: true,
      maxTurns: true,
      benchmark: { select: { title: true, slug: true, reviewModel: true } },
    },
  });

  if (!challenge) notFound();
  t.mark("challenge");

  // Optional session restore (?session=<arenaSessionId>, linked from the arena
  // history page): rebuild the column state from the persisted runs so a past
  // fan-out can be pulled up on stream as if it had just been run.
  const samplerTakes =
    challenge.chainMode === "sampler" && challenge.maxTurns > 1 ? challenge.maxTurns : null;
  let initialSession: RestoredSession | null = null;
  if (session) {
    // ─── Paging: the newest columns first ──────────────────────────────
    //
    // A round keeps growing for months as new models are added to it, and a
    // column from a generation back is not what a viewer is comparing against.
    // So a restore shows one page of PAGE_SIZE models, newest first; the
    // selection rules (?page, ?models, ?focus, ?show=all, ?lowpri) are below. The cheap pass below reads every run's model and date (no
    // payloads) to find the round's start, its pinned version, and which models
    // make the cut; only the heavy query further down is filtered.
    const index = await prisma.run.findMany({
      where: { arenaSessionId: session, challengeId: challenge.id },
      orderBy: { createdAt: "asc" },
      select: { model: true, createdAt: true, challengeVersionId: true },
    });
    const latestByModel = new Map<string, Date>();
    for (const r of index) latestByModel.set(r.model, r.createdAt);
    const byRecencyAll = Array.from(latestByModel.entries()).sort(
      (a, b) => b[1].getTime() - a[1].getTime()
    );
    // Low-priority models (lib/lowPriorityModels.ts) drop out before paging,
    // unless their column is recent, asked for by name, or ?lowpri=1.
    const askedFor = new Set([...(modelsParam ?? "").split(","), focusParam ?? ""].map((m) => m.trim()));
    const lowPriorityHidden = showLowPriority ? [] : lowPriorityToHide(byRecencyAll, askedFor);
    const lowHiddenSet = new Set(lowPriorityHidden);
    const byRecency = byRecencyAll.filter(([m]) => !lowHiddenSet.has(m));
    // Which columns to load. `?models=a,b` picks exactly those; `?show=all`
    // loads everything; otherwise `?page=N` (1 = the newest PAGE_SIZE), and
    // `?focus=<model>` jumps to whichever page holds that model. A legacy
    // `?show=N` still loads the newest N.
    const pageOf = (i: number) => Math.floor(i / PAGE_SIZE) + 1;
    const pages = Math.max(1, Math.ceil(byRecency.length / PAGE_SIZE));
    const picked = modelsParam
      ? new Set(modelsParam.split(",").map((m) => m.trim()).filter(Boolean))
      : null;
    const focusIndex = focusParam ? byRecency.findIndex(([m]) => m === focusParam) : -1;
    let page: number | null = null;
    let shown: typeof byRecency;
    if (picked) {
      shown = byRecency.filter(([m]) => picked.has(m));
    } else if (showParam === "all") {
      shown = byRecency;
    } else if (showParam && !pageParam && focusIndex < 0) {
      shown = byRecency.slice(0, showLimit ?? byRecency.length);
    } else {
      const requested = Number.parseInt(pageParam ?? "", 10);
      page =
        focusIndex >= 0
          ? pageOf(focusIndex)
          : Number.isFinite(requested) && requested >= 1
            ? Math.min(requested, pages)
            : 1;
      shown = byRecency.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    }
    const shownSet = new Set(shown.map(([m]) => m));
    const hidden = byRecency.filter(([m]) => !shownSet.has(m));

    const runs = await prisma.run.findMany({
      where: {
        arenaSessionId: session,
        challengeId: challenge.id,
        ...(hidden.length > 0 || lowPriorityHidden.length > 0
          ? { model: { in: shown.map(([m]) => m) } }
          : {}),
      },
      orderBy: { createdAt: "asc" },
      include: {
        turns: {
          where: { turnNumber: 1 },
          take: 1,
          // rawResponse carries the reasoning text and the nested token details
          // that Turn has no columns for — see usageFromRaw / reasoningFromRaw.
          // Without it a restored column has to lie about what the model did (it
          // used to report zero reasoning tokens for every run and show "(no
          // text stored)" for a run whose whole budget went on thinking).
          //
          // It is the full completion payload and it is NOT cheap. This comment
          // used to say "a restored fan-out is at most a dozen rows"; the
          // cybertruck round has 24, carrying 2.35MB of rawResponse between
          // them, and it is read in full on every visit. Two consequences are
          // handled below rather than here, because the column genuinely needs
          // what is in it: parse each payload ONCE (it used to be four times),
          // and ship the extracted reasoning only to a column that can display
          // it.
          select: {
            response: true,
            inputTokens: true,
            outputTokens: true,
            rawResponse: true,
          },
        },
        // Only the five fields the restore reads. `content` has to stay — it
        // IS the rendered page for an html/iframe artifact (536KB across this
        // round's 17 pages) — but label/mimeType/sizeBytes/createdAt and the
        // three foreign keys were being read and shipped for nothing.
        artifacts: {
          select: {
            type: true,
            url: true,
            content: true,
            metadata: true,
            turnId: true,
          },
        },
        // Sampler challenges: how many takes the run holds (the column only
        // loads take 1 above).
        _count: { select: { turns: true } },
      },
    });

    if (index.length > 0) {
      // One column per model; a later run (a retry) supersedes the original.
      const byModel = new Map<string, (typeof runs)[number]>();
      for (const r of runs) byModel.set(r.model, r);

      // The shared input was persisted as an artifact with metadata.role =
      // "input" on every run of the batch — take the first. Its `type` says
      // which input the challenge sent: a still to restore into the frame cell,
      // or a whole clip to remount in the player. Read on its own, without
      // `content`, so a window that hides every column still restores the input.
      const inputCandidates = await prisma.artifact.findMany({
        where: {
          turnId: null,
          type: { in: ["image", "video", "audio"] },
          run: { arenaSessionId: session, challengeId: challenge.id },
        },
        orderBy: { createdAt: "asc" },
        take: 20,
        select: { type: true, url: true, metadata: true },
      });
      const inputArtifacts = inputCandidates.filter((a) => {
        if (!a.url) return false;
        try {
          return JSON.parse(a.metadata ?? "{}").role === "input";
        } catch {
          return false;
        }
      });
      const frameArtifact = inputArtifacts.find((a) => a.type === "image");
      const clipArtifact = inputArtifacts.find((a) => a.type === "video" || a.type === "audio");

      initialSession = {
        id: session,
        createdAt: index[0].createdAt.toISOString(),
        // The version the round answered, so a model added to it later answers
        // the same prompt. Read off the first run rather than the challenge: a
        // session restored after a prompt edit is exactly the case this exists
        // for, and the live challenge is the wrong answer there by definition.
        challengeVersionId: index[0].challengeVersionId,
        frameUrl: frameArtifact?.url ?? null,
        clip: clipArtifact?.url
          ? { url: clipArtifact.url, kind: clipArtifact.type === "audio" ? "audio" : "video" }
          : null,
        window: {
          limit: picked || showParam === "all" ? null : shown.length,
          pageSize: PAGE_SIZE,
          hiddenModels: hidden.length,
          totalModels: byRecency.length,
          newestHidden: hidden[0]?.[1].toISOString() ?? null,
          page,
          pages,
          picked: picked ? shown.map(([m]) => m) : null,
          focus: focusIndex >= 0 ? focusParam! : null,
          // Every model in the round, newest first, with the page it is on, for
          // the "Jump to" bar.
          models: byRecency.map(([m], i) => ({ model: m, page: pageOf(i) })),
          lowPriorityHidden,
          showLowPriority,
        },
        results: Array.from(byModel.values()).map((r) => {
          const turn = r.turns[0];
          // Model-generated media is linked to the turn; the shared input frame
          // is run-level (no turnId). That distinction is the only thing telling
          // the two apart on a restored session — hence the filter, after which
          // this is the same helper the live path uses. It used to be a
          // hand-rolled copy, which is how `pages` would have gone missing here
          // the moment it was added to `runOne`.
          const media = mediaFromTurnArtifacts(r.artifacts.filter((a) => a.turnId));
          const storedText = turn?.response ?? "";

          // Parse the completion payload ONCE and hand the object to each
          // extractor. All four take `unknown` and JSON.parse only when given a
          // string, so passing them a string meant parsing the same blob four
          // times — 9.4MB of parsing for this round's 2.35MB of payloads, and
          // the single biggest cost of restoring it.
          const storedRaw = parseRawResponse(turn?.rawResponse);

          // Recovered from the stored completion payload, so a restored column can
          // say the same true things a live one does about a run that returned no
          // answer text. The live path gets these off the API response.
          const storedUsage = usageFromRaw(storedRaw);
          // Recovered the same way, which means every refusal already recorded —
          // including the ones that rendered as blank columns before this was
          // read at all — shows up on a restored round with no re-run.
          const storedRefusal = refusalFromRaw(storedRaw);

          // ─── Reasoning: measured here, fetched later ───────────────────
          //
          // Every column with thinking on record can show it (ReasoningPanel in
          // ArenaView), but sending all of it is what made this page heavy —
          // 664KB of the old 1.8MB payload on the cybertruck round. So a column
          // is sent the LENGTH, and fetches the text from
          // /api/runs/:id/reasoning when the panel is actually opened.
          //
          // The one exception is a column with no answer and no media, where
          // the thinking is not a footnote but the only thing that happened and
          // `emptyAnswerNote` leads with it. Inline is worth the bytes there,
          // and it is a small set by definition.
          const storedReasoning = reasoningFromRaw(storedRaw);
          const answeredWithSomething =
            Boolean(storedText.trim()) ||
            media.images.length > 0 ||
            media.videos.length > 0 ||
            media.audio.length > 0 ||
            media.pages.length > 0;
          // The failure in full, rebuilt from externalMeta when the row only
          // stored OpenRouter's one-liner — see storedRunError.
          const storedError = storedRunError(r);
          // A run on the record as `completed` whose stored payload is an error:
          // the 200-with-`{error}` shape OpenRouter returns when a generation
          // dies after the response opened. Runs made since throwIfErrorPayload
          // landed fail properly, but the rows written before it are still filed
          // as finished runs that returned nothing — with the provider's actual
          // words ("The operation was aborted", "Failed to load video from …")
          // sitting unread in Turn.rawResponse. Restore them as the failures they
          // were, so a reopened round says what happened and offers the retry.
          const payloadError = errorFromRaw(storedRaw);
          const failure = storedError ?? (payloadError || null);
          // A column still with the batch API. Deliberately checked BEFORE the
          // completed/error split: falling through would put it in the error
          // branch as "Run queued", which reads as a round that failed when it
          // is a round that has not finished arriving.
          if (r.status === "queued") {
            return [
              r.model,
              {
                status: "running",
                queuedNote:
                  "queued with the OpenRouter batch API — run `pnpm batch-poll` to collect it",
                runId: r.id,
                reasoningEffort: r.reasoningEffort,
                visibility: r.visibility === "public" ? "public" : "private",
              } satisfies RunResult,
            ] as [string, RunResult];
          }

          const result: RunResult =
            r.status === "completed" && !payloadError
              ? {
                  status: "done",
                  images: media.images,
                  videos: media.videos,
                  audio: media.audio,
                  pages: media.pages,
                  // Verbatim, including empty — the arena column decides what to
                  // say about an empty answer (emptyAnswerNote), and it needs the
                  // reasoning and finish reason below to say something true.
                  text: storedText,
                  // Inline for an empty column (the panel leads with it);
                  // a character count otherwise (the panel fetches the text).
                  reasoningText: answeredWithSomething ? "" : storedReasoning,
                  reasoningChars: storedReasoning.length,
                  refusalText: storedRefusal,
                  durationMs: r.durationMs,
                  costUsd: r.totalCostUsd,
                  provider: r.providerName,
                  resolved: r.resolvedModel,
                  openrouterId: r.openrouterId,
                  finishReason: r.finishReason,
                  // What this run was actually asked for. Null on every run made
                  // before the column existed, which the chip renders as
                  // "provider default" — the truth, and the only claim available:
                  // the completion never echoed an effort back to recover.
                  reasoningEffort: r.reasoningEffort,
                  // Turn has no reasoning/cached columns, but the payload it
                  // stored does — so read them back rather than reporting zero.
                  // Falls back to the Turn's own counts for rows whose raw
                  // payload predates usage capture or failed to parse.
                  usage: turn
                    ? {
                        inputTokens: storedUsage.inputTokens || turn.inputTokens,
                        outputTokens: storedUsage.outputTokens || turn.outputTokens,
                        reasoningTokens: storedUsage.reasoningTokens,
                        cachedInputTokens: storedUsage.cachedInputTokens,
                        totalTokens:
                          storedUsage.totalTokens || turn.inputTokens + turn.outputTokens,
                      }
                    : undefined,
                  runId: r.id,
                  // Whatever the run was already rated (in the arena or on the
                  // run detail page) — so a restored session shows its verdicts
                  // instead of offering to score them again from scratch.
                  score: r.finalScore,
                  scoreLabel: r.scoreLabel,
                  scoreNotes: r.scoreNotes,
                  // Same idea for the publish state: a restored fan-out shows
                  // which columns you already marked public.
                  visibility: r.visibility === "public" ? "public" : "private",
                  ...(samplerTakes
                    ? { takes: { have: r._count.turns, total: samplerTakes, pending: false } }
                    : {}),
                }
              : {
                  status: "error",
                  // Failures are multi-line (OpenRouter's line, then each
                  // upstream provider message — see formatRunModelError), and
                  // storedRunError rebuilds that from externalMeta for rows
                  // that failed before it did. So a restored round shows the
                  // same headline + raw block a live one does.
                  // The headline goes through friendlyError like a live
                  // column's, so a reopened round that ran out of credits says
                  // so instead of quoting "402 This request would exceed…".
                  error: failure
                    ? friendlyError(storedRunErrorStatus(r), failure)
                    : `Run ${r.status}`,
                  errorDetail: failure ?? undefined,
                  reasoningChars: storedReasoning.length,
                  runId: r.id,
                  visibility: r.visibility === "public" ? "public" : "private",
                };
          return [r.model, result];
        }),
      };
    }
    t.mark("restore");
  }

  // `initialSession` is the prop that scales with the lineup — a restored
  // 24-model round measured 1.8MB of RSC payload on 2026-09-10, which is what
  // made this the slowest screen in the app. If this line starts reporting
  // megabytes again, that is the regression, not the database.
  weigh(`arena:${cSlug}`, initialSession);
  t.done({ columns: initialSession?.results.length ?? 0 });

  return (
    // Keyed by session + page. The paging links are client-side navigations,
    // and ArenaView seeds its lineup and results from `initialSession` only on
    // mount; without a remount "Load 12 older" updated the URL and the banner
    // but kept the old 12 columns until a hard reload.
    <ArenaView
      key={`${session ?? ""}:${showParam ?? ""}:${pageParam ?? ""}:${modelsParam ?? ""}:${focusParam ?? ""}:${lowpriParam ?? ""}`}
      benchmarkSlug={benchmarkSlug}
      challengeId={challenge.id}
      challengeSlug={challenge.slug}
      challengeTitle={challenge.title}
      challengeType={challenge.type}
      scoringMethod={challenge.scoringMethod === "subjective" ? "subjective" : "numeric"}
      challengeVisibility={challenge.visibility === "private" ? "private" : "public"}
      challengeKeepPrivate={challenge.keepPrivate}
      openingPrompt={challenge.openingPrompt ?? ""}
      versionLabel={`${challenge.majorVersion}.${challenge.minorVersion}`}
      autoReview={challenge.autoReview}
      judgeModel={resolveJudgeModel(challenge.reviewModel, challenge.benchmark.reviewModel)}
      defaultMaxTokens={challenge.defaultMaxTokens}
      defaultReasoningEffort={challenge.defaultReasoningEffort}
      reviewReasoningEffort={challenge.reviewReasoningEffort}
      samplerTakes={samplerTakes}
      initialSession={initialSession}
    />
  );
}

/** Columns a restored round shows by default, and how many each page back adds. */
const PAGE_SIZE = 12;

// `?show=` → a positive whole number of columns, or null for "all".
function parseShowLimit(raw: string | undefined): number | null {
  if (raw === "all") return null;
  const n = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : PAGE_SIZE;
}

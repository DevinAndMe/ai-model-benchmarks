import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { isAdminMode } from "@/lib/adminMode";
import { ArenaView, type RestoredSession, type RunResult } from "./ArenaView";
import { mediaFromTurnArtifacts } from "./arenaShared";
import { resolveJudgeModel } from "@/lib/roundReview";

export const dynamic = "force-dynamic";

// The Arena is a record-the-video tool: grab a frame, fan it out to many models
// at once, watch the answers stream in side by side. Admin-only (it spends
// OpenRouter credits and writes runs), so it 404s on the public deploy.
export default async function ArenaPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; cSlug: string }>;
  searchParams: Promise<{ session?: string }>;
}) {
  if (!isAdminMode()) notFound();

  const { slug: benchmarkSlug, cSlug } = await params;
  const { session } = await searchParams;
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
      openingPrompt: true,
      majorVersion: true,
      minorVersion: true,
      // Round Review config. reviewModel falls back to the benchmark's, then to
      // FALLBACK_JUDGE_MODEL — resolved here only so the panel can *name* the
      // judge; the route resolves it again authoritatively at call time.
      reviewModel: true,
      autoReview: true,
      benchmark: { select: { title: true, slug: true, reviewModel: true } },
    },
  });

  if (!challenge) notFound();

  // Optional session restore (?session=<arenaSessionId>, linked from the arena
  // history page): rebuild the column state from the persisted runs so a past
  // fan-out can be pulled up on stream as if it had just been run.
  let initialSession: RestoredSession | null = null;
  if (session) {
    const runs = await prisma.run.findMany({
      where: { arenaSessionId: session, challengeId: challenge.id },
      orderBy: { createdAt: "asc" },
      include: {
        turns: {
          where: { turnNumber: 1 },
          take: 1,
          select: { response: true, inputTokens: true, outputTokens: true },
        },
        artifacts: true,
      },
    });

    if (runs.length > 0) {
      // One column per model; a later run (a retry) supersedes the original.
      const byModel = new Map<string, (typeof runs)[number]>();
      for (const r of runs) byModel.set(r.model, r);

      // The shared input was persisted as an artifact with metadata.role =
      // "input" on every run of the batch — take the first. Its `type` says
      // which input the challenge sent: a still to restore into the frame cell,
      // or a whole clip to remount in the player.
      const inputArtifacts = runs.flatMap((r) => r.artifacts).filter((a) => {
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
        createdAt: runs[0].createdAt.toISOString(),
        frameUrl: frameArtifact?.url ?? null,
        clip: clipArtifact?.url
          ? { url: clipArtifact.url, kind: clipArtifact.type === "audio" ? "audio" : "video" }
          : null,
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
          const result: RunResult =
            r.status === "completed"
              ? {
                  status: "done",
                  images: media.images,
                  audio: media.audio,
                  pages: media.pages,
                  // Don't claim text is missing on an image/TTS run that
                  // answered with media.
                  text:
                    storedText || media.images.length || media.audio.length || media.pages.length
                      ? storedText
                      : "(no text stored)",
                  durationMs: r.durationMs,
                  costUsd: r.totalCostUsd,
                  provider: r.providerName,
                  resolved: r.resolvedModel,
                  openrouterId: r.openrouterId,
                  finishReason: r.finishReason,
                  // Reasoning/cached counts aren't persisted per turn, so a
                  // restored column shows the plain in/out/total breakdown.
                  usage: turn
                    ? {
                        inputTokens: turn.inputTokens,
                        outputTokens: turn.outputTokens,
                        reasoningTokens: 0,
                        cachedInputTokens: 0,
                        totalTokens: turn.inputTokens + turn.outputTokens,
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
                }
              : {
                  status: "error",
                  error: r.errorMessage ?? `Run ${r.status}`,
                  runId: r.id,
                  visibility: r.visibility === "public" ? "public" : "private",
                };
          return [r.model, result];
        }),
      };
    }
  }

  return (
    <ArenaView
      benchmarkSlug={benchmarkSlug}
      challengeId={challenge.id}
      challengeSlug={challenge.slug}
      challengeTitle={challenge.title}
      challengeType={challenge.type}
      scoringMethod={challenge.scoringMethod === "subjective" ? "subjective" : "numeric"}
      challengeVisibility={challenge.visibility === "private" ? "private" : "public"}
      openingPrompt={challenge.openingPrompt ?? ""}
      versionLabel={`${challenge.majorVersion}.${challenge.minorVersion}`}
      autoReview={challenge.autoReview}
      judgeModel={resolveJudgeModel(challenge.reviewModel, challenge.benchmark.reviewModel)}
      initialSession={initialSession}
    />
  );
}

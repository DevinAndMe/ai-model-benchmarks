import { notFound } from "next/navigation";
import { unstable_cache } from "next/cache";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Clapperboard, History, Music, Play } from "lucide-react";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { isAdminMode } from "@/lib/adminMode";
import { ModelBadge } from "@/components/ModelBadge";
import { formatDay } from "@/lib/models";
import { pageMetadata } from "@/lib/seo";
import { arenaSessionPath } from "@/lib/urls";

export const dynamic = "force-dynamic";

// Arena history: every past fan-out for this challenge, newest first. Each
// session opens back into the arena (?session=<id>) with its columns and frame
// restored, as if it had just been run. Locally the operator's list (with
// publish counts); on the public site the published rounds, read-only like the
// arena itself.
//
// ─── Loaded as needed (2026-11-21) ──────────────────────────────────────────
//
// This page used to read up to 500 runs with every input artifact and every
// first-turn response — a coding answer is a whole HTML page, ~100KB — to show
// one 360-character snippet per round, and it silently dropped the rounds past
// the 500th run. Now:
//
// 1. An index of every arena run on the challenge: model, status, visibility,
//    date, session. No payloads, no cap. It groups into rounds and sets the
//    page count.
// 2. Only the PAGE_SIZE rounds on the requested page (`?page=N`) load their
//    input thumbnail and a snippet, and the snippet is cut by SQLite
//    (`substr`), so no full response leaves the database.
//
// The public site reads both through `unstable_cache`, keyed by the deployment
// id like the arena (arena/page.tsx explains why); any `?page=` value is
// clamped to a real page, so the keys stay bounded.

const PAGE_SIZE = 10;
/** Characters of the answer kept for the card (it clamps to three lines). */
const SNIPPET_CHARS = 360;
/** Responses tried per round for a snippet, newest first: the newest can be empty. */
const SNIPPET_CANDIDATES = 3;
const DEPLOY_KEY =
  process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "local";

type RoundSummary = {
  id: string;
  /** ISO time of the round's first run (the batch start). */
  createdAt: string;
  models: string[];
  done: number;
  failed: number;
  /** Columns still with the OpenRouter batch API — neither done nor lost. */
  queued: number;
  publicCount: number;
  /** Completed runs, newest first: where a snippet can come from. */
  snippetRunIds: string[];
};

async function loadChallenge(cSlug: string) {
  return prisma.challenge.findUnique({
    where: { slug: cSlug },
    select: { id: true, title: true, slug: true, benchmark: { select: { slug: true } } },
  });
}

/** Step 1: every round on the challenge, newest activity first. Payload-free. */
async function loadRoundIndex(challengeId: string): Promise<RoundSummary[]> {
  const runs = await prisma.run.findMany({
    where: { challengeId, arenaSessionId: { not: null } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      model: true,
      status: true,
      visibility: true,
      createdAt: true,
      arenaSessionId: true,
    },
  });

  // Runs arrive newest-first, so rounds come out in recency order and the
  // first run seen per model is that model's final state (a retry supersedes
  // the failed original).
  const rounds: RoundSummary[] = [];
  const byId = new Map<string, RoundSummary>();
  for (const r of runs) {
    const sid = r.arenaSessionId!;
    const at = r.createdAt.toISOString();
    let s = byId.get(sid);
    if (!s) {
      s = {
        id: sid,
        createdAt: at,
        models: [],
        done: 0,
        failed: 0,
        queued: 0,
        publicCount: 0,
        snippetRunIds: [],
      };
      byId.set(sid, s);
      rounds.push(s);
    }
    if (at < s.createdAt) s.createdAt = at; // batch start time
    if (!s.models.includes(r.model)) {
      s.models.push(r.model);
      // A queued column is counted on its own. Folding it into `failed` — which
      // is what an else-branch does — reports a round that has not finished
      // arriving as a round that went wrong, and batch rounds would show up
      // wrong here first because they are the only ones that sit in this state.
      if (r.status === "completed") s.done++;
      else if (r.status === "queued") s.queued++;
      else s.failed++;
      if (r.visibility === "public") s.publicCount++;
    }
    if (r.status === "completed" && s.snippetRunIds.length < SNIPPET_CANDIDATES) {
      s.snippetRunIds.push(r.id);
    }
  }
  return rounds;
}

/** Step 2: thumbnail and snippet for the rounds on one page only. */
async function loadPageDetails(
  sessionIds: string[],
  snippetRunIds: string[]
): Promise<Record<string, { frameUrl: string | null; clipKind: "video" | "audio" | null; snippet: string }>> {
  const out: Record<string, { frameUrl: string | null; clipKind: "video" | "audio" | null; snippet: string }> = {};
  for (const id of sessionIds) out[id] = { frameUrl: null, clipKind: null, snippet: "" };
  if (sessionIds.length === 0) return out;

  // The shared input is stored on every run of the batch (metadata.role =
  // "input", no turnId); the oldest one is the original.
  const inputs = await prisma.artifact.findMany({
    where: {
      turnId: null,
      type: { in: ["image", "video", "audio"] },
      url: { not: null },
      run: { arenaSessionId: { in: sessionIds } },
    },
    orderBy: { createdAt: "asc" },
    select: { type: true, url: true, metadata: true, run: { select: { arenaSessionId: true } } },
  });
  for (const a of inputs) {
    const d = out[a.run?.arenaSessionId ?? ""];
    if (!d || d.frameUrl || d.clipKind || !a.url) continue;
    try {
      if (JSON.parse(a.metadata ?? "{}").role !== "input") continue;
    } catch {
      continue;
    }
    if (a.type === "image") d.frameUrl = a.url;
    else d.clipKind = a.type === "audio" ? "audio" : "video";
  }

  if (snippetRunIds.length > 0) {
    // Cut in SQL: a few hundred characters per candidate instead of the whole
    // answer. Slack past SNIPPET_CHARS because whitespace collapses below.
    const rows = await prisma.$queryRaw<Array<{ runId: string; snippet: string | null }>>`
      SELECT runId, substr(response, 1, ${SNIPPET_CHARS * 2}) AS snippet
      FROM Turn
      WHERE turnNumber = 1 AND runId IN (${Prisma.join(snippetRunIds)})`;
    const byRun = new Map(rows.map((r) => [r.runId, r.snippet ?? ""]));
    const runSession = await prisma.run.findMany({
      where: { id: { in: snippetRunIds } },
      select: { id: true, arenaSessionId: true },
    });
    const sessionOf = new Map(runSession.map((r) => [r.id, r.arenaSessionId ?? ""]));
    // snippetRunIds is newest-first within each round; keep the first non-empty.
    for (const runId of snippetRunIds) {
      const d = out[sessionOf.get(runId) ?? ""];
      if (!d || d.snippet) continue;
      const text = (byRun.get(runId) ?? "").replace(/\s+/g, " ").trim();
      if (text) d.snippet = text.length > SNIPPET_CHARS ? `${text.slice(0, SNIPPET_CHARS)}…` : text;
    }
  }
  return out;
}

const publicOptions = { revalidate: 86400 };
const cachedChallenge = unstable_cache(loadChallenge, ["arena-history-challenge", DEPLOY_KEY], publicOptions);
const cachedRoundIndex = unstable_cache(loadRoundIndex, ["arena-history-index", DEPLOY_KEY], publicOptions);
const cachedPageDetails = unstable_cache(loadPageDetails, ["arena-history-page", DEPLOY_KEY], publicOptions);

// Admin reads dev.db fresh: a round recorded a minute ago has to be listed.
const getChallenge = (cSlug: string) => (isAdminMode() ? loadChallenge(cSlug) : cachedChallenge(cSlug));
const getRoundIndex = (id: string) => (isAdminMode() ? loadRoundIndex(id) : cachedRoundIndex(id));
const getPageDetails = (sessionIds: string[], runIds: string[]) =>
  isAdminMode() ? loadPageDetails(sessionIds, runIds) : cachedPageDetails(sessionIds, runIds);

type Params = { params: Promise<{ slug: string; cSlug: string }> };

export async function generateMetadata({ params }: Params) {
  const { slug, cSlug } = await params;
  if (isAdminMode()) return { title: "Arena history" };
  const challenge = await getChallenge(cSlug);
  if (!challenge || challenge.benchmark.slug !== slug) return { title: "Challenge not found" };
  return pageMetadata({
    title: `${challenge.title}: every round`,
    description: `Every published round of "${challenge.title}", newest first. Open one to see its answers side by side.`,
    path: `/benchmarks/${slug}/challenges/${cSlug}/arena/history`,
    // The challenge page lists the same rounds and is the one to index.
    noindex: true,
  });
}

export default async function ArenaHistoryPage({
  params,
  searchParams,
}: Params & { searchParams: Promise<{ page?: string }> }) {
  const admin = isAdminMode();
  const { slug: benchmarkSlug, cSlug } = await params;
  const { page: pageParam } = await searchParams;

  const challenge = await getChallenge(cSlug);
  if (!challenge) notFound();
  // Admin mode never checked this; the public page is a URL people share.
  if (!admin && challenge.benchmark.slug !== benchmarkSlug) notFound();

  const rounds = await getRoundIndex(challenge.id);
  // Publicly, a challenge with no published round has no history page.
  if (!admin && rounds.length === 0) notFound();

  const pages = Math.max(1, Math.ceil(rounds.length / PAGE_SIZE));
  const requested = Number.parseInt(pageParam ?? "", 10);
  const page = Number.isFinite(requested) && requested >= 1 ? Math.min(requested, pages) : 1;
  const shown = rounds.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const details = await getPageDetails(
    shown.map((s) => s.id),
    shown.flatMap((s) => s.snippetRunIds)
  );

  const arenaHref = `/benchmarks/${benchmarkSlug}/challenges/${challenge.slug}/arena`;
  const historyHref = `${arenaHref}/history`;
  const pageLink = (p: number) => (p === 1 ? historyHref : `${historyHref}?page=${p}`);
  const btn =
    "inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800/60 px-2.5 py-1 text-sm text-zinc-200 hover:bg-zinc-700";

  const pager =
    pages > 1 ? (
      <nav className="my-4 flex flex-wrap items-center gap-1" aria-label="Pages">
        {page > 1 ? (
          <Link href={pageLink(page - 1)} className={btn}>
            <ChevronLeft className="h-4 w-4" /> Newer
          </Link>
        ) : (
          <span className={`${btn} opacity-40`}>
            <ChevronLeft className="h-4 w-4" /> Newer
          </span>
        )}
        {Array.from({ length: pages }, (_, i) => i + 1).map((p) =>
          p === page ? (
            <span key={p} className="rounded-md bg-blue-500/20 px-2.5 py-1 text-sm font-bold text-blue-100">
              {p}
            </span>
          ) : (
            <Link key={p} href={pageLink(p)} className={btn}>
              {p}
            </Link>
          )
        )}
        {page < pages ? (
          <Link href={pageLink(page + 1)} className={btn}>
            Older <ChevronRight className="h-4 w-4" />
          </Link>
        ) : (
          <span className={`${btn} opacity-40`}>
            Older <ChevronRight className="h-4 w-4" />
          </span>
        )}
        <span className="ml-2 text-xs text-zinc-500">
          {rounds.length} rounds, {PAGE_SIZE} per page
        </span>
      </nav>
    ) : null;

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-8">
      <div className="mb-6">
        <Link
          href={admin ? arenaHref : `/benchmarks/${benchmarkSlug}/challenges/${challenge.slug}`}
          className="text-sm text-zinc-500 hover:text-zinc-300"
        >
          ← {admin ? "Arena" : "Challenge"} · {challenge.title}
        </Link>
        <h1 className="text-3xl font-bold mt-1 flex items-center gap-2">
          <History className="h-7 w-7 text-blue-400" /> {admin ? "Arena history" : "Every round"}
        </h1>
        <p className="text-zinc-400 mt-1 text-sm">
          {admin
            ? "Every past fan-out for this challenge. Open one to restore its columns (and input image, if any) in the arena, exactly as they finished."
            : "Every published round of this challenge, newest first. Open one to see all its answers side by side."}
        </p>
      </div>

      {rounds.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-700 p-12 text-center text-zinc-500">
          No arena sessions yet — run a fan-out and it will show up here.
        </div>
      ) : (
        <>
          {pager}
          <ul className="space-y-4">
            {shown.map((s) => {
              const d = details[s.id];
              return (
                <li
                  key={s.id}
                  className="flex gap-4 rounded-lg border border-zinc-800 bg-zinc-900/50 p-4"
                >
                  {d?.frameUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={d.frameUrl}
                      alt="Session input frame"
                      loading="lazy"
                      className="h-24 w-40 shrink-0 rounded-md border border-zinc-800 object-cover"
                    />
                  ) : d?.clipKind ? (
                    <div className="flex h-24 w-40 shrink-0 flex-col items-center justify-center gap-1.5 rounded-md border border-zinc-800 bg-black/40 text-[11px] text-zinc-400">
                      {d.clipKind === "audio" ? (
                        <Music className="h-6 w-6 text-blue-400" />
                      ) : (
                        <Clapperboard className="h-6 w-6 text-blue-400" />
                      )}
                      {d.clipKind} clip
                    </div>
                  ) : (
                    <div className="flex h-24 w-40 shrink-0 items-center justify-center rounded-md border border-dashed border-zinc-700 text-[11px] text-zinc-600">
                      no image
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                      <span className="font-medium text-zinc-200">
                        {/* The public page renders on a UTC server and is cached:
                            the day alone, like the round pages. */}
                        {admin
                          ? new Date(s.createdAt).toLocaleString(undefined, {
                              dateStyle: "medium",
                              timeStyle: "short",
                            })
                          : formatDay(s.createdAt)}
                      </span>
                      <span className="text-[11px] text-zinc-500">
                        {admin ? (
                          <>
                            {s.done} finished{s.failed > 0 && ` · ${s.failed} failed`}
                            {s.queued > 0 && ` · ${s.queued} queued`} · {s.publicCount}/{s.models.length} public
                          </>
                        ) : (
                          `${s.models.length} model${s.models.length === 1 ? "" : "s"}`
                        )}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {s.models.map((m) => (
                        <ModelBadge key={m} model={m} />
                      ))}
                    </div>
                    {d?.snippet && (
                      <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-zinc-500">
                        {d.snippet}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center">
                    <Link
                      href={arenaSessionPath(benchmarkSlug, challenge.slug, s.id)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-500"
                    >
                      <Play className="h-4 w-4" /> {admin ? "Open in arena" : "Side by side"}
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
          {pager}
        </>
      )}
    </div>
  );
}

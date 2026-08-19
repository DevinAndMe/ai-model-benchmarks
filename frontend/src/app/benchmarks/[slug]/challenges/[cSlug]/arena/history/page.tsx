import { notFound } from "next/navigation";
import Link from "next/link";
import { Clapperboard, History, Music, Play } from "lucide-react";
import { prisma } from "@/lib/db";
import { isAdminMode } from "@/lib/adminMode";
import { ModelBadge } from "@/components/ModelBadge";

export const dynamic = "force-dynamic";

// Arena history: every past fan-out for this challenge, newest first. Each
// session opens back into the arena (?session=<id>) with its columns and frame
// restored, as if it had just been run. Admin-only, like the arena itself.
export default async function ArenaHistoryPage({
  params,
}: {
  params: Promise<{ slug: string; cSlug: string }>;
}) {
  if (!isAdminMode()) notFound();

  const { slug: benchmarkSlug, cSlug } = await params;
  const challenge = await prisma.challenge.findUnique({
    where: { slug: cSlug },
    select: { id: true, title: true, slug: true },
  });
  if (!challenge) notFound();

  const runs = await prisma.run.findMany({
    where: { challengeId: challenge.id, arenaSessionId: { not: null } },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: {
      id: true,
      model: true,
      status: true,
      visibility: true,
      createdAt: true,
      arenaSessionId: true,
      artifacts: { select: { type: true, url: true, metadata: true } },
      turns: { where: { turnNumber: 1 }, take: 1, select: { response: true } },
    },
  });

  // Group runs into sessions. Runs arrive newest-first, so sessions come out in
  // recency order and the first run seen per model is that model's final state
  // (a retry supersedes the failed original).
  type Session = {
    id: string;
    createdAt: Date;
    models: string[];
    done: number;
    failed: number;
    /** Columns still with the OpenRouter batch API — neither done nor lost. */
    queued: number;
    publicCount: number;
    frameUrl: string | null;
    // Clip sessions have no thumbnail to show (nothing renders a video frame
    // server-side), so the card gets a labelled placeholder instead.
    clipKind: "video" | "audio" | null;
    snippet: string;
  };
  const sessions: Session[] = [];
  const byId = new Map<string, Session>();
  for (const r of runs) {
    const sid = r.arenaSessionId!;
    let s = byId.get(sid);
    if (!s) {
      s = {
        id: sid,
        createdAt: r.createdAt,
        models: [],
        done: 0,
        failed: 0,
        queued: 0,
        publicCount: 0,
        frameUrl: null,
        clipKind: null,
        snippet: "",
      };
      byId.set(sid, s);
      sessions.push(s);
    }
    if (r.createdAt < s.createdAt) s.createdAt = r.createdAt; // batch start time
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
    if (!s.frameUrl && !s.clipKind) {
      const input = r.artifacts.find((a) => {
        if (!a.url || (a.type !== "image" && a.type !== "video" && a.type !== "audio")) {
          return false;
        }
        try {
          return JSON.parse(a.metadata ?? "{}").role === "input";
        } catch {
          return false;
        }
      });
      if (input?.url) {
        if (input.type === "image") s.frameUrl = input.url;
        else s.clipKind = input.type === "audio" ? "audio" : "video";
      }
    }
    if (!s.snippet && r.turns[0]?.response) {
      // Long enough to actually identify the clip: the card clamps this to three
      // lines, and a one-line blurb rarely says which ad or scene was shown.
      const text = r.turns[0].response.replace(/\s+/g, " ").trim();
      s.snippet = text.length > 360 ? `${text.slice(0, 360)}…` : text;
    }
  }

  const arenaHref = `/benchmarks/${benchmarkSlug}/challenges/${challenge.slug}/arena`;

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-8">
      <div className="mb-6">
        <Link href={arenaHref} className="text-sm text-zinc-500 hover:text-zinc-300">
          ← Arena · {challenge.title}
        </Link>
        <h1 className="text-3xl font-bold mt-1 flex items-center gap-2">
          <History className="h-7 w-7 text-blue-400" /> Arena history
        </h1>
        <p className="text-zinc-400 mt-1 text-sm">
          Every past fan-out for this challenge. Open one to restore its columns (and input
          image, if any) in the arena, exactly as they finished.
        </p>
      </div>

      {sessions.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-700 p-12 text-center text-zinc-500">
          No arena sessions yet — run a fan-out and it will show up here.
        </div>
      ) : (
        <ul className="space-y-4">
          {sessions.map((s) => (
            <li
              key={s.id}
              className="flex gap-4 rounded-lg border border-zinc-800 bg-zinc-900/50 p-4"
            >
              {s.frameUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={s.frameUrl}
                  alt="Session input frame"
                  className="h-24 w-40 shrink-0 rounded-md border border-zinc-800 object-cover"
                />
              ) : s.clipKind ? (
                <div className="flex h-24 w-40 shrink-0 flex-col items-center justify-center gap-1.5 rounded-md border border-zinc-800 bg-black/40 text-[11px] text-zinc-400">
                  {s.clipKind === "audio" ? (
                    <Music className="h-6 w-6 text-blue-400" />
                  ) : (
                    <Clapperboard className="h-6 w-6 text-blue-400" />
                  )}
                  {s.clipKind} clip
                </div>
              ) : (
                <div className="flex h-24 w-40 shrink-0 items-center justify-center rounded-md border border-dashed border-zinc-700 text-[11px] text-zinc-600">
                  no image
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className="font-medium text-zinc-200">
                    {s.createdAt.toLocaleString(undefined, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </span>
                  <span className="text-[11px] text-zinc-500">
                    {s.done} finished{s.failed > 0 && ` · ${s.failed} failed`}
                    {s.queued > 0 && ` · ${s.queued} queued`} ·{" "}
                    {s.publicCount}/{s.models.length} public
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {s.models.map((m) => (
                    <ModelBadge key={m} model={m} />
                  ))}
                </div>
                {s.snippet && (
                  <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-zinc-500">
                    {s.snippet}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center">
                <Link
                  href={`${arenaHref}?session=${encodeURIComponent(s.id)}`}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-500"
                >
                  <Play className="h-4 w-4" /> Open in arena
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

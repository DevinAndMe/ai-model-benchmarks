import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { isAdminMode } from "@/lib/adminMode";
import { PublishView } from "./PublishView";

export const dynamic = "force-dynamic";

// Publish curation screen: pick which runs (and whole challenges) are visible
// on the public site. Marks Run.visibility / Challenge.visibility; the change
// goes live on the next `pnpm db:publish-snapshot`, which copies only public
// rows. Admin-only — this page is also stripped from the public deploy.
export default async function PublishPage() {
  if (!isAdminMode()) notFound();

  // Runs are loaded without their turns. Nesting `turns: { take: 1 }` under
  // every run made one query with an IN list of all ~1,750 run ids, past Prisma
  // 7's 999-parameter cap for SQLite, and the page 500'd with P2029 from
  // 2026-11-06 until 2026-11-13. The turn-1 snippets come from one SQL query
  // below instead, cut to length in SQLite so full HTML answers never load.
  const benchmarks = await prisma.benchmark.findMany({
    orderBy: { title: "asc" },
    select: {
      id: true,
      title: true,
      slug: true,
      challenges: {
        orderBy: { title: "asc" },
        select: {
          id: true,
          title: true,
          slug: true,
          visibility: true,
          keepPrivate: true,
          openingPrompt: true,
          runs: {
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              model: true,
              status: true,
              visibility: true,
              createdAt: true,
              finalScore: true,
              scoreLabel: true,
              arenaSessionId: true,
            },
          },
        },
      },
    },
  });

  const snippetRows = await prisma.$queryRaw<Array<{ runId: string; snippet: string | null }>>`
    SELECT runId, substr(response, 1, 400) AS snippet FROM Turn WHERE turnNumber = 1`;
  const firstResponse = new Map<string, string>();
  for (const row of snippetRows) {
    if (!firstResponse.has(row.runId)) firstResponse.set(row.runId, row.snippet ?? "");
  }

  // Flatten to plain, snippet-sized props — full responses stay server-side.
  const snip = (s: string | null | undefined, n: number) => {
    const t = (s ?? "").replace(/\s+/g, " ").trim();
    return t.length > n ? `${t.slice(0, n)}…` : t;
  };

  const data = benchmarks
    .map((b) => ({
      id: b.id,
      title: b.title,
      slug: b.slug,
      challenges: b.challenges.map((c) => ({
        id: c.id,
        title: c.title,
        slug: c.slug,
        visibility: c.visibility,
        keepPrivate: c.keepPrivate,
        // Same rule as db:publish-snapshot: no completed run, nothing to show.
        hasResults: c.runs.some((r) => r.status === "completed"),
        promptSnippet: snip(c.openingPrompt, 160),
        runs: c.runs.map((r) => ({
          id: r.id,
          model: r.model,
          status: r.status,
          visibility: r.visibility,
          createdAt: r.createdAt.toISOString(),
          finalScore: r.finalScore,
          scoreLabel: r.scoreLabel,
          isArena: r.arenaSessionId !== null,
          responseSnippet: snip(firstResponse.get(r.id), 140),
        })),
      })),
    }))
    .filter((b) => b.challenges.length > 0);

  return <PublishView benchmarks={data} />;
}

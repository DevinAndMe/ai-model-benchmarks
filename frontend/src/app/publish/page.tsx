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
              turns: {
                where: { turnNumber: 1 },
                take: 1,
                select: { response: true },
              },
            },
          },
        },
      },
    },
  });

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
          responseSnippet: snip(r.turns[0]?.response, 140),
        })),
      })),
    }))
    .filter((b) => b.challenges.length > 0);

  return <PublishView benchmarks={data} />;
}

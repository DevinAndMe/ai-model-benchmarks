import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { isAdminMode } from "@/lib/adminMode";
import { ArenaView } from "./ArenaView";

export const dynamic = "force-dynamic";

// The Arena is a record-the-video tool: grab a frame, fan it out to many models
// at once, watch the answers stream in side by side. Admin-only (it spends
// OpenRouter credits and writes runs), so it 404s on the public deploy.
export default async function ArenaPage({
  params,
}: {
  params: Promise<{ slug: string; cSlug: string }>;
}) {
  if (!isAdminMode()) notFound();

  const { slug: benchmarkSlug, cSlug } = await params;
  const challenge = await prisma.challenge.findUnique({
    where: { slug: cSlug },
    select: {
      id: true,
      title: true,
      slug: true,
      type: true,
      openingPrompt: true,
      majorVersion: true,
      minorVersion: true,
      benchmark: { select: { title: true, slug: true } },
    },
  });

  if (!challenge) notFound();

  return (
    <ArenaView
      benchmarkSlug={benchmarkSlug}
      challengeId={challenge.id}
      challengeSlug={challenge.slug}
      challengeTitle={challenge.title}
      challengeType={challenge.type}
      openingPrompt={challenge.openingPrompt ?? ""}
      versionLabel={`${challenge.majorVersion}.${challenge.minorVersion}`}
    />
  );
}

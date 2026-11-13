import { prisma } from "@/lib/db";
import { formatPricePerMillion } from "@/lib/models";
import { getModelFootprint } from "@/lib/modelFootprint";
import { modelDisplayName } from "@/lib/seo";
import { modelIdFromParams } from "@/lib/urls";
import { fmtCount, ogImage } from "@/lib/og";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string[] }> }) {
  const id = modelIdFromParams((await params).id);
  const row = await prisma.openRouterModel.findUnique({ where: { id }, select: { name: true, pricing: true } });
  if (!row) return new Response("Not found", { status: 404 });
  const f = await getModelFootprint(id);
  let pricing: Record<string, unknown> = {};
  try {
    pricing = JSON.parse(row.pricing);
  } catch {}
  const vendor = row.name.includes(":") ? row.name.split(":")[0].trim() : id.split("/")[0];
  const input = formatPricePerMillion(pricing.prompt);
  const output = formatPricePerMillion(pricing.completion);
  return ogImage({
    kicker: vendor,
    title: modelDisplayName(row.name, id),
    subtitle: f.answers
      ? `Benchmark results: ${f.challenges} challenge${f.challenges === 1 ? "" : "s"} in ${f.benchmarks.slice(0, 3).join(", ")}`
      : "Catalog details and prices",
    stats: [
      { label: "Answers", value: fmtCount(f.answers) },
      { label: "Videos", value: fmtCount(f.videoCount) },
      ...(input ? [{ label: "Per M input", value: input }] : []),
      ...(output ? [{ label: "Per M output", value: output }] : []),
    ],
  });
}

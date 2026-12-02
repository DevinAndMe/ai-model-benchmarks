import { prisma } from "@/lib/db";
import { serializeModel } from "@/lib/models";
import { ModelsList, type ListedModel } from "./ModelsList";
import { pageMetadata } from "@/lib/seo";
import { AdminOnly } from "@/components/AdminOnly";
import { isAdminMode } from "@/lib/adminMode";

// Cached like every public page (docs/DEPLOY_DETAILS.md, "Caching"): the list is computed once
// per deploy, from the answers in the published snapshot.
export const revalidate = 86400;

export const metadata = pageMetadata({
  title: "AI models tested: answers, scores and prices",
  description:
    "Every AI model tested on this site, with its number of benchmark answers and its OpenRouter prices. Each links to the model's answers, scores, token counts and costs.",
  path: "/models",
});

export default async function ModelsPage() {
  const admin = isAdminMode();
  // Completed answers per model id. On the public deploy every run is public:
  // db:publish-snapshot copies nothing else.
  const counts = await prisma.run.groupBy({
    by: ["model"],
    where: { status: "completed" },
    _count: { _all: true },
  });
  const answers = new Map(counts.map((c) => [c.model, c._count._all]));

  // Public: only the models with answers here. The rest of the catalog is
  // OpenRouter's own price list, and those models have no page on this site.
  // Locally the whole catalog stays available behind a filter.
  const rows = await prisma.openRouterModel.findMany({
    where: admin ? {} : { id: { in: [...answers.keys()] } },
    orderBy: [{ openrouterCreatedAt: "desc" }, { name: "asc" }],
  });
  const models: ListedModel[] = rows.map((r) => {
    const m = serializeModel(r);
    return {
      id: m.id,
      name: m.name,
      group: m.group,
      outputModalities: m.outputModalities,
      contextLength: m.contextLength,
      openrouterCreatedAt: m.openrouterCreatedAt,
      isManual: m.isManual,
      availableOnOpenRouter: m.availableOnOpenRouter,
      pricing: { prompt: m.pricing.prompt, completion: m.pricing.completion },
      answers: answers.get(r.id) ?? 0,
    };
  });
  const tested = models.filter((m) => m.answers > 0).length;

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
      <div className="mb-6">
        <h1 className="text-3xl font-bold">Models</h1>
        <p className="text-sm text-zinc-400 mt-1">
          {tested.toLocaleString("en-US")} models tested on this site. Prices are OpenRouter&apos;s list
          prices per million tokens.
          <AdminOnly>
            {" "}Catalog: {models.length.toLocaleString("en-US")} rows. Run{" "}
            <code className="rounded bg-zinc-800 px-1.5 py-0.5 text-xs">pnpm db:sync-models</code>{" "}
            to refresh.
          </AdminOnly>
        </p>
      </div>
      <ModelsList models={models} catalogFilter={admin} />
    </div>
  );
}

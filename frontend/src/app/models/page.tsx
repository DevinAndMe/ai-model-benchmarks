import { prisma } from "@/lib/db";
import { serializeModel } from "@/lib/models";
import { ModelsList } from "./ModelsList";

export const dynamic = "force-dynamic";

export default async function ModelsPage() {
  const rows = await prisma.openRouterModel.findMany({
    orderBy: [{ openrouterCreatedAt: "desc" }, { name: "asc" }],
  });
  const models = rows.map(serializeModel);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
      <div className="mb-6">
        <h1 className="text-3xl font-bold">Models</h1>
        <p className="text-sm text-zinc-400 mt-1">
          {models.length.toLocaleString()} models cached from OpenRouter. Run{" "}
          <code className="rounded bg-zinc-800 px-1.5 py-0.5 text-xs">pnpm db:sync-models</code>{" "}
          to refresh.
        </p>
      </div>
      <ModelsList models={models} />
    </div>
  );
}

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { isAdminMode } from "@/lib/adminMode";
import { serializeModel, rankCatalog } from "@/lib/models";
import { readJson, badRequest } from "@/lib/apiErrors";
import { loadImageRunHistory, loadMediaRunHistory } from "@/lib/imageRunHistory";
import { loadVideoModelSpecs } from "@/lib/videoModels";
import { resolveVideoSettings } from "@/lib/videoGeneration";

export const dynamic = "force-dynamic";

// GET /api/admin/models?outputModality=image&group=Gemini&q=flash&limit=50
export async function GET(req: NextRequest) {
  if (!isAdminMode()) {
    return NextResponse.json({ error: "Not available" }, { status: 404 });
  }

  const { searchParams } = req.nextUrl;
  const outputModality = searchParams.get("outputModality");
  const inputModality = searchParams.get("inputModality");
  const group = searchParams.get("group");
  const q = searchParams.get("q")?.trim().toLowerCase();
  const limit = Math.min(Number(searchParams.get("limit") ?? 500), 2000);
  // By default only recommend models still live on OpenRouter (+ manual entries,
  // which are always available). Pass includeRetired=1 to also surface models
  // that have left the feed — useful for re-running an old challenge.
  const includeRetired = searchParams.get("includeRetired") === "1";

  // SQLite JSON queries are awkward in Prisma without native Json support; we
  // store modalities as JSON strings. Do coarse prefilter in DB with contains,
  // then refine in JS.
  const rows = await prisma.openRouterModel.findMany({
    where: {
      ...(includeRetired ? {} : { availableOnOpenRouter: true }),
      ...(group ? { group } : {}),
      ...(outputModality ? { outputModalities: { contains: `"${outputModality}"` } } : {}),
      ...(inputModality ? { inputModalities: { contains: `"${inputModality}"` } } : {}),
      ...(q
        ? {
            OR: [
              { id: { contains: q } },
              { name: { contains: q } },
              { description: { contains: q } },
            ],
          }
        : {}),
    },
    // Coarse DB order (newest-listed first) only decides what survives `take`;
    // the response order comes from rankCatalog below.
    orderBy: [{ openrouterCreatedAt: "desc" }, { name: "asc" }],
    take: limit,
  });

  // Picker-friendly order: latest generation per vendor first, router aliases
  // last — every model picker inherits this. See rankCatalog in lib/models.ts.
  // An image catalog carries what each model has been billed per image here,
  // which is what the Arena's worst-case estimate prices an image round from
  // (imageRunWorstCaseUsd). The catalog's own prices can't say it.
  const history =
    outputModality === "image"
      ? await loadImageRunHistory()
      : outputModality === "video"
        ? await loadMediaRunHistory("video")
        : null;

  // A video catalog lists only the models that can make the clip every video
  // challenge asks for (VIDEO_DEFAULTS: 3 seconds), each with OpenRouter's row
  // for it — durations and pricing SKUs are not in the main catalog. Editors,
  // upscalers and models with a longer minimum drop out here rather than
  // failing one by one in the Arena.
  let videoSpecs: Awaited<ReturnType<typeof loadVideoModelSpecs>> | null = null;
  if (outputModality === "video") {
    try {
      videoSpecs = await loadVideoModelSpecs();
    } catch {
      videoSpecs = null; // No list, no filter: the run path still refuses with the reason.
    }
  }
  const ranked = rankCatalog(rows).filter(
    (m) => !videoSpecs || resolveVideoSettings(videoSpecs.get(m.id)).ok
  );
  return NextResponse.json(
    ranked.map((m) => {
      const serialized = serializeModel(m);
      if (!history) return serialized;
      return {
        ...serialized,
        imageRunHistory: history.get(m.id) ?? null,
        ...(videoSpecs ? { videoSpec: videoSpecs.get(m.id) ?? null } : {}),
      };
    })
  );
}

// POST /api/admin/models — manual entry (for models not on OpenRouter)
// Body: { id, name, description?, group?, inputModalities?, outputModalities?, notes? }
export async function POST(req: NextRequest) {
  if (!isAdminMode()) {
    return NextResponse.json({ error: "Not available" }, { status: 404 });
  }

  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");
  const { id, name } = body as { id?: string; name?: string };

  if (!id || !name) {
    return NextResponse.json({ error: "id and name are required" }, { status: 400 });
  }

  const inputModalities: string[] = Array.isArray(body.inputModalities)
    ? body.inputModalities
    : ["text"];
  const outputModalities: string[] = Array.isArray(body.outputModalities)
    ? body.outputModalities
    : ["text"];

  const record = {
    name,
    description: body.description ?? "",
    group: body.group ?? null,
    contextLength: body.contextLength ?? null,
    maxCompletionTokens: null,
    primaryModality: body.primaryModality ?? null,
    inputModalities: JSON.stringify(inputModalities),
    outputModalities: JSON.stringify(outputModalities),
    supportedParameters: JSON.stringify([]),
    pricing: JSON.stringify({}),
    defaultParameters: null,
    openrouterCreatedAt: new Date(),
    knowledgeCutoff: null,
    expirationDate: null,
    huggingFaceId: null,
    isModerated: false,
    isManual: true,
    notes: body.notes ?? null,
  };

  const created = await prisma.openRouterModel.upsert({
    where: { id },
    update: record,
    create: { id, ...record },
  });

  return NextResponse.json(serializeModel(created), { status: 201 });
}

// PATCH /api/admin/models — edit the curator layer on an existing model.
// Body: { id, curatorSummary?, curatorNote? }
//
// Scope is deliberately narrow. This endpoint can only write fields that are
// ours: it must never touch name/description/pricing/modalities, because those
// are OpenRouter's and db:sync-models would overwrite an edit on the next run,
// silently losing it. Amend alongside, never in place.
//
// Audio verdicts are not editable here either — they are evidence from
// `pnpm probe-audio`, and a hand-typed verdict with no probe behind it is
// exactly the unverified claim the whole feature exists to prevent. Write an
// observation in curatorNote instead.
export async function PATCH(req: NextRequest) {
  if (!isAdminMode()) {
    return NextResponse.json({ error: "Not available" }, { status: 404 });
  }

  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");

  const { id } = body as { id?: string };
  if (!id) return badRequest("id is required");

  const exists = await prisma.openRouterModel.findUnique({ where: { id }, select: { id: true } });
  if (!exists) return NextResponse.json({ error: `Unknown model ${id}` }, { status: 404 });

  // Empty string clears the field; an absent key leaves it untouched.
  const asText = (v: unknown): string | null | undefined => {
    if (v === undefined) return undefined;
    if (v === null) return null;
    if (typeof v !== "string") return undefined;
    const t = v.trim();
    return t.length === 0 ? null : t;
  };

  const data: { curatorSummary?: string | null; curatorNote?: string | null } = {};
  const summary = asText(body.curatorSummary);
  const note = asText(body.curatorNote);
  if (summary !== undefined) data.curatorSummary = summary;
  if (note !== undefined) data.curatorNote = note;

  if (Object.keys(data).length === 0) {
    return badRequest("Nothing to update — send curatorSummary and/or curatorNote");
  }

  const updated = await prisma.openRouterModel.update({ where: { id }, data });
  return NextResponse.json(serializeModel(updated));
}

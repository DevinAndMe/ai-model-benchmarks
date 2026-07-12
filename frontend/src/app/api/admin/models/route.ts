import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { isAdminMode } from "@/lib/adminMode";
import { serializeModel, rankCatalog } from "@/lib/models";
import { readJson, badRequest } from "@/lib/apiErrors";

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
  return NextResponse.json(rankCatalog(rows).map(serializeModel));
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

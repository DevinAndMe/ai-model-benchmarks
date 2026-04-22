import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { isAdminMode } from "@/lib/adminMode";

export const dynamic = "force-dynamic";

// Shape returned to clients: JSON string columns parsed back into arrays/objects.
function serialize(m: {
  id: string;
  canonicalSlug: string | null;
  name: string;
  description: string;
  group: string | null;
  contextLength: number | null;
  maxCompletionTokens: number | null;
  primaryModality: string | null;
  inputModalities: string;
  outputModalities: string;
  supportedParameters: string;
  pricing: string;
  defaultParameters: string | null;
  openrouterCreatedAt: Date;
  knowledgeCutoff: string | null;
  expirationDate: string | null;
  huggingFaceId: string | null;
  isModerated: boolean;
  isManual: boolean;
  notes: string | null;
  fetchedAt: Date;
}) {
  const safeParse = <T,>(s: string | null, fallback: T): T => {
    if (!s) return fallback;
    try { return JSON.parse(s) as T; } catch { return fallback; }
  };

  return {
    id: m.id,
    canonicalSlug: m.canonicalSlug,
    name: m.name,
    description: m.description,
    group: m.group,
    contextLength: m.contextLength,
    maxCompletionTokens: m.maxCompletionTokens,
    primaryModality: m.primaryModality,
    inputModalities: safeParse<string[]>(m.inputModalities, []),
    outputModalities: safeParse<string[]>(m.outputModalities, []),
    supportedParameters: safeParse<string[]>(m.supportedParameters, []),
    pricing: safeParse<Record<string, unknown>>(m.pricing, {}),
    defaultParameters: safeParse<Record<string, unknown> | null>(m.defaultParameters, null),
    openrouterCreatedAt: m.openrouterCreatedAt.toISOString(),
    knowledgeCutoff: m.knowledgeCutoff,
    expirationDate: m.expirationDate,
    huggingFaceId: m.huggingFaceId,
    isModerated: m.isModerated,
    isManual: m.isManual,
    notes: m.notes,
    fetchedAt: m.fetchedAt.toISOString(),
  };
}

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

  // SQLite JSON queries are awkward in Prisma without native Json support; we
  // store modalities as JSON strings. Do coarse prefilter in DB with contains,
  // then refine in JS.
  const rows = await prisma.openRouterModel.findMany({
    where: {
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
    orderBy: [{ openrouterCreatedAt: "desc" }, { name: "asc" }],
    take: limit,
  });

  return NextResponse.json(rows.map(serialize));
}

// POST /api/admin/models — manual entry (for models not on OpenRouter)
// Body: { id, name, description?, group?, inputModalities?, outputModalities?, notes? }
export async function POST(req: NextRequest) {
  if (!isAdminMode()) {
    return NextResponse.json({ error: "Not available" }, { status: 404 });
  }

  const body = await req.json();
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

  return NextResponse.json(serialize(created), { status: 201 });
}

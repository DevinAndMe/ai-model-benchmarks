import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import { isAdminMode } from "@/lib/adminMode";
import { readJson, badRequest } from "@/lib/apiErrors";
import type { PresetBucket } from "@/app/benchmarks/[slug]/challenges/[cSlug]/arena/arenaShared";

export const dynamic = "force-dynamic";

// The Arena's user-saved "Preset lineup". The app only runs locally in dev
// mode, so this is deliberately a plain JSON file on disk (gitignored) rather
// than a DB table. No saved bucket means the client falls back to the built-in
// PRESET_BUCKETS in arenaShared.ts.
//
// Shape: { lineups: { text?: string[], vision?: string[], clip?: string[],
//          image?: string[], audio?: string[] }, savedAt: string }
//
// Lineups are keyed by bucket because a lineup is only valid for the output
// modality it was picked for — saving an image lineup must not hand text
// challenges a set of models that can't answer them (and vice versa).
const PRESET_FILE = path.join(process.cwd(), "data", "arena-preset.json");

const BUCKETS = ["text", "vision", "clip", "image", "audio", "video"] as const;

function isBucket(raw: unknown): raw is PresetBucket {
  return typeof raw === "string" && (BUCKETS as readonly string[]).includes(raw);
}

function cleanLineup(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((s): s is string => typeof s === "string" && s.length > 0)
    : [];
}

type PresetFile = Partial<Record<PresetBucket, string[]>>;

// Read the saved lineups, tolerating the pre-bucket `{ lineup: [...] }` shape by
// treating that single global lineup as the text one (the only bucket it could
// have been saved from before image/audio challenges were filtered).
async function readLineups(): Promise<PresetFile> {
  let parsed: { lineups?: unknown; lineup?: unknown };
  try {
    parsed = JSON.parse(await fs.readFile(PRESET_FILE, "utf8"));
  } catch {
    return {}; // missing or corrupt — not an error, just "nothing saved yet"
  }

  const out: PresetFile = {};
  if (parsed.lineups && typeof parsed.lineups === "object") {
    for (const bucket of BUCKETS) {
      const lineup = cleanLineup((parsed.lineups as Record<string, unknown>)[bucket]);
      if (lineup.length > 0) out[bucket] = lineup;
    }
  } else {
    const legacy = cleanLineup(parsed.lineup);
    if (legacy.length > 0) out.text = legacy;
  }
  return out;
}

// GET /api/admin/arena-preset?bucket=image → { lineup: string[] | null }
// Without ?bucket, returns every saved bucket: { lineups: { … } }.
export async function GET(req: NextRequest) {
  if (!isAdminMode()) {
    return NextResponse.json({ error: "Not available" }, { status: 404 });
  }

  const lineups = await readLineups();
  const bucket = req.nextUrl.searchParams.get("bucket");
  if (bucket === null) return NextResponse.json({ lineups });
  if (!isBucket(bucket)) return badRequest(`bucket must be one of: ${BUCKETS.join(", ")}`);

  return NextResponse.json({ lineup: lineups[bucket] ?? null });
}

// PUT /api/admin/arena-preset — body { bucket: PresetBucket, lineup: string[] }
// Replaces just that bucket; the other buckets are left as they were.
export async function PUT(req: NextRequest) {
  if (!isAdminMode()) {
    return NextResponse.json({ error: "Not available" }, { status: 404 });
  }
  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");

  if (!isBucket(body.bucket)) {
    return badRequest(`bucket must be one of: ${BUCKETS.join(", ")}`);
  }
  const lineup = cleanLineup(body.lineup);
  if (lineup.length === 0) {
    return badRequest("lineup must be a non-empty array of model ids");
  }

  const lineups = { ...(await readLineups()), [body.bucket]: lineup };
  await fs.mkdir(path.dirname(PRESET_FILE), { recursive: true });
  await fs.writeFile(
    PRESET_FILE,
    JSON.stringify({ lineups, savedAt: new Date().toISOString() }, null, 2) + "\n",
    "utf8"
  );
  return NextResponse.json({ bucket: body.bucket, lineup });
}

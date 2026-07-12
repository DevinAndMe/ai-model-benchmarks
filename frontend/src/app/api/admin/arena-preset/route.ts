import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import { isAdminMode } from "@/lib/adminMode";
import { readJson, badRequest } from "@/lib/apiErrors";

export const dynamic = "force-dynamic";

// The Arena's user-saved "Preset lineup". The app only runs locally in dev
// mode, so this is deliberately a plain JSON file on disk (gitignored) rather
// than a DB table: { lineup: string[], savedAt: string }. No file yet means
// the client falls back to the hardcoded PRESET_LINEUP in arenaShared.ts.
const PRESET_FILE = path.join(process.cwd(), "data", "arena-preset.json");

function cleanLineup(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((s): s is string => typeof s === "string" && s.length > 0)
    : [];
}

// GET /api/admin/arena-preset → { lineup: string[] | null }
export async function GET() {
  if (!isAdminMode()) {
    return NextResponse.json({ error: "Not available" }, { status: 404 });
  }
  try {
    const raw = await fs.readFile(PRESET_FILE, "utf8");
    const lineup = cleanLineup((JSON.parse(raw) as { lineup?: unknown }).lineup);
    return NextResponse.json({ lineup: lineup.length > 0 ? lineup : null });
  } catch {
    // Missing or corrupt file — not an error, just "no saved preset yet".
    return NextResponse.json({ lineup: null });
  }
}

// PUT /api/admin/arena-preset — body { lineup: string[] } (model ids, ≥1)
export async function PUT(req: NextRequest) {
  if (!isAdminMode()) {
    return NextResponse.json({ error: "Not available" }, { status: 404 });
  }
  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");

  const lineup = cleanLineup(body.lineup);
  if (lineup.length === 0) {
    return badRequest("lineup must be a non-empty array of model ids");
  }

  await fs.mkdir(path.dirname(PRESET_FILE), { recursive: true });
  await fs.writeFile(
    PRESET_FILE,
    JSON.stringify({ lineup, savedAt: new Date().toISOString() }, null, 2) + "\n",
    "utf8"
  );
  return NextResponse.json({ lineup });
}

import fs from "node:fs";
import path from "node:path";
import { parseVideoModelRow, type VideoModelSpec } from "@/lib/videoGeneration";

// OpenRouter's video model list (GET /api/v1/videos/models): durations,
// resolutions, frame-image support and pricing SKUs per model. None of it is in
// the main catalog — the catalog rows for video models say price "0" and carry
// no durations — so the run path, the Arena and batch-run read it from here.
//
// Cached for an hour in memory, and written to data/video-models.json so a run
// still knows the models' limits when OpenRouter's list cannot be fetched.

const CACHE_FILE = path.join(process.cwd(), "data", "video-models.json");
const TTL_MS = 60 * 60 * 1000;

let cached: { at: number; specs: Map<string, VideoModelSpec> } | null = null;

export async function loadVideoModelSpecs(): Promise<Map<string, VideoModelSpec>> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.specs;
  try {
    const res = await fetch("https://openrouter.ai/api/v1/videos/models", {
      headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY ?? ""}` },
    });
    if (!res.ok) throw new Error(`GET /api/v1/videos/models → ${res.status}`);
    const body = (await res.json()) as { data?: unknown[] };
    const rows = Array.isArray(body.data) ? body.data : [];
    const specs = toMap(rows);
    cached = { at: Date.now(), specs };
    try {
      fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
      fs.writeFileSync(CACHE_FILE, JSON.stringify({ fetchedAt: new Date().toISOString(), data: rows }), "utf8");
    } catch {
      // The disk copy is a fallback; failing to write it does not fail the run.
    }
    return specs;
  } catch (err) {
    if (fs.existsSync(CACHE_FILE)) {
      const saved = JSON.parse(fs.readFileSync(CACHE_FILE, "utf8")) as { data?: unknown[] };
      const specs = toMap(Array.isArray(saved.data) ? saved.data : []);
      cached = { at: Date.now(), specs };
      return specs;
    }
    throw err;
  }
}

export async function getVideoModelSpec(modelId: string): Promise<VideoModelSpec | null> {
  return (await loadVideoModelSpecs()).get(modelId) ?? null;
}

function toMap(rows: unknown[]): Map<string, VideoModelSpec> {
  const specs = new Map<string, VideoModelSpec>();
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const spec = parseVideoModelRow(row as Record<string, unknown>);
    if (spec) specs.set(spec.id, spec);
  }
  return specs;
}

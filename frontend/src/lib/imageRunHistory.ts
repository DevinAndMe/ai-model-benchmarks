import { prisma } from "@/lib/db";

/**
 * What one model's completed image-generation runs here have actually cost.
 *
 * Defined here, not in the Arena's arenaShared.ts (which re-exports it): the
 * Arena is stripped from the public deploy, and this file ships.
 */
export type ImageRunHistory = {
  runs: number;
  maxCostUsd: number;
  /** Largest `completion_tokens_details.image_tokens` reported; null if never reported. */
  maxImageTokens: number | null;
};

/**
 * What each model's completed image-generation runs have actually been billed,
 * keyed by model id — the basis of imageRunWorstCaseUsd. Only runs that stored
 * an image count.
 *
 * Raw SQL because the image-token count lives inside Turn.rawResponse, which
 * totals ~150 MB across image runs (Gemini keeps the base64 in it); json_extract
 * reads one field without pulling the payloads into the process.
 */
export async function loadImageRunHistory(
  modelIds?: string[]
): Promise<Map<string, ImageRunHistory>> {
  return loadMediaRunHistory("image", modelIds);
}

/**
 * The same for any generated medium: `type` is both the challenge type and the
 * output artifact type ("image" or "video"). For video the cost is per clip at
 * VIDEO_DEFAULTS, and maxImageTokens is always null.
 */
export async function loadMediaRunHistory(
  type: "image" | "video",
  modelIds?: string[]
): Promise<Map<string, ImageRunHistory>> {
  const rows = await prisma.$queryRaw<
    Array<{ model: string; runs: number | bigint; maxCost: number | null; maxImageTokens: number | bigint | null }>
  >`
    SELECT r.model AS model,
           COUNT(*) AS runs,
           MAX(r.totalCostUsd) AS maxCost,
           MAX(json_extract(t.rawResponse, '$.usage.completion_tokens_details.image_tokens')) AS maxImageTokens
    FROM Run r
    JOIN Challenge c ON c.id = r.challengeId
    LEFT JOIN Turn t ON t.runId = r.id AND t.turnNumber = 1
    WHERE c.type = ${type}
      AND r.status = 'completed'
      AND EXISTS (SELECT 1 FROM Artifact a WHERE a.runId = r.id AND a.type = ${type})
    GROUP BY r.model`;
  const wanted = modelIds ? new Set(modelIds) : null;
  const out = new Map<string, ImageRunHistory>();
  for (const row of rows) {
    if (wanted && !wanted.has(row.model)) continue;
    const tokens = row.maxImageTokens == null ? null : Number(row.maxImageTokens);
    out.set(row.model, {
      runs: Number(row.runs),
      maxCostUsd: row.maxCost ?? 0,
      maxImageTokens: tokens && tokens > 0 ? tokens : null,
    });
  }
  return out;
}

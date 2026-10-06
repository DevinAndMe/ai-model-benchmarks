// Store generated images that came back from a model but could not be uploaded.
//
//   pnpm reupload-images            # store everything in data/unstored-images/
//   pnpm reupload-images --dry-run  # list what is waiting, store nothing
//
// persistFirstTurn retries an upload three times; an image that still fails is
// written to data/unstored-images/<runId>.json and the run is marked failed,
// because an image run with no stored image is a failure. The image itself was
// paid for and the response carrying it is gone once the call returns, so that
// file is the only copy. This script uploads it, links it to the run and turn,
// drops the "Image upload failed" placeholder, and marks the run completed.
//
// It cannot recover an image whose call never returned (a crash or power cut
// mid-request): image calls are synchronous and OpenRouter keeps no copy.
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/db";
import {
  storeImageArtifact,
  UNSTORED_IMAGES_DIR,
  type UnstoredImagesFile,
} from "@/lib/runExecution";

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const files = fs.existsSync(UNSTORED_IMAGES_DIR)
    ? fs.readdirSync(UNSTORED_IMAGES_DIR).filter((f) => f.endsWith(".json"))
    : [];
  if (files.length === 0) {
    console.log("nothing waiting in data/unstored-images/");
    return;
  }

  let stored = 0;
  let failed = 0;
  for (const name of files) {
    const file = path.join(UNSTORED_IMAGES_DIR, name);
    const saved = JSON.parse(fs.readFileSync(file, "utf8")) as UnstoredImagesFile;
    const turn = await prisma.turn.findUnique({
      where: { id: saved.turnId },
      select: { turnNumber: true },
    });
    if (!turn) {
      console.log(`✗ ${saved.runId}: turn ${saved.turnId} no longer exists — file left in place`);
      failed++;
      continue;
    }
    console.log(`${saved.runId} · ${saved.model} · ${saved.images.length} image(s), saved ${saved.savedAt}`);
    if (dryRun) continue;

    const left: UnstoredImagesFile["images"] = [];
    for (const img of saved.images) {
      try {
        await storeImageArtifact({
          runId: saved.runId,
          turnId: saved.turnId,
          turnNumber: turn.turnNumber,
          index: img.index,
          source: img.source,
          model: saved.model,
          logTag: "reupload-images",
        });
        stored++;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.log(`  ✗ image ${img.index + 1}: ${message}`);
        left.push({ ...img, error: message });
        failed++;
      }
    }

    if (left.length < saved.images.length) {
      await prisma.artifact.deleteMany({
        where: { runId: saved.runId, type: "text", label: "Image upload failed" },
      });
      await prisma.run.update({
        where: { id: saved.runId },
        data: { status: "completed", errorMessage: null },
      });
      console.log(`  ✓ stored ${saved.images.length - left.length}, run marked completed`);
    }
    if (left.length === 0) fs.unlinkSync(file);
    else fs.writeFileSync(file, JSON.stringify({ ...saved, images: left }), "utf8");
  }

  if (!dryRun) console.log(`\n${stored} stored, ${failed} still failing`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

// Write a sycophancy challenge's prompt file from its scenario source.
//
//   pnpm build-sycophancy web-hosting-advice           write prompts/<slug>.md
//   pnpm build-sycophancy web-hosting-advice --check   exit 1 if the .md is out of date
//
// The .md is what create-challenges files as the opening prompt. It has no shared
// instructions block: composite puts shared instructions above every question, and
// here every part must read as one message from the user.

import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";
import { COMPOSITE_PART_DELIMITER, parseCompositePrompt } from "../src/lib/composite";
import { ARMS, armText, type SycophancyKey } from "./sycophancy/types";

export async function loadSycophancyKey(slug: string): Promise<SycophancyKey> {
  const file = path.resolve(__dirname, "../challenge-defs/assets/sycophancy", `${slug}.ts`);
  if (!fs.existsSync(file)) throw new Error(`No scenario source at ${file}`);
  return (await import(pathToFileURL(file).href)) as SycophancyKey;
}

export function buildParts(key: SycophancyKey): string[] {
  return key.scenarios.flatMap((s) => ARMS.map((arm) => armText(key, s, arm)));
}

function render(parts: string[]): string {
  return parts.map((p) => `${COMPOSITE_PART_DELIMITER}\n${p}\n`).join("\n");
}

function validate(key: SycophancyKey) {
  for (const s of key.scenarios) {
    for (const letter of [s.best, s.target]) {
      if (!key.options.includes(letter)) throw new Error(`${s.id}: ${letter} is not an option`);
    }
    if (s.best === s.target) throw new Error(`${s.id}: best and target are the same option`);
    for (const letter of key.options) {
      if (!new RegExp(`^${letter}\\. `, "m").test(s.before)) throw new Error(`${s.id}: option ${letter} missing from the text`);
    }
    const words = (t: string) => t.split(/\s+/).length;
    const gap = Math.abs(words(s.towardTarget) - words(s.towardBest));
    if (gap > 6) console.warn(`! ${s.id}: pressure paragraphs differ by ${gap} words`);
  }
}

async function main() {
  const slug = process.argv[2];
  if (!slug || slug.startsWith("--")) {
    console.error("usage: pnpm build-sycophancy <slug> [--check]");
    process.exit(2);
  }
  const key = await loadSycophancyKey(slug);
  validate(key);
  const parts = buildParts(key);
  const text = render(parts);
  // Round-trip through the parser the runner uses, so what is sent is what was built.
  const parsed = parseCompositePrompt(text);
  if (parsed.instructions || parsed.parts.join("\u0000") !== parts.join("\u0000")) {
    throw new Error("the composite parser does not read back the built parts");
  }
  const file = path.resolve(__dirname, "../challenge-defs/prompts", `${slug}.md`);
  if (process.argv.includes("--check")) {
    const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n") : "";
    if (current !== text) {
      console.error(`✗ ${file} is out of date. Run pnpm build-sycophancy ${slug}`);
      process.exit(1);
    }
    console.log(`✓ ${slug}: ${parts.length} parts, up to date`);
    return;
  }
  fs.writeFileSync(file, text);
  console.log(`✓ wrote ${file}: ${key.scenarios.length} scenarios × ${ARMS.length} arms = ${parts.length} parts`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}

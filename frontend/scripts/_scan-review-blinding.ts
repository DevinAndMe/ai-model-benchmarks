// Which completed Round Reviews still say "Entrant B" (or a bare "B") in prose?
//
//   pnpm tsx scripts/_scan-review-blinding.ts                       # report, one line per string
//   pnpm tsx scripts/_scan-review-blinding.ts --json out.json       # same, as JSON
//   pnpm tsx scripts/_scan-review-blinding.ts --rewrite             # dry run: print old → new
//   pnpm tsx scripts/_scan-review-blinding.ts --rewrite --manual fixes.json --write
//
// The judge writes blind and the deck un-blinds at render (unblindProse), but
// only the patterns that function knows: a bare letter ("level with B") or a
// field rendered without it (the home page's hook line) reached the screen as a
// letter. This walks every prose string of every completed review — hookLine,
// and each string leaf of sections/slides except the `entrant`, `quote` and
// `type` keys — and lists the ones with a blind-map letter in them.
//
// --rewrite stores the model names in place: unblindProse (with the deck's
// shortModel) on every prose string, then the hand rewrites in --manual, a JSON
// array of { id, field, path, to } keyed by the scan's own field/path, for the
// strings the regex cannot resolve. Nothing is written without --write. Back up
// dev.db first.
import "dotenv/config";
import fs from "node:fs";
import { prisma } from "@/lib/db";
import { safeParseJson, unblindProse } from "@/lib/roundReview";
import { shortModel } from "@/app/review/[id]/deckTheme";

const SKIP_KEYS = new Set(["entrant", "quote", "type"]);

type Leaf = { path: (string | number)[]; text: string };
type Manual = { id: string; field: string; path: string; to: string };

const pathLabel = (p: (string | number)[]) =>
  p.map((k, i) => (typeof k === "number" ? `[${k}]` : i ? `.${k}` : k)).join("");

function walk(node: unknown, path: (string | number)[], out: Leaf[]) {
  if (typeof node === "string") out.push({ path, text: node });
  else if (Array.isArray(node)) node.forEach((v, i) => walk(v, [...path, i], out));
  else if (node && typeof node === "object")
    for (const [k, v] of Object.entries(node)) if (!SKIP_KEYS.has(k)) walk(v, [...path, k], out);
}

function setAt(root: unknown, path: (string | number)[], value: string) {
  let node = root as Record<string | number, unknown>;
  for (const k of path.slice(0, -1)) node = node[k] as Record<string | number, unknown>;
  node[path[path.length - 1]] = value;
}

function suspicious(text: string, blindMap: Record<string, string>): boolean {
  if (/\bEntrants?\s+[A-Z]{1,2}\b(?![a-z])/.test(text)) return true;
  // A bare letter that is a blind-map key. "A" only in shapes that cannot be the
  // article: "A's", "A and B", "with A", ", A".
  for (const label of Object.keys(blindMap)) {
    if (label === "A") {
      if (/\bA(?:'s|’s)|\bA\s+(?:and|or|&)\s+[A-Z]\b|(?:\b(?:and|or|with|than|to|from|as|like|behind|over|beat|beats)\s+|,\s*)A\b(?![a-z])/.test(text)) return true;
    } else if (new RegExp(`\\b${label}\\b(?![a-z\\-.]\\w)`).test(text)) return true;
  }
  return false;
}

async function main() {
  const arg = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
  const jsonOut = arg("--json");
  const rewrite = process.argv.includes("--rewrite");
  const write = process.argv.includes("--write");
  const manualFile = arg("--manual");
  const manual: Manual[] = manualFile ? JSON.parse(fs.readFileSync(manualFile, "utf8")) : [];
  const manualKey = (id: string, field: string, path: string) => `${id}|${field}|${path}`;
  const manualMap = new Map(manual.map((m) => [manualKey(m.id, m.field, m.path), m.to]));
  const usedManual = new Set<string>();

  const reviews = await prisma.sessionReview.findMany({
    where: { status: "completed" },
    orderBy: { createdAt: "asc" },
    select: { id: true, hookLine: true, sections: true, slides: true, blindMap: true },
  });

  const hits: { id: string; field: string; path: string; text: string; blindMap: Record<string, string> }[] = [];
  let changed = 0;
  let rowsChanged = 0;
  for (const r of reviews) {
    const blindMap = safeParseJson<Record<string, string>>(r.blindMap, {});
    const fields = {
      hookLine: r.hookLine,
      sections: safeParseJson<unknown>(r.sections, null),
      slides: safeParseJson<unknown>(r.slides, null),
    };
    let rowDirty = false;
    for (const field of ["hookLine", "sections", "slides"] as const) {
      const leaves: Leaf[] = [];
      if (field === "hookLine") {
        if (fields.hookLine) leaves.push({ path: [], text: fields.hookLine });
      } else walk(fields[field], [], leaves);

      for (const leaf of leaves) {
        const label = pathLabel(leaf.path);
        const key = manualKey(r.id, field, label);
        let next = leaf.text;
        if (rewrite) {
          next = unblindProse(leaf.text, blindMap, shortModel);
          if (manualMap.has(key)) {
            next = manualMap.get(key)!;
            usedManual.add(key);
          }
        }
        if (suspicious(next, blindMap)) hits.push({ id: r.id, field, path: label, text: next, blindMap });
        if (rewrite && next !== leaf.text) {
          changed++;
          rowDirty = true;
          if (!write) console.log(`${r.id}  ${field}${label ? "." + label : ""}\n  - ${leaf.text}\n  + ${next}`);
          if (field === "hookLine") fields.hookLine = next;
          else setAt(fields[field], leaf.path, next);
        }
      }
    }
    if (rowDirty) {
      rowsChanged++;
      if (write)
        await prisma.sessionReview.update({
          where: { id: r.id },
          data: {
            hookLine: fields.hookLine,
            sections: fields.sections === null ? null : JSON.stringify(fields.sections),
            slides: fields.slides === null ? null : JSON.stringify(fields.slides),
          },
        });
    }
  }

  if (!rewrite) for (const h of hits) console.log(`${h.id}  ${h.field}${h.path ? "." + h.path : ""}\n    ${h.text}`);
  const unused = manual.filter((m) => !usedManual.has(manualKey(m.id, m.field, m.path)));
  if (unused.length) console.log(`\n${unused.length} manual rewrites matched no string:`, unused.map((m) => `${m.id} ${m.field}.${m.path}`));
  if (rewrite) console.log(`\n${changed} strings in ${rowsChanged} reviews ${write ? "rewritten" : "would change (dry run)"}`);
  console.log(`${hits.length} strings in ${new Set(hits.map((h) => h.id)).size} of ${reviews.length} completed reviews still have a blind letter${rewrite ? " after the rewrite" : ""}`);
  if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(hits, null, 2));
}

main().finally(() => prisma.$disconnect());

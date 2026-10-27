import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/db";
import { SUBJECTIVE_LABELS, subjectiveToNumeric, type SubjectiveLabel } from "@/lib/scoring";

// Write grades from data/grading/<slug>/grades.json onto the runs.
//
//   pnpm grade-apply <challenge-slug> [--dry-run] [--overwrite]
//
// grades.json is written by a Claude Code grading session (see
// .claude/skills/grade-round/SKILL.md) after it has read the evidence that
// `pnpm grade-capture` collected:
//
//   [{ "runId": "...", "model": "...", "label": "good", "notes": "..." }]
//
// The score is derived from the label on the app's own scale (lib/scoring.ts:
// excellent 95 … very bad 10), the same numbers a hand grade produces, so an
// automated grade and a hand grade sit on one scale.
//
// Every note is stored with AUTO_PREFIX, so an automated grade can always be
// told apart from a hand grade. A run that already carries a hand grade is left
// alone unless --overwrite is passed; an earlier automated grade is replaced.

const AUTO_PREFIX = "[Auto-graded by Claude Code from screenshots]";
type Grade = { runId: string; model: string; label: string; notes: string };

async function main() {
  const argv = process.argv.slice(2);
  const slug = argv.find((a) => !a.startsWith("--"));
  const dryRun = argv.includes("--dry-run");
  const overwrite = argv.includes("--overwrite");
  if (!slug) {
    console.error("usage: pnpm grade-apply <challenge-slug> [--dry-run] [--overwrite]");
    process.exit(2);
  }
  const file = path.resolve("data/grading", slug, "grades.json");
  const grades = JSON.parse(fs.readFileSync(file, "utf8")) as Grade[];

  for (const g of grades) {
    const problems: string[] = [];
    if (!SUBJECTIVE_LABELS.includes(g.label as SubjectiveLabel)) {
      problems.push(`label must be one of ${SUBJECTIVE_LABELS.join(", ")}`);
    }
    if (!g.notes?.trim()) problems.push("notes are empty");
    const run = await prisma.run.findUnique({
      where: { id: g.runId },
      select: { model: true, finalScore: true, scoreNotes: true, challenge: { select: { slug: true } } },
    });
    if (!run) problems.push("no such run");
    else {
      if (run.model !== g.model) problems.push(`run is ${run.model}, not ${g.model}`);
      if (run.challenge.slug !== slug) problems.push(`run belongs to ${run.challenge.slug}`);
    }
    if (problems.length) {
      console.log(`✗ ${g.model}: ${problems.join("; ")}`);
      continue;
    }
    const handGraded = run!.finalScore !== null && !(run!.scoreNotes ?? "").startsWith(AUTO_PREFIX);
    if (handGraded && !overwrite) {
      console.log(`= ${g.model}: has a hand grade (${run!.finalScore}), left alone — --overwrite to replace`);
      continue;
    }
    const score = subjectiveToNumeric(g.label as SubjectiveLabel);
    // Same label and notes already stored: leave the row, and its grading date, as it is.
    const storedBody = (run!.scoreNotes ?? "").split("\n").slice(2).join("\n").trim();
    if (!handGraded && run!.finalScore === score && storedBody === g.notes.trim()) {
      console.log(`= ${g.model}: unchanged (${score}, ${g.label})`);
      continue;
    }
    console.log(`${dryRun ? "would set" : "✓"} ${g.model}: ${score} (${g.label})${run!.finalScore !== null ? `, was ${run!.finalScore}` : ""}`);
    if (!dryRun) {
      await prisma.run.update({
        where: { id: g.runId },
        data: {
          finalScore: score,
          scoreLabel: g.label,
          scoreNotes: `${AUTO_PREFIX} ${new Date().toISOString().slice(0, 10)}\n\n${g.notes.trim()}`,
        },
      });
    }
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

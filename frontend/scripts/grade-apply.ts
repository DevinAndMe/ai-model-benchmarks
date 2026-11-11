import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/db";
import {
  SUBJECTIVE_LABELS,
  subjectiveToNumeric,
  numericToSubjective,
  AUTO_GRADE_PREFIX as AUTO_PREFIX,
  type SubjectiveLabel,
} from "@/lib/scoring";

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
// Since 2026-11-11 a row may instead carry two halves, `tech` (the scoring
// guide's checks and the bug scan) and `look` (what a viewer sees in the user's
// own window), each a label. The score is their 50:50 mean on that scale,
// rounded (bad 30 + very good 85 = 58), and `label` is whatever label that score
// falls under, so it is derived and may be left out. Both halves are written
// into the note's first line only; there is no column for them, so a hand
// grade set later in the grade window simply replaces the whole thing.
//
// Every note is stored with AUTO_PREFIX, so an automated grade can always be
// told apart from a hand grade. A run that already carries a hand grade is left
// alone unless --overwrite is passed; an earlier automated grade is replaced.

type Grade = { runId: string; model: string; label?: string; tech?: string; look?: string; notes: string };

const isLabel = (x: unknown): x is SubjectiveLabel => SUBJECTIVE_LABELS.includes(x as SubjectiveLabel);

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
    const halves = g.tech !== undefined || g.look !== undefined;
    let score = 0;
    if (halves) {
      if (!isLabel(g.tech) || !isLabel(g.look)) problems.push(`tech and look must both be one of ${SUBJECTIVE_LABELS.join(", ")}`);
      else {
        score = Math.round((subjectiveToNumeric(g.tech) + subjectiveToNumeric(g.look)) / 2);
        const derived = numericToSubjective(score);
        if (g.label && g.label !== derived) problems.push(`label says ${g.label}, but tech ${g.tech} + look ${g.look} = ${score}, which is ${derived}`);
        g.label = derived;
      }
    } else if (!isLabel(g.label)) {
      problems.push(`label must be one of ${SUBJECTIVE_LABELS.join(", ")}`);
    } else score = subjectiveToNumeric(g.label);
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
    // Same label and notes already stored: leave the row, and its grading date, as it is.
    const storedBody = (run!.scoreNotes ?? "").split("\n").slice(2).join("\n").trim();
    if (!handGraded && run!.finalScore === score && storedBody === g.notes.trim()) {
      console.log(`= ${g.model}: unchanged (${score}, ${g.label})`);
      continue;
    }
    console.log(
      `${dryRun ? "would set" : "✓"} ${g.model}: ${score} (${g.label})` +
        (halves ? ` = tech ${g.tech} + look ${g.look}` : "") +
        (run!.finalScore !== null ? `, was ${run!.finalScore}` : "")
    );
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

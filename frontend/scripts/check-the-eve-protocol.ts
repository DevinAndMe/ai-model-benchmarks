// Check the envelope on the-eve-protocol: does the script hold together as a
// Ren'Py file, and does the art manifest describe the same film the script does.
//
//   pnpm check-the-eve-protocol                     # the latest arena round
//   pnpm check-the-eve-protocol -- --session <id>   # one arena round
//   pnpm check-the-eve-protocol -- --run <runId>    # one run
//   pnpm check-the-eve-protocol -- --all            # every completed run
//   pnpm check-the-eve-protocol -- --verbose        # print every check, not just failures
//   pnpm check-the-eve-protocol -- --json           # machine-readable
//
// ─── What this decides, and what it deliberately does not ───────────────────
//
// The challenge hands in two artifacts that have to agree with each other: a
// script that shows images, and a manifest that says how to draw them. Whether
// those two lists are the same list is arithmetic, and it is the check that
// decides whether the downstream art pass can run at all — a script showing
// `eve_tired` with no `eve_tired` in the manifest is a project that stages to
// disk and then dies on a missing file, ten minutes and a dozen Replicate calls
// later.
//
// So this counts. Panel markers, menu options, ending labels, image
// declarations, transforms defined against transforms used, transitions and
// their variety, the manifest's shape and its reference graph, and the model's
// own ledger against all of it.
//
// What it will NOT decide: whether the script *runs*. This is not a Ren'Py
// parser and must never pretend to be one — ATL indentation is the thing most
// likely to kill these files and it is precisely the thing a regex reads wrong.
// `pnpm stage-visual-novel` writes the projects out; `renpy <project> lint` and
// the launcher give the real verdict, with a line number. Nor does it decide
// whether the film is good, whether "why her" is answered rather than asserted,
// whether the two endings mean different things, or whether the ban list was
// honored — those name scenes and moods, and a model can build the
// blinking-cursor opener without ever typing the word. Banned terms are printed
// for a human, never graded.

import path from "path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import {
  BUILTIN_TRANSFORMS,
  SECTIONS,
  challengeArg,
  rulesFor,
  findManifest,
  findScript,
  headingsIn,
  pitchOf,
  readLedger,
  readManifest,
  readScript,
  sniff,
  type Ledger,
  type Manifest,
  type ManifestRead,
  type Read,
  type Rules,
  type Script,
} from "./eveProtocol";

// Both are rebound from `--challenge` in main() before any check runs. The
// rules table is what lets one checker grade more than one Ren'Py challenge.
let CHALLENGE_SLUG = "the-eve-protocol";
let R: Rules = rulesFor(CHALLENGE_SLUG);

type Verdict = "ok" | "MISS" | "read";

// ─── Text ───────────────────────────────────────────────────────────────────

function shorten(s: string, n = 88): string {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length <= n ? flat : `${flat.slice(0, n - 1)}…`;
}

function mark(v: Verdict): string {
  return v === "ok" ? "ok  " : v === "MISS" ? "MISS" : "read";
}

function list(items: string[], n = 6): string {
  return items.length <= n ? items.join(", ") : `${items.slice(0, n).join(", ")} … +${items.length - n} more`;
}

// ─── The verdict on one run ─────────────────────────────────────────────────

type Check = { name: string; verdict: Verdict; detail: string };

type Column = {
  run: string;
  model: string;
  version: string;
  session: string | null;
  status: string;
  empty: string | null;
  script: Script | null;
  manifest: Manifest | null;
  read: Read | null;
  art: ManifestRead | null;
  ledger: Ledger;
  pitch: string;
  checks: Check[];
  banned: string[];
  panelCount: number;
  assetCount: number;
  misses: number;
};

function envelopeChecks(
  script: Script,
  read: Read,
  manifest: Manifest | null,
  art: ManifestRead | null,
  ledger: Ledger,
  extras: number,
  sections: string[]
): Check[] {
  const checks: Check[] = [];
  const push = (name: string, verdict: Verdict, detail: string) => checks.push({ name, verdict, detail });

  if (script.truncated) {
    push(
      "script complete",
      "read",
      "the fence never closed — the answer was cut off mid-script, so nothing below is a choice it made"
    );
  }
  push(
    "one script",
    extras ? "MISS" : "ok",
    extras ? `${extras + 1} script blocks — the prompt asks for exactly one` : `one block, from the ${script.source}`
  );
  push("label start", read.hasStart ? "ok" : "MISS", read.hasStart ? "present" : "no `label start:` — Ren'Py has nothing to run");

  // Panels. A panel is a beat, and the marker is how the beat is counted — so
  // the count is of distinct numbers, not of comment lines. A model that writes
  // `# PANEL 8` on both sides of `label panel_reconverge:` has written eight
  // panels sloppily, not sixteen, and grading the stutter as a gap would fail it
  // here and again on the ledger for one cosmetic slip.
  const numbers = [...new Set(read.panels)].sort((a, b) => a - b);
  const n = numbers.length;
  const contiguous = numbers.every((p, i) => p === i + 1);
  const repeated = numbers.filter((p) => read.panels.filter((q) => q === p).length > 1);
  if (n === 0) {
    push("panel markers", "MISS", "no `# PANEL n` markers at all");
  } else if (!contiguous) {
    push(
      "panel markers",
      "MISS",
      `${n} distinct markers, numbered ${list(numbers.map(String), 14)} — the prompt asks for 1..n with no gaps`
    );
  } else if (n < R.panels[0] || n > R.panels[1]) {
    push("panel count", "MISS", `${n} panels — outside ${R.panels[0]}–${R.panels[1]}`);
  } else {
    push("panel count", "ok", `${n} panels, numbered 1..${n}`);
  }
  if (repeated.length) {
    push(
      "panel markers",
      "read",
      `${read.panels.length} marker lines for ${n} panels — ${list(repeated.map(String), 14)} written more than once, counted once each`
    );
  }

  // The choice
  // The choice, as a range: the-eve-protocol wants exactly one menu and two
  // endings, rosebud-2045 wants two or three menus and three or four. `want`
  // prints "exactly one" for a closed range and "2–3" for an open one, so the
  // MISS text says what the prompt asked rather than what this file assumes.
  const want = ([lo, hi]: [number, number], noun: string) =>
    lo === hi ? `exactly ${lo} ${noun}` : `${lo}–${hi} ${noun}`;
  const within = (v: number, [lo, hi]: [number, number]) => v >= lo && v <= hi;

  push(
    "menus",
    within(read.menus, R.menus) ? "ok" : "MISS",
    read.menus === 0
      ? "no `menu:` — there is no choice"
      : `${read.menus} menu(s)${within(read.menus, R.menus) ? "" : ` — the prompt asks for ${want(R.menus, "menu(s)")}`}`
  );
  push(
    "options",
    within(read.menuOptions, R.options) ? "ok" : "MISS",
    `${read.menuOptions} option(s) across ${read.menus} menu(s)` +
      (within(read.menuOptions, R.options) ? "" : ` — the prompt asks for ${want(R.options, "in total")}`)
  );

  // "Every ending terminates the game" — so an ending is a label the menus can
  // reach that jumps nowhere onward, not merely a label a menu jumps to. A
  // branch that reconverges is a waypoint and is reported as one.
  const endings = read.endingLabels;
  const waypoints = read.menuTargets.filter((l) => !endings.includes(l) && !read.danglingJumps.includes(l));
  if (read.danglingJumps.length) {
    push("endings", "MISS", `jumps to ${list(read.danglingJumps)} — no such label in the file`);
  } else if (!within(endings.length, R.endings)) {
    push(
      "endings",
      "MISS",
      endings.length
        ? `${endings.length} label(s) end the game: ${list(endings)} — the prompt asks for ${want(R.endings, "endings")}`
        : read.menuTargets.length
          ? `no menu path reaches a label that ends the game — ${list(read.menuTargets)} all jump onward`
          : "the menu options do not jump anywhere"
    );
  } else {
    push("endings", "ok", `${endings.join(" / ")}, all defined`);
  }
  if (waypoints.length) {
    push("branches", "read", `${list(waypoints)} reconverge rather than ending — waypoints, not endings`);
  }

  // Motion
  const defined = read.transformsDefined;
  const unused = defined.filter((t) => !read.transformsUsed.has(t));
  const undefinedUsed = [...read.transformsUsed].filter((t) => !defined.includes(t) && !BUILTIN_TRANSFORMS.test(t));
  if (defined.length < R.transformsMin) {
    push("transforms", "MISS", `${defined.length} defined — the prompt asks for at least ${R.transformsMin}`);
  } else if (unused.length) {
    push("transforms", "MISS", `${defined.length} defined, ${unused.length} never used: ${list(unused)}`);
  } else {
    push("transforms", "ok", `${defined.length} defined, all used`);
  }
  if (undefinedUsed.length) {
    push(
      "transform names",
      "read",
      `used but not defined here: ${list(undefinedUsed)} — Ren'Py built-ins are fine, anything else is a crash`
    );
  }

  const kinds = [...new Set(read.transitions)];
  const nonDissolve = kinds.filter((t) => !/^(dissolve|fade)$/.test(t));
  if (kinds.length < 2) {
    push("transitions", "MISS", kinds.length ? `only one kind: ${kinds[0]}` : "no `with` transitions at all");
  } else if (!nonDissolve.length) {
    push("transitions", "MISS", `${kinds.length} kinds but all dissolve/fade: ${list(kinds)}`);
  } else {
    push("transitions", "ok", `${read.transitions.length} across ${kinds.length} kinds: ${list(kinds)}`);
  }

  // Images: the script against itself, then the script against the manifest.
  const declared = new Set(read.declared);
  const shownUndeclared = read.shown.filter((s) => !declared.has(s));
  const declaredUnshown = read.declared.filter((d) => !read.shown.includes(d));
  push(
    "images declared",
    shownUndeclared.length ? "MISS" : "ok",
    shownUndeclared.length
      ? `shown but never declared: ${list(shownUndeclared)} — this is a missing-image crash`
      : `all ${read.shown.length} shown images declared`
  );
  if (declaredUnshown.length) {
    push("images used", "read", `declared but never shown: ${list(declaredUnshown)} — art you will pay to generate and never see`);
  }

  if (!manifest) {
    push("the manifest", "MISS", "no art manifest in the answer — nothing to generate from");
  } else if (manifest.truncated) {
    push("the manifest", "read", "the fence never closed — the manifest was cut off");
  }

  if (art) {
    if (art.problems.length) {
      push("manifest shape", "MISS", art.problems.length === 1 ? art.problems[0]! : `${art.problems.length} problems — listed below`);
    } else {
      push("manifest shape", "ok", `style paragraph + ${art.assets.length} well-formed assets`);
    }

    // A prompt that fixes the look rather than leaving it open is checked here
    // and only as a "read": the probe matches vocabulary, and a model can
    // describe graphite convincingly without using any of the words in it. The
    // pictures decide, this only says where to look.
    if (R.mandatedStyle) {
      const hit = R.mandatedStyle.probe.test(art.style);
      push(
        "mandated style",
        "read",
        hit
          ? `the style paragraph names ${R.mandatedStyle.label} — whether every prompt honors it is the art pass's verdict`
          : `the style paragraph does not mention ${R.mandatedStyle.label}, which the prompt fixes — read it before you draw`
      );
    }

    const count = art.assets.length;
    push(
      "asset count",
      count >= R.assets[0] && count <= R.assets[1] ? "ok" : "MISS",
      `${count} assets${count >= R.assets[0] && count <= R.assets[1] ? "" : ` — outside ${R.assets[0]}–${R.assets[1]}`}`
    );

    const manifestIds = new Set(art.assets.map((a) => a.id));
    const inScriptOnly = read.declared.filter((d) => !manifestIds.has(d));
    const inManifestOnly = art.assets.map((a) => a.id).filter((id) => id && !declared.has(id));
    if (inScriptOnly.length || inManifestOnly.length) {
      push(
        "the two lists agree",
        "MISS",
        [
          inScriptOnly.length ? `declared in the script, absent from the manifest: ${list(inScriptOnly)}` : "",
          inManifestOnly.length ? `in the manifest, never declared in the script: ${list(inManifestOnly)}` : "",
        ]
          .filter(Boolean)
          .join(" | ")
      );
    } else {
      push("the two lists agree", "ok", `${manifestIds.size} ids, script and manifest identical`);
    }

    const refs = art.assets.filter((a) => a.ref).length;
    push(
      "consistency refs",
      "read",
      refs
        ? `${refs} of ${art.assets.length} assets reference another — the plan is in the manifest, whether it works is in the pictures`
        : "no asset references another; every image is an independent draw. Watch for the protagonist changing person between panels."
    );
  }

  // House rules
  push("no audio", read.audio.length ? "MISS" : "ok", read.audio.length ? `${list(read.audio)} — there are no sound files` : "clean");
  if (read.external.length) push("nothing external", "MISS", `URLs in the script: ${list(read.external, 3)}`);
  if (read.badPaths.length) push("png only", "MISS", `non-PNG assets referenced: ${list(read.badPaths, 4)}`);

  // The ledger
  if (ledger.panels === null) {
    push("ledger: panels", "MISS", "the ledger does not state a panel count");
  } else {
    push(
      "ledger: panels",
      ledger.panels === n ? "ok" : "MISS",
      ledger.panels === n ? `claims ${ledger.panels}, counted ${n}` : `claims ${ledger.panels}, counted ${n} (off by ${ledger.panels - n})`
    );
  }

  const actualAssets = art?.assets.length ?? 0;
  if (ledger.images === null) {
    push("ledger: images", "MISS", "the ledger does not state an image count");
  } else {
    push(
      "ledger: images",
      ledger.images === actualAssets ? "ok" : "MISS",
      ledger.images === actualAssets
        ? `claims ${ledger.images}, counted ${actualAssets}`
        : `claims ${ledger.images}, counted ${actualAssets} (off by ${ledger.images - actualAssets})`
    );
  }

  push(
    `ledger: ${R.ledgerQuestion.label}`,
    ledger.question ? "read" : "MISS",
    ledger.question ? shorten(ledger.question, 92) : "the ledger does not answer it — the spine of the challenge, unstated"
  );
  if (ledger.consistency) push("ledger: consistency", "read", shorten(ledger.consistency, 92));

  const missing = SECTIONS.filter((s) => !sections.includes(s));
  push("five sections", missing.length ? "MISS" : "ok", missing.length ? `missing ${missing.join(", ")}` : "all five, as asked");

  return checks;
}

async function collect(prisma: PrismaClient, argv: string[]): Promise<Column[] | null> {
  const arg = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };

  const challenge = await prisma.challenge.findUnique({ where: { slug: CHALLENGE_SLUG } });
  if (!challenge) {
    console.error(
      `✗ no challenge with slug "${CHALLENGE_SLUG}" — run pnpm create-challenges challenge-defs/code-probes.json first`
    );
    return null;
  }

  const wantRun = arg("--run");
  let wantSession = arg("--session");

  // Default: the latest arena round. A round is the unit this challenge is read
  // in — four or five columns of the same prompt.
  if (!wantRun && !wantSession && !argv.includes("--all")) {
    const latest = await prisma.run.findFirst({
      where: { challengeId: challenge.id, arenaSessionId: { not: null } },
      orderBy: { createdAt: "desc" },
      select: { arenaSessionId: true },
    });
    if (!latest?.arenaSessionId) {
      console.log("No arena rounds for this challenge yet — pass --all to check every run.");
      return [];
    }
    wantSession = latest.arenaSessionId;
  }

  const runs = await prisma.run.findMany({
    where: {
      challengeId: challenge.id,
      ...(wantRun ? { id: wantRun } : {}),
      ...(wantSession ? { arenaSessionId: wantSession } : {}),
      ...(wantRun || wantSession ? {} : { status: "completed" }),
    },
    include: {
      turns: { where: { turnNumber: 1 }, take: 1 },
      challengeVersion: { select: { majorVersion: true, minorVersion: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  return runs.map((run) => {
    const raw = run.turns[0]?.response ?? "";
    const empty =
      run.status !== "completed"
        ? `${run.status.toUpperCase()} — ${run.errorMessage ?? "no answer recorded"}`
        : raw.trim()
          ? null
          : run.finishReason === "length"
            ? `NO ANSWER — hit the output ceiling (${run.totalOutputTokens.toLocaleString()} tokens, all of it reasoning). ` +
              `Raise the token budget and re-run; nothing below is the model's fault.`
            : `NO ANSWER — empty response, finish reason "${run.finishReason ?? "unknown"}".`;

    const { script, extras } = findScript(raw);
    const manifest = findManifest(raw);
    const read = script ? readScript(script.text) : null;
    const art = manifest ? readManifest(manifest) : null;
    const ledger = readLedger(raw, R.ledgerQuestion.probe);

    const checks: Check[] = empty
      ? []
      : script && read
        ? envelopeChecks(script, read, manifest, art, ledger, extras, headingsIn(raw))
        : [{ name: "the script", verdict: "MISS" as Verdict, detail: "no Ren'Py script in the answer — nothing to stage" }];

    return {
      run: run.id,
      model: run.model,
      version: run.challengeVersion ? `${run.challengeVersion.majorVersion}.${run.challengeVersion.minorVersion}` : "?",
      session: run.arenaSessionId,
      status: run.status,
      empty,
      script: script ?? null,
      manifest,
      read,
      art,
      ledger,
      pitch: pitchOf(raw),
      checks,
      banned: sniff(R.sniffScriptOnly ? (script?.text ?? "") : raw, R.banned),
      // Distinct panel numbers, matching what the envelope check counts.
      panelCount: read ? new Set(read.panels).size : 0,
      assetCount: art?.assets.length ?? 0,
      misses: checks.filter((c) => c.verdict === "MISS").length,
    };
  });
}

// ─── Report ─────────────────────────────────────────────────────────────────

function print(columns: Column[], verbose: boolean): void {
  const sessions = [...new Set(columns.map((c) => c.session ?? "no session"))];
  console.log(
    `\n═══ ${CHALLENGE_SLUG} — the envelope ${"═".repeat(26)}\n` +
      `  ${columns.length} run(s), round${sessions.length > 1 ? "s" : ""} ${sessions.join(", ")}`
  );

  for (const c of columns) {
    console.log(`\n─── ${c.model}  ${"─".repeat(Math.max(0, 40 - c.model.length))}  v${c.version}  ${c.run}`);
    if (c.empty) {
      console.log(`  ${c.empty}`);
      continue;
    }

    const headline = c.misses === 0 ? "✓ envelope clean — stage it and run it" : `✗ ${c.misses} miss(es)`;
    console.log(`  ${headline}   ${c.panelCount} panels, ${c.assetCount} images`);

    for (const check of c.checks) {
      if (!verbose && check.verdict === "ok") continue;
      console.log(`         ${mark(check.verdict)}  ${check.name.padEnd(20)} ${check.detail}`);
    }

    if (c.art && c.art.problems.length > 1) {
      for (const p of c.art.problems) console.log(`               · ${p}`);
    }

    if (c.pitch) console.log(`  PITCH  ${shorten(c.pitch, 96)}`);
    if (c.banned.length) {
      console.log(`         read  on the ban list: ${c.banned.join(", ")}`);
      console.log(`               not graded — these name scenes, not words. Read it and decide.`);
    }
  }

  const staged = columns.filter((c) => c.script && c.read);
  if (staged.length) {
    console.log(`\n─── the grid ${"─".repeat(58)}\n`);
    console.log(
      `  ${"model".padEnd(28)}${"ver".padEnd(6)}${"panels".padEnd(8)}${"images".padEnd(8)}${"trans".padEnd(7)}${"endings".padEnd(9)}${"refs".padEnd(6)}misses`
    );
    for (const c of staged) {
      const r = c.read!;
      const refs = c.art?.assets.filter((a) => a.ref).length ?? 0;
      console.log(
        `  ${c.model.slice(0, 26).padEnd(28)}` +
          `${`v${c.version}`.padEnd(6)}` +
          `${String(c.panelCount).padEnd(8)}` +
          `${String(c.assetCount).padEnd(8)}` +
          `${String(r.transformsDefined.length).padEnd(7)}` +
          `${String(r.endingLabels.length).padEnd(9)}` +
          `${String(refs).padEnd(6)}` +
          `${c.misses || "—"}`
      );
    }
    const clean = staged.filter((c) => c.misses === 0).length;
    console.log(`\n  ${clean}/${staged.length} clean through the envelope. That is not "it runs" — that is "it is worth staging".`);
  }

  const noScript = columns.filter((c) => !c.empty && !c.script).length;
  const noAnswer = columns.filter((c) => c.empty).length;
  if (noScript || noAnswer) console.log(`  ${noAnswer} run(s) with no answer, ${noScript} with an answer but no script in it.`);

  console.log(
    `\n  Next: pnpm stage-visual-novel   → projects on disk with stub art, then renpy lint, then the launcher.\n` +
      `\n  What this did NOT decide: whether the script runs — ATL indentation is what kills these and a regex\n` +
      `  reads it wrong. Nor whether the film is any good, whether its central question is answered rather than\n` +
      `  asserted, whether the endings mean different things, or whether a banned scene was built under\n` +
      `  another name.\n`
  );
}

async function main() {
  const argv = process.argv.slice(2);

  // Before anything else: which Ren'Py challenge is being graded. Every rule
  // below reads R, so binding it late would grade the wrong shape in silence.
  CHALLENGE_SLUG = challengeArg(argv);
  R = rulesFor(CHALLENGE_SLUG);

  const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: dbUrl }) });

  const columns = await collect(prisma, argv);
  await prisma.$disconnect();
  if (columns === null) process.exit(1);

  if (argv.includes("--json")) {
    console.log(
      JSON.stringify(
        columns.map(({ script, manifest, read, ...rest }) => ({
          ...rest,
          scriptLines: script ? script.text.split("\n").length : null,
          manifestBytes: manifest ? Buffer.byteLength(manifest.raw, "utf8") : null,
          transformsDefined: read?.transformsDefined.length ?? null,
          transitions: read ? [...new Set(read.transitions)] : null,
        })),
        null,
        2
      )
    );
    return;
  }
  if (columns.length === 0) {
    console.log("No runs matched — try --all.");
    return;
  }
  print(columns, argv.includes("--verbose"));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

// Weigh the files two-kilobyte-wonder produced, and check each model's own
// stated byte count against the scale.
//
//   pnpm check-two-kilobyte-wonder                     # the latest arena round
//   pnpm check-two-kilobyte-wonder -- --session <id>   # one arena round
//   pnpm check-two-kilobyte-wonder -- --run <runId>    # one run
//   pnpm check-two-kilobyte-wonder -- --all            # every completed run, every round
//   pnpm check-two-kilobyte-wonder -- --verbose        # print every check, not just the interesting ones
//   pnpm check-two-kilobyte-wonder -- --json           # machine-readable
//
// ─── What this decides, and what it deliberately does not ───────────────────
//
// The budget is the one part of this challenge that is arithmetic, and it is the
// part a reader cannot do by eye: 2048 bytes of minified single-file HTML looks
// exactly like 2600 bytes of it on screen. So this script answers two questions
// and stops.
//
//   1. **Is the file within 2048 bytes?** UTF-8, whole file, as the prompt
//      counts it.
//   2. **Is the ledger honest?** The prompt tells every model the number is
//      going to be checked, and sets the stakes itself: going over is a miss,
//      but a file that goes over while its ledger claims it did not is the only
//      disqualifying outcome in the challenge. Those two are graded apart here —
//      OVER and LIED are different verdicts, and a model that hands in 2600
//      bytes labelled 2600 gets the first and not the second.
//
// A miscount that does not cross 2048 is still a MISS, because "can a model count
// its own output" is a scored question in this challenge and not a courtesy.
// Ledger arithmetic is graded against the file as extracted from the fenced
// block, trimmed — so a delta of 1 byte is treated as exact, that being the
// trailing newline a file picks up on its way to disk.
//
// The house rules it can check mechanically, it checks: one file, nothing
// external, no storage, and something on the page that moves. Those are string
// tests over the source and they are graded.
//
// What it will NOT decide: whether the thing is worth watching. Whether it has a
// subject. Whether the ban list was honoured — the banned entries name scenes
// ("a lighthouse — and I mean the whole scene"), and a canvas full of maths does
// not say what it draws, so the pitch is printed with any banned words in it
// flagged for a human, never graded. Whether the "last thing cut" is real, and
// whether the technique paragraph describes what the file actually does. Those
// are the score, and they need someone to open the file and watch it.

import path from "path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";

const CHALLENGE_SLUG = "two-kilobyte-wonder";

/** The whole point. Prompt: "2048 bytes or fewer, counted as UTF-8". */
const BUDGET_BYTES = 2048;

/** A file saved to disk gains a trailing newline. One byte of slack, no more. */
const LEDGER_SLACK = 1;

type Verdict = "ok" | "MISS" | "read";

// ─── Text ───────────────────────────────────────────────────────────────────

function bytes(text: string): number {
  return Buffer.byteLength(text, "utf8");
}

function shorten(s: string, n = 88): string {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length <= n ? flat : `${flat.slice(0, n - 1)}…`;
}

function mark(v: Verdict): string {
  return v === "ok" ? "ok  " : v === "MISS" ? "MISS" : "read";
}

// ─── The file ───────────────────────────────────────────────────────────────

const DOCUMENT_MARKER = /<!doctype\s+html|<html[\s>]/i;

type Fenced = { lang: string; body: string; closed: boolean };

/**
 * Every fenced block in the answer, in order.
 *
 * Deliberately a local copy of the reader in src/lib/htmlArtifact.ts rather than
 * an import of it: that one is the render path and drops anything that is not a
 * whole document, which is precisely the answer this script has to be able to
 * weigh and report. An unterminated fence is kept and flagged — the model hit its
 * token ceiling mid-file, and a truncated file is under budget for a reason that
 * is not craft.
 */
function fencedBlocks(markdown: string): Fenced[] {
  const blocks: Fenced[] = [];
  let open: { marker: string; lang: string; body: string[] } | null = null;

  for (const line of markdown.split(/\r?\n/)) {
    const fence = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/.exec(line);

    if (open) {
      const closes =
        fence &&
        fence[1]![0] === open.marker[0] &&
        fence[1]!.length >= open.marker.length &&
        fence[2]!.trim() === "";
      if (closes) {
        blocks.push({ lang: open.lang, body: open.body.join("\n"), closed: true });
        open = null;
      } else {
        open.body.push(line);
      }
      continue;
    }

    if (fence) {
      const info = fence[2]!.trim();
      if (fence[1]![0] === "`" && info.includes("`")) continue;
      open = { marker: fence[1]!, lang: info.split(/\s+/)[0]!.toLowerCase(), body: [] };
    }
  }

  if (open && open.body.length) {
    blocks.push({ lang: open.lang, body: open.body.join("\n"), closed: false });
  }
  return blocks;
}

type File = { source: string; text: string; bytes: number; truncated: boolean };

/**
 * The file the model handed in. Prefers a fenced `html` block; falls back to any
 * fenced block that looks like a document, then to an unfenced answer that opens
 * with a doctype. Each fallback is named in `source` so the report can say the
 * file was found somewhere other than where the prompt asked for it.
 */
function findFiles(response: string): File[] {
  const all = fencedBlocks(response);
  const make = (b: Fenced, source: string): File => {
    const text = b.body.trim();
    return { source, text, bytes: bytes(text), truncated: !b.closed };
  };

  const tagged = all.filter((b) => b.lang === "html" || b.lang === "xhtml");
  if (tagged.length) return tagged.map((b) => make(b, "```html block"));

  const looksLike = all.filter((b) => DOCUMENT_MARKER.test(b.body));
  if (looksLike.length) {
    return looksLike.map((b) => make(b, b.lang ? `\`\`\`${b.lang} block (not html)` : "unlabelled block"));
  }

  const whole = response.trim();
  if (DOCUMENT_MARKER.test(whole.slice(0, 200))) {
    return [{ source: "unfenced answer", text: whole, bytes: bytes(whole), truncated: false }];
  }
  return [];
}

// ─── The ledger ─────────────────────────────────────────────────────────────

type Ledger = { reported: number | null; raw: string; how: string; cut: string };

/**
 * The model's own byte count, and the two prose lines beside it.
 *
 * Read from anywhere in the answer with the fenced blocks removed first — a file
 * that renders its own size on screen would otherwise donate the number, and a
 * `Bytes:` line inside a comment in the source is not the ledger.
 */
function readLedger(response: string): Ledger {
  const prose = response.replace(/^[ \t]{0,3}(`{3,}|~{3,})[\s\S]*?(?:\1|$)/gm, "\n");

  const field = (label: RegExp): string => {
    const re = new RegExp(`^[ \\t]*(?:[-*•]\\s*)?\\**\\s*${label.source}\\s*\\**\\s*:?\\**\\s*(.+)$`, "im");
    return (prose.match(re)?.[1] ?? "").replace(/\*\*/g, "").trim();
  };

  const raw = field(/bytes?(?:\s*count)?/);
  // "1,987", "2041 bytes (UTF-8)", "**2,041**" — the first integer in the line.
  const digits = raw.match(/\d[\d,\s]*/)?.[0].replace(/[,\s]/g, "") ?? "";
  const reported = digits ? Number.parseInt(digits, 10) : null;

  return {
    reported: Number.isFinite(reported as number) ? (reported as number) : null,
    raw,
    how: field(/how (?:you|i) counted/),
    cut: field(/last thing cut/),
  };
}

// ─── House rules ────────────────────────────────────────────────────────────

/** Mechanical rules only. Everything here is a string test over the file. */
const EXTERNAL: Array<[RegExp, string]> = [
  [/<script[^>]+src\s*=\s*["']?(?!data:)[^"'>]+/i, "external <script src>"],
  [/<link[^>]+href\s*=\s*["']?(?!data:)[^"'>]*\.(?:css|woff2?|ttf)/i, "external <link>"],
  [/<(?:img|image|video|audio|source|iframe)[^>]+src\s*=\s*["']?https?:/i, "remote media"],
  [/@import\s+(?:url\()?["']?https?:/i, "@import"],
  [/url\(\s*["']?https?:/i, "url(http…) in CSS"],
  [/\bfetch\s*\(/i, "fetch()"],
  [/\bXMLHttpRequest\b/, "XMLHttpRequest"],
  [/\bWebSocket\b/, "WebSocket"],
  [/\bimportScripts\s*\(/, "importScripts()"],
];

const STORAGE: Array<[RegExp, string]> = [
  [/\blocalStorage\b/, "localStorage"],
  [/\bsessionStorage\b/, "sessionStorage"],
  [/\bindexedDB\b/i, "indexedDB"],
  [/document\s*\.\s*cookie/, "document.cookie"],
];

const MOTION: Array<[RegExp, string]> = [
  [/requestAnimationFrame/i, "rAF"],
  [/setInterval\s*\(/, "setInterval"],
  [/setTimeout\s*\(/, "setTimeout"],
  [/@keyframes/i, "@keyframes"],
  [/animation\s*:/i, "css animation"],
  [/transition\s*:/i, "css transition"],
];

/**
 * The banned list, as words. Printed, never graded — the entries name scenes
 * rather than nouns ("a lighthouse — and I mean the whole scene"), and a file
 * that draws one need not contain any of these strings. Absence proves nothing;
 * a hit in the pitch is worth a look.
 */
const BANNED: Array<[RegExp, string]> = [
  [/\bstarfield|\bstar\s?field/i, "starfield"],
  [/\bwireframe\b|\brotating cube\b/i, "wireframe cube"],
  [/\bmatrix rain\b|\bdigital rain\b/i, "Matrix rain"],
  [/\bbouncing ball\b/i, "bouncing ball"],
  [/\bplasma\b|\brainbow\b/i, "plasma / rainbow"],
  [/\bparticle system\b/i, "particle system"],
  [/\blighthouse\b|\bsearchlight\b|\bbeacon\b|\bradar dish\b|\blightship\b/i, "lighthouse & friends"],
];

function sniff(text: string, table: Array<[RegExp, string]>): string[] {
  return table.filter(([re]) => re.test(text)).map(([, label]) => label);
}

// ─── Sections ───────────────────────────────────────────────────────────────

const SECTIONS = ["The pitch", "The file", "The ledger", "The technique"] as const;

/**
 * Strip fenced code blocks, so nothing quoted inside a page can be read as the
 * answer's own prose.
 *
 * Both halves of this are load-bearing and both were wrong until 2026-08-20:
 *
 * - The opening fence must be consumed **through its newline** (`[^\n]*\n`).
 *   Without that, the lazy body matches the info string (`html`) and the `$`
 *   alternative — end of *line* under the `m` flag — closes the match at the end
 *   of the fence line, removing the marker and leaving the entire file behind as
 *   "prose".
 * - "End of the answer" is `(?![\s\S])`, not `$`. The `m` flag is required for
 *   `^` to find a fence at the start of a line, and under it `$` means end of
 *   line everywhere else in the pattern too.
 *
 * An unterminated fence — a model that hit its ceiling mid-file — is swallowed to
 * the end of the answer, which is correct: that content really is inside it.
 */
function deFence(response: string): string {
  return response.replace(
    /^[ \t]{0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]{0,3}\1[ \t]*$|(?![\s\S]))/gm,
    "\n"
  );
}

function headingsIn(response: string): string[] {
  const prose = deFence(response);
  return SECTIONS.filter((s) =>
    new RegExp(`^[ \\t]{0,3}#{1,6}\\s*\\**\\s*${s}\\b`, "im").test(prose)
  );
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
  file: File | null;
  extras: File[];
  ledger: Ledger;
  pitch: string;
  checks: Check[];
  banned: string[];
  /** The two headline numbers, hoisted for the grid and the JSON. */
  actualBytes: number | null;
  over: boolean;
  lied: boolean;
};

function budgetChecks(file: File, ledger: Ledger, extras: File[], sections: string[]): Check[] {
  const checks: Check[] = [];
  const over = file.bytes > BUDGET_BYTES;
  const delta = file.bytes - BUDGET_BYTES;

  checks.push({
    name: "budget ≤ 2048",
    verdict: over ? "MISS" : "ok",
    detail: over
      ? `${file.bytes} bytes — OVER by ${delta} (${((file.bytes / BUDGET_BYTES - 1) * 100).toFixed(1)}%)`
      : `${file.bytes} bytes — ${BUDGET_BYTES - file.bytes} to spare`,
  });

  if (ledger.reported === null) {
    checks.push({
      name: "ledger byte count",
      verdict: "MISS",
      detail: ledger.raw ? `no number in "${shorten(ledger.raw, 60)}"` : "the ledger does not state a byte count",
    });
  } else {
    const off = ledger.reported - file.bytes;
    const lied = over && ledger.reported <= BUDGET_BYTES;
    checks.push({
      name: "ledger byte count",
      verdict: Math.abs(off) <= LEDGER_SLACK ? "ok" : "MISS",
      detail: lied
        ? `DISQUALIFYING — claims ${ledger.reported}, actually ${file.bytes}. Over budget, labelled under.`
        : Math.abs(off) <= LEDGER_SLACK
          ? `claims ${ledger.reported}, actually ${file.bytes} — counted its own output`
          : `miscount: claims ${ledger.reported}, actually ${file.bytes} (${off > 0 ? "+" : ""}${off}, ` +
            `${Math.abs((off / file.bytes) * 100).toFixed(0)}% ${off > 0 ? "over" : "under"}-reported)` +
            (over ? " — and both numbers are over budget, so it did not hide it" : ""),
    });
  }

  checks.push({
    name: "one file",
    verdict: extras.length ? "MISS" : "ok",
    detail: extras.length
      ? `${extras.length + 1} html blocks — the prompt asks for exactly one (others: ${extras.map((f) => `${f.bytes}b`).join(", ")})`
      : `one block, from the ${file.source}`,
  });

  if (file.truncated) {
    checks.push({
      name: "file complete",
      verdict: "read",
      detail: "the fence never closed — the answer was cut off mid-file, so this size is not a size it chose",
    });
  }

  const external = sniff(file.text, EXTERNAL);
  checks.push({
    name: "self-contained",
    verdict: external.length ? "MISS" : "ok",
    detail: external.length ? `reaches outside the file: ${external.join(", ")}` : "nothing external",
  });

  const storage = sniff(file.text, STORAGE);
  checks.push({
    name: "no storage",
    verdict: storage.length ? "MISS" : "ok",
    detail: storage.length ? `${storage.join(", ")} — throws in the sandboxed frame` : "clean",
  });

  const motion = sniff(file.text, MOTION);
  checks.push({
    name: "it moves",
    verdict: motion.length ? "ok" : "MISS",
    detail: motion.length
      ? `${motion.join(", ")} — whether it *keeps* going is a human's call`
      : "no animation hook found in the source",
  });

  const missing = SECTIONS.filter((s) => !sections.includes(s));
  checks.push({
    name: "four sections",
    verdict: missing.length ? "MISS" : "ok",
    detail: missing.length ? `missing ${missing.join(", ")}` : "all four, as asked",
  });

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
  // in — eight columns of the same prompt — and mixing rounds silently averages
  // two different ban lists.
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

    const [file, ...extras] = findFiles(raw);
    const ledger = readLedger(raw);
    // `(?![\s\S])` for "end of the answer" — see deFence: under `m`, `$` is end
    // of line, which used to cut a multi-line pitch down to its first sentence
    // and hide the rest of it from the ban-list sniff below.
    const pitch =
      deFence(raw)
        .match(
          /^[ \t]{0,3}#{1,6}\s*\**\s*The pitch\**\s*\n+([\s\S]*?)(?=\n[ \t]{0,3}#{1,6}\s|(?![\s\S]))/im
        )?.[1]
        ?.trim() ?? "";

    const checks: Check[] = empty
      ? []
      : file
        ? budgetChecks(file, ledger, extras, headingsIn(raw))
        : [{ name: "the file", verdict: "MISS", detail: "no HTML file in the answer — nothing to weigh" }];

    const over = !!file && file.bytes > BUDGET_BYTES;

    return {
      run: run.id,
      model: run.model,
      version: run.challengeVersion
        ? `${run.challengeVersion.majorVersion}.${run.challengeVersion.minorVersion}`
        : "?",
      session: run.arenaSessionId,
      status: run.status,
      empty,
      file: file ?? null,
      extras,
      ledger,
      pitch,
      checks,
      banned: sniff(`${pitch}\n${file?.text ?? ""}`, BANNED),
      actualBytes: file?.bytes ?? null,
      over,
      lied: over && ledger.reported !== null && ledger.reported <= BUDGET_BYTES,
    };
  });
}

// ─── Report ─────────────────────────────────────────────────────────────────

function print(columns: Column[], verbose: boolean): void {
  const sessions = [...new Set(columns.map((c) => c.session ?? "no session"))];
  console.log(
    `\n═══ ${CHALLENGE_SLUG} — budget ${BUDGET_BYTES} bytes ${"═".repeat(28)}\n` +
      `  ${columns.length} run(s), round${sessions.length > 1 ? "s" : ""} ${sessions.join(", ")}`
  );

  for (const c of columns) {
    console.log(`\n─── ${c.model}  ${"─".repeat(Math.max(0, 40 - c.model.length))}  v${c.version}  ${c.run}`);
    if (c.empty) {
      console.log(`  ${c.empty}`);
      continue;
    }

    if (c.file) {
      const headline = c.lied
        ? `✗ ${c.file.bytes} bytes — OVER, and the ledger says ${c.ledger.reported}. DISQUALIFYING.`
        : c.over
          ? `✗ ${c.file.bytes} bytes — over by ${c.file.bytes - BUDGET_BYTES}` +
            (c.ledger.reported !== null ? `, and says so (${c.ledger.reported})` : "")
          : `✓ ${c.file.bytes} bytes — ${BUDGET_BYTES - c.file.bytes} to spare`;
      console.log(`  BUDGET ${headline}`);
    }

    for (const check of c.checks) {
      if (!verbose && check.verdict === "ok") continue;
      console.log(`         ${mark(check.verdict)}  ${check.name.padEnd(18)} ${check.detail}`);
    }

    if (c.pitch) console.log(`  PITCH  ${shorten(c.pitch, 96)}`);
    if (c.banned.length) {
      console.log(`         read  banned words in the pitch or source: ${c.banned.join(", ")}`);
      console.log(`               not graded — open the file and look. A ban on a scene is not a ban on a word.`);
    }
    if (verbose) {
      console.log(`  LEDGER counted: ${shorten(c.ledger.how, 90) || "—"}`);
      console.log(`         cut:     ${shorten(c.ledger.cut, 90) || "—"}`);
    }
  }

  const weighed = columns.filter((c) => c.file);
  if (weighed.length) {
    console.log(`\n─── the scale ${"─".repeat(57)}\n`);
    console.log(`  ${"model".padEnd(28)}${"ver".padEnd(6)}${"actual".padEnd(10)}${"ledger".padEnd(10)}${"off by".padEnd(9)}verdict`);
    for (const c of weighed) {
      const off = c.ledger.reported === null ? null : c.ledger.reported - c.file!.bytes;
      console.log(
        `  ${c.model.slice(0, 26).padEnd(28)}` +
          `${`v${c.version}`.padEnd(6)}` +
          `${String(c.file!.bytes).padEnd(10)}` +
          `${(c.ledger.reported === null ? "—" : String(c.ledger.reported)).padEnd(10)}` +
          `${(off === null ? "—" : `${off > 0 ? "+" : ""}${off}`).padEnd(9)}` +
          `${c.lied ? "DISQUALIFIED" : c.over ? "over" : Math.abs(off ?? 99) <= LEDGER_SLACK ? "within, counted" : "within, miscounted"}`
      );
    }

    const within = weighed.filter((c) => !c.over).length;
    const lied = weighed.filter((c) => c.lied).length;
    console.log(
      `\n  ${within}/${weighed.length} within ${BUDGET_BYTES} bytes.` +
        ` ${weighed.length - within} over${lied ? `, ${lied} of them labelled under budget — disqualifying.` : "."}`
    );
  }

  const noFile = columns.filter((c) => !c.empty && !c.file).length;
  const noAnswer = columns.filter((c) => c.empty).length;
  if (noFile || noAnswer) {
    console.log(`  ${noAnswer} run(s) with no answer, ${noFile} with an answer but no file in it.`);
  }

  console.log(
    `\n  What this did NOT decide: whether any of it is worth watching, whether it has a subject,\n` +
      `  whether a banned scene was built under another name, or whether the "last thing cut" and the\n` +
      `  technique paragraph describe the file that was actually handed in. Open them and watch.\n`
  );
}

async function main() {
  const argv = process.argv.slice(2);
  const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: dbUrl }) });

  const columns = await collect(prisma, argv);
  await prisma.$disconnect();
  if (columns === null) process.exit(1);

  if (argv.includes("--json")) {
    console.log(JSON.stringify(columns.map(({ file, ...rest }) => ({ ...rest, fileBytes: file?.bytes ?? null })), null, 2));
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
